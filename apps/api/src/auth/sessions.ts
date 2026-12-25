import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { ClientKind } from "@erp/contracts";
import { env } from "../config/env";
import { AppError, Errors } from "../common/errors";
import { DB, type Db, type Tx } from "../db/db.module";
import { signJwt } from "./jwt";
import type { AppIdentity } from "../app-releases/app-releases.service";

/**
 * Refresh tokens: "<school id>.<row id>.<secret>" for school members and
 * "p.<row id>.<secret>" for the console. Only a SHA-256 of the secret is
 * stored. Each refresh replaces the token (rotation); a replaced token shown
 * again means it was copied, so its whole family (that device's sign-in) is
 * ended. A replaced token shown within a few seconds is a race between two
 * tabs, not theft: it gets a "try again" without ending anything.
 */
const RACE_GRACE_MS = 15_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hash = (secret: string) => createHash("sha256").update(secret).digest("base64url");
function sameHash(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type SchoolSessionIds = { userId: string; schoolId: string; membershipId: string };
export type Issued = { accessToken: string; expiresAt: string; refreshToken: string; refreshExpires: Date; familyId: string };

export const refreshRace = () =>
  new AppError("REFRESH_RACE", "Your sign-in was just renewed in another tab. Try again.", HttpStatus.CONFLICT);

export function parseSchoolRefresh(token: string | undefined | null) {
  const [schoolId, id, secret, extra] = (token ?? "").split(".");
  if (extra !== undefined || !schoolId || !id || !secret || !UUID.test(schoolId) || !UUID.test(id)) return null;
  return { schoolId, id, secret };
}

export function parsePlatformRefresh(token: string | undefined | null) {
  const [p, id, secret, extra] = (token ?? "").split(".");
  if (p !== "p" || extra !== undefined || !id || !secret || !UUID.test(id)) return null;
  return { id, secret };
}

@Injectable()
export class SessionService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** `app`: the app the sign-in started in (its brand), which decides the schools the token may reach */
  accessFor(ids: SchoolSessionIds & { familyId: string; app?: string | null }) {
    const { token, exp } = signJwt(
      { typ: "access", aud: "school", sub: ids.userId, sid: ids.schoolId, mid: ids.membershipId, fid: ids.familyId, ...(ids.app ? { app: ids.app } : {}) },
      env().JWT_SECRET,
      env().ACCESS_TOKEN_MINUTES * 60,
    );
    return { accessToken: token, expiresAt: new Date(exp * 1000).toISOString() };
  }

  private days(client: ClientKind) {
    return client === "app" ? env().APP_SESSION_DAYS : env().WEB_SESSION_DAYS;
  }

  /** A new sign-in on a device: a new token family. Runs inside the school's transaction. */
  async start(tx: Tx, ids: SchoolSessionIds, client: ClientKind, meta: { device?: string | null; ip?: string | null; app?: AppIdentity | null }): Promise<Issued> {
    const familyId = randomUUID();
    return this.create(tx, ids, familyId, new Date(Date.now() + this.days(client) * 86_400_000), meta);
  }

  private async create(tx: Tx, ids: SchoolSessionIds, familyId: string, expiresAt: Date, meta: { device?: string | null; ip?: string | null; app?: AppIdentity | null }): Promise<Issued> {
    const secret = randomBytes(32).toString("base64url");
    const row = await tx.refreshToken.create({
      data: {
        schoolId: ids.schoolId,
        userId: ids.userId,
        membershipId: ids.membershipId,
        familyId,
        secretHash: hash(secret),
        device: meta.device?.slice(0, 120) ?? null,
        ip: meta.ip ?? null,
        expiresAt,
        // which app and version renewed it last, for the console's app versions
        appBrand: meta.app?.brand ?? null,
        appPlatform: meta.app?.platform ?? null,
        appVersion: meta.app?.version ?? null,
      },
      select: { id: true },
    });
    return { ...this.accessFor({ ...ids, familyId, app: meta.app?.brand }), refreshToken: `${ids.schoolId}.${row.id}.${secret}`, refreshExpires: expiresAt, familyId };
  }

  /**
   * Swap a refresh token for a new pair. `check` runs in the same transaction
   * and may refuse (membership removed, school paused). Unknown, expired,
   * revoked or replaced tokens answer 401.
   */
  async rotate<T>(
    token: string | undefined | null,
    client: ClientKind,
    meta: { ip?: string | null; app?: AppIdentity | null },
    check: (tx: Tx, ids: SchoolSessionIds & { familyId: string; app: string | null }) => Promise<T | null>,
  ): Promise<{ issued: Issued; extra: T; ids: SchoolSessionIds }> {
    const parsed = parseSchoolRefresh(token);
    if (!parsed) throw Errors.unauthenticated();
    const out = await this.db.school(parsed.schoolId, async (tx) => {
      const row = await tx.refreshToken.findFirst({ where: { id: parsed.id, schoolId: parsed.schoolId } });
      if (!row || !sameHash(row.secretHash, hash(parsed.secret))) return { error: "unknown" as const };
      if (row.revokedAt || row.expiresAt.getTime() <= Date.now()) return { error: "unknown" as const };
      if (row.rotatedAt) {
        if (Date.now() - row.rotatedAt.getTime() < RACE_GRACE_MS) return { error: "race" as const };
        await tx.refreshToken.updateMany({
          where: { schoolId: row.schoolId, familyId: row.familyId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "reused" },
        });
        return { error: "reused" as const };
      }
      const ids = { userId: row.userId, schoolId: row.schoolId, membershipId: row.membershipId, familyId: row.familyId };
      // a renewal without app headers (an older app) keeps the app it was last renewed from; a sign-in started in
      // one app stays that app's (its brand decides which schools it reaches), whatever a renewal says it is
      const recorded = row.appBrand && row.appPlatform ? { brand: row.appBrand, platform: row.appPlatform, version: row.appVersion } : null;
      const app = recorded && meta.app && meta.app.brand !== recorded.brand ? recorded : (meta.app ?? recorded);
      const extra = await check(tx, { ...ids, app: app?.brand ?? null });
      if (extra === null) {
        await tx.refreshToken.updateMany({ where: { schoolId: row.schoolId, familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "access_ended" } });
        return { error: "unknown" as const };
      }
      // only one request can replace a token: the update matches only while rotated_at is still empty, and while
      // nothing has revoked it meanwhile (a sign-out on another device, or the platform signing the school out)
      const claimed = await tx.refreshToken.updateMany({ where: { id: row.id, schoolId: row.schoolId, rotatedAt: null, revokedAt: null }, data: { rotatedAt: new Date(), lastUsedAt: new Date() } });
      if (claimed.count !== 1) return { error: "race" as const };
      const expiresAt = new Date(Date.now() + this.days(client) * 86_400_000);
      const issued = await this.create(tx, ids, row.familyId, expiresAt, { device: row.device, ip: meta.ip, app });
      return { issued, extra, ids };
    });
    if ("error" in out) {
      if (out.error === "race") throw refreshRace();
      throw Errors.unauthenticated();
    }
    return out;
  }

  /** Sign out one device (the family of this token). Unknown tokens are ignored. */
  async end(token: string | undefined | null) {
    const parsed = parseSchoolRefresh(token);
    if (!parsed) return;
    await this.db.school(parsed.schoolId, async (tx) => {
      const row = await tx.refreshToken.findFirst({ where: { id: parsed.id, schoolId: parsed.schoolId } });
      if (!row || !sameHash(row.secretHash, hash(parsed.secret))) return;
      await tx.refreshToken.updateMany({ where: { schoolId: row.schoolId, familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "signed_out" } });
    });
  }

  /* --------------------------------------------------------------- platform */

  async startPlatform(platformUserId: string, meta: { device?: string | null; ip?: string | null }) {
    const familyId = randomUUID();
    return this.createPlatform(platformUserId, familyId, meta);
  }

  private async createPlatform(platformUserId: string, familyId: string, meta: { device?: string | null; ip?: string | null }, tx?: Tx) {
    const secret = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + env().PLATFORM_SESSION_HOURS * 3_600_000);
    const data = { platformUserId, familyId, secretHash: hash(secret), device: meta.device?.slice(0, 120) ?? null, ip: meta.ip ?? null, expiresAt };
    const row = tx ? await tx.platformSession.create({ data, select: { id: true } }) : await this.db.platform((t) => t.platformSession.create({ data, select: { id: true } }));
    const { token, exp } = signJwt({ typ: "access", aud: "platform", sub: platformUserId, fid: familyId }, env().JWT_SECRET, env().ACCESS_TOKEN_MINUTES * 60);
    return { accessToken: token, expiresAt: new Date(exp * 1000).toISOString(), refreshToken: `p.${row.id}.${secret}`, refreshExpires: expiresAt, familyId };
  }

  async rotatePlatform(token: string | undefined | null, meta: { ip?: string | null }) {
    const parsed = parsePlatformRefresh(token);
    if (!parsed) throw Errors.unauthenticated();
    const out = await this.db.platform(async (tx) => {
      const row = await tx.platformSession.findUnique({ where: { id: parsed.id }, include: { platformUser: { select: { active: true } } } });
      if (!row || !sameHash(row.secretHash, hash(parsed.secret)) || row.revokedAt || row.expiresAt.getTime() <= Date.now() || !row.platformUser.active) {
        return { error: "unknown" as const };
      }
      if (row.rotatedAt) {
        if (Date.now() - row.rotatedAt.getTime() < RACE_GRACE_MS) return { error: "race" as const };
        await tx.platformSession.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
        return { error: "reused" as const };
      }
      const claimed = await tx.platformSession.updateMany({ where: { id: row.id, rotatedAt: null }, data: { rotatedAt: new Date(), lastUsedAt: new Date() } });
      if (claimed.count !== 1) return { error: "race" as const };
      // a console sign-in doesn't slide: it ends PLATFORM_SESSION_HOURS after the first sign-in
      const issued = await this.createPlatform(row.platformUserId, row.familyId, { device: row.device, ip: meta.ip }, tx);
      await tx.platformSession.updateMany({ where: { familyId: row.familyId, rotatedAt: null, revokedAt: null }, data: { expiresAt: row.expiresAt } });
      return { issued: { ...issued, refreshExpires: row.expiresAt }, platformUserId: row.platformUserId };
    });
    if ("error" in out) {
      if (out.error === "race") throw refreshRace();
      throw Errors.unauthenticated();
    }
    return out;
  }

  async endPlatform(token: string | undefined | null) {
    const parsed = parsePlatformRefresh(token);
    if (!parsed) return;
    await this.db.platform(async (tx) => {
      const row = await tx.platformSession.findUnique({ where: { id: parsed.id } });
      if (!row || !sameHash(row.secretHash, hash(parsed.secret))) return;
      await tx.platformSession.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
  }
}
