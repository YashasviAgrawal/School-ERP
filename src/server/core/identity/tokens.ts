import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db/client";
import { devices, refreshTokens } from "./schema";
import { keyedHash, randomToken, safeEqual } from "./crypto";

export type Surface = "platform" | "admin" | "teacher" | "family";

/**
 * Layer 1 of isolation: every token carries the scope it was issued for —
 * one school, or (family apps) the parent's own linked students.
 */
export type AccessClaims = {
  sub: string;
  srf: Surface;
  cid: string;
  did: string;
  /** school for admin / teacher / branded family tokens */
  sch?: string;
  /** family tokens: the students this login may see */
  stu?: string[];
  /** family tokens: parent (default) or student login */
  knd?: "parent" | "student";
};

export const ACCESS_TTL_SEC = 15 * 60;

/** Sliding refresh lifetime per surface; admin sessions also act as the idle timeout. */
const REFRESH_TTL_SEC: Record<Surface, { sliding: number; absolute: number }> = {
  platform: { sliding: 30 * 60, absolute: 12 * 3600 },
  admin: { sliding: 30 * 60, absolute: 12 * 3600 },
  teacher: { sliding: 90 * 24 * 3600, absolute: 365 * 24 * 3600 },
  family: { sliding: 90 * 24 * 3600, absolute: 365 * 24 * 3600 },
};

function key() {
  return new TextEncoder().encode(process.env.AUTH_SECRET);
}

export async function signAccessToken(claims: AccessClaims) {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("vps")
    .setAudience(claims.srf)
    .setExpirationTime(`${ACCESS_TTL_SEC}s`)
    .sign(key());
}

export async function verifyAccessToken(token: string | undefined | null, surface: Surface): Promise<AccessClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "vps", audience: surface });
    return payload as unknown as AccessClaims;
  } catch {
    return null;
  }
}

/** Refresh token format: `<row id>.<secret>`; only a keyed hash of the secret is stored. */
export async function issueRefreshToken(input: {
  userId: string;
  deviceId: string;
  clientId: string;
  surface: Surface;
  schoolId?: string | null;
  studentId?: string | null;
  familyId?: string;
  absoluteExpiresAt?: Date;
}) {
  const ttl = REFRESH_TTL_SEC[input.surface];
  const secret = randomToken();
  const now = Date.now();
  const [row] = await db
    .insert(refreshTokens)
    .values({
      userId: input.userId,
      deviceId: input.deviceId,
      clientId: input.clientId,
      surface: input.surface,
      schoolId: input.schoolId ?? null,
      studentId: input.studentId ?? null,
      familyId: input.familyId ?? crypto.randomUUID(),
      tokenHash: keyedHash(secret),
      expiresAt: new Date(now + ttl.sliding * 1000),
      absoluteExpiresAt: input.absoluteExpiresAt ?? new Date(now + ttl.absolute * 1000),
    })
    .returning();
  return { token: `${row.id}.${secret}`, row };
}

export type RotateResult =
  | { ok: true; token: string; row: typeof refreshTokens.$inferSelect }
  | { ok: false; reason: "invalid" | "expired" | "reused" };

/** Rotate on every use. A reused (already rotated) token revokes the whole family. */
export async function rotateRefreshToken(raw: string, surface: Surface): Promise<RotateResult> {
  const [id, secret] = raw.split(".");
  if (!id || !secret || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, reason: "invalid" };
  const [row] = await db.select().from(refreshTokens).where(eq(refreshTokens.id, id));
  if (!row || row.surface !== surface || !safeEqual(row.tokenHash, keyedHash(secret))) return { ok: false, reason: "invalid" };

  if (row.revokedAt) {
    // Reuse detection: someone presented a rotated token. Kill the family.
    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
    return { ok: false, reason: "reused" };
  }
  const now = new Date();
  if (row.expiresAt < now || row.absoluteExpiresAt < now) return { ok: false, reason: "expired" };

  const next = await issueRefreshToken({
    userId: row.userId,
    deviceId: row.deviceId,
    clientId: row.clientId,
    surface: row.surface,
    schoolId: row.schoolId,
    studentId: row.studentId,
    familyId: row.familyId,
    absoluteExpiresAt: row.absoluteExpiresAt,
  });
  await db.update(refreshTokens).set({ revokedAt: now, replacedById: next.row.id, lastUsedAt: now }).where(eq(refreshTokens.id, row.id));
  await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, row.deviceId));
  return { ok: true, token: next.token, row: next.row };
}

export async function revokeRefreshToken(raw: string | undefined) {
  if (!raw) return;
  const [id] = raw.split(".");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, id));
}

/** "Sign out of all devices" and mobile-number changes. */
export async function revokeAllForUser(userId: string) {
  const now = new Date();
  await db.update(refreshTokens).set({ revokedAt: now }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  await db.update(devices).set({ revokedAt: now }).where(and(eq(devices.userId, userId), isNull(devices.revokedAt)));
}

export async function registerDevice(userId: string, clientId: string, label?: string | null, existingId?: string | null) {
  if (existingId && /^[0-9a-f-]{36}$/i.test(existingId)) {
    const [d] = await db.select().from(devices).where(and(eq(devices.id, existingId), eq(devices.userId, userId)));
    if (d && !d.revokedAt) {
      // signing in again (an OTP) clears any wrong-PIN count on this device
      await db.update(devices).set({ lastSeenAt: new Date(), clientId, pinFailures: 0 }).where(eq(devices.id, d.id));
      return d.id;
    }
  }
  const [d] = await db.insert(devices).values({ userId, clientId, label: label?.slice(0, 200) ?? null }).returning();
  return d.id;
}
