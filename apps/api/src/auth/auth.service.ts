import { createHmac, randomInt } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type ClientKind,
  type Me,
  type MembershipChoice,
  type MembershipOption,
  normalizePhone,
  type OtpSent,
  type PlatformMe,
  type SchoolBrief,
  type SignInResult,
  type Surface,
} from "@erp/contracts";
import { audit, decryptSecret, hashPassword, verifyPassword } from "@erp/db";
import { env } from "../config/env";
import { AppError, Errors } from "../common/errors";
import { DB, type Db } from "../db/db.module";
import { SMS_SENDER, type SmsSender } from "../notify/sms";
import { AccessService, type PlatformAccess, type SchoolAccess, schoolPaused } from "./access";
import { AppClientsService, type AppReach, appNotRegistered, notInAppSchool, reaches } from "./app-clients";
import { signJwt, verifyJwt } from "./jwt";
import { OTP_COOLDOWN_SECONDS, SignInLimits } from "./limits";
import { type Issued, SessionService } from "./sessions";
import { verifyTotp } from "./totp";
import { phoneEnding, readStep, stepToken, trustToken, trusted } from "./sign-in-code";
import { logoUrl, readBrand } from "../platform/brand";
import { mustAcceptPrivacy } from "../privacy/consent";
import type { AppIdentity } from "../app-releases/app-releases.service";

/** `trust`: the browser's trusted-computer token (cookie), which skips the admin panel's sign-in code. */
export type Meta = { ip: string | null; device: string | null; requestId?: string | null; trust?: string; app?: AppIdentity | null };
/** What a successful sign-in hands the controller: the body, the refresh token for the cookie or the app, and a new trusted-computer token. */
export type SignedIn = { body: SignInResult; issued?: Issued; trust?: { token: string; expires: Date } };

const OTP_MINUTES = 5;
const OTP_TRIES = 5;
const SELECT_MINUTES = 10;

const wrongPassword = (what: string) => new AppError("WRONG_PASSWORD", `That ${what} and password don't match.`, HttpStatus.UNAUTHORIZED);
const wrongCode = () => new AppError("WRONG_CODE", "That code is wrong or has expired. Ask for a new one.", HttpStatus.UNAUTHORIZED);
const stepExpired = () => new AppError("SELECTION_EXPIRED", "That took too long. Please sign in again.", HttpStatus.UNAUTHORIZED);

function brief(s: { id: string; name: string; code: string; slug: string; brand: unknown }): SchoolBrief {
  const brand = readBrand(s.brand);
  return { id: s.id, name: s.name, code: s.code, slug: s.slug, color: brand.color ?? null, logoUrl: logoUrl(s.id, brand) };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly access: AccessService,
    private readonly sessions: SessionService,
    private readonly limits: SignInLimits,
    private readonly apps: AppClientsService,
  ) {}

  /* ------------------------------------------------------------ sign in */

  /** Staff, teachers and parents with a password: email or mobile number. */
  async password(input: { identifier: string; password: string; surface: Surface; client: ClientKind; school?: string; as?: "parent" | "staff" }, meta: Meta): Promise<SignedIn> {
    const id = input.identifier.trim();
    const where = id.includes("@") ? { email: id.toLowerCase() } : normalizePhone(id) ? { phone: normalizePhone(id)! } : null;
    if (!where) throw Errors.validation("Enter your email or a 10-digit mobile number.");
    const key = where.email ?? where.phone!;
    await this.limits.assertOpen("pw", key);
    const user = await this.db.platform((tx) => tx.user.findUnique({ where }));
    const ok = await verifyPassword(input.password, user?.passwordHash);
    if (!ok || !user?.active) {
      await this.limits.fail("pw", key);
      throw wrongPassword(where.email ? "email" : "mobile number");
    }
    await this.limits.clear("pw", key);
    const next = await this.secondStep(user, input, meta);
    if ("ask" in next) return next.ask;
    return this.afterIdentity(user.id, next.method, input, meta);
  }

  /**
   * The admin panel's second step. After a right password, when any of the
   * person's schools asks for it, a code goes by SMS to their mobile; a
   * trusted browser skips it, and so does a person with no mobile (the
   * school's Team access page lists them).
   */
  private async secondStep(
    user: { id: string; phone: string | null; passwordHash: string | null; trustResetAt: Date | null },
    input: { surface: Surface; school?: string },
    meta: Meta,
  ): Promise<{ ask: SignedIn } | { method: string }> {
    if (input.surface !== "admin") return { method: "password" };
    const open = (await this.choices(user.id, "admin", input.school, await this.apps.reach(meta.app?.brand))).filter((c) => !c.paused);
    if (open.length === 0) return { method: "password" };
    const asking = await this.db.platform((tx) => tx.school.count({ where: { id: { in: open.map((c) => c.school.id) }, signInCode: true } }));
    if (asking === 0) return { method: "password" };
    if (!user.phone) return { method: "password_no_mobile" };
    if (trusted(meta.trust, user)) return { method: "password_trusted" };
    // a code sent moments ago still works: no second SMS inside the cooldown
    const wait = await this.limits.otpSend(user.phone);
    if (wait === 0) await this.sendCode(user.phone);
    const step = stepToken({ userId: user.id, surface: "admin", school: input.school });
    return {
      ask: {
        body: { status: "code", stepToken: step.token, expiresAt: step.expiresAt, phoneEnding: phoneEnding(user.phone), resendIn: wait || OTP_COOLDOWN_SECONDS, expiresIn: OTP_MINUTES * 60 },
      },
    };
  }

  /** The second step's code: then on as after any sign-in (the school list, or straight in). */
  async verifySignInCode(input: { stepToken: string; code: string; trust: boolean; client: ClientKind }, meta: Meta): Promise<SignedIn> {
    const step = readStep(input.stepToken);
    if (!step) throw stepExpired();
    const user = await this.db.platform((tx) => tx.user.findUnique({ where: { id: step.userId } }));
    if (!user?.active || !user.phone) throw stepExpired();
    await this.limits.assertOpen("otp", user.phone);
    if (!(await this.consumeCode(user.phone, input.code))) {
      await this.limits.fail("otp", user.phone);
      throw wrongCode();
    }
    await this.limits.clear("otp", user.phone);
    const out = await this.afterIdentity(user.id, "password_code", { surface: step.surface, client: input.client, school: step.school }, meta);
    return input.trust && input.client === "web" ? { ...out, trust: trustToken(user) } : out;
  }

  /** Another code for the second step, under the same limits as any code. */
  async resendSignInCode(input: { stepToken: string }): Promise<OtpSent> {
    const step = readStep(input.stepToken);
    if (!step) throw stepExpired();
    const user = await this.db.platform((tx) => tx.user.findUnique({ where: { id: step.userId }, select: { active: true, phone: true } }));
    if (!user?.active || !user.phone) throw stepExpired();
    const wait = await this.limits.otpSend(user.phone);
    if (wait > 0) {
      throw new AppError("RATE_LIMITED", `Please wait ${wait} seconds before asking for another code.`, HttpStatus.TOO_MANY_REQUESTS, { resendIn: wait });
    }
    await this.sendCode(user.phone);
    return { sent: true, resendIn: OTP_COOLDOWN_SECONDS, expiresIn: OTP_MINUTES * 60 };
  }

  /** Send a sign-in code. The answer is the same whether or not the number is registered. */
  async requestOtp(input: { phone: string; surface: Surface }, app?: AppIdentity | null): Promise<OtpSent> {
    if ((await this.apps.reach(app?.brand)).kind === "none") throw appNotRegistered();
    const wait = await this.limits.otpSend(input.phone);
    if (wait > 0) {
      throw new AppError("RATE_LIMITED", `Please wait ${wait} seconds before asking for another code.`, HttpStatus.TOO_MANY_REQUESTS, { resendIn: wait });
    }
    const user = await this.db.platform((tx) => tx.user.findUnique({ where: { phone: input.phone }, select: { id: true, active: true } }));
    if (user?.active && (await this.choices(user.id, input.surface)).length > 0) await this.sendCode(input.phone);
    return { sent: true, resendIn: OTP_COOLDOWN_SECONDS, expiresIn: OTP_MINUTES * 60 };
  }

  /**
   * A code to the signed-in person's own mobile, to set a new password when
   * they've forgotten the current one (they may have signed in with a code).
   * The same code and SMS template as signing in, under the same limits.
   */
  async requestPasswordCode(who: SchoolAccess): Promise<OtpSent> {
    const user = await this.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: who.userId }, select: { phone: true } }));
    if (!user.phone) {
      throw new AppError("NO_MOBILE", "Your account has no mobile number for a code. Ask the school admin to set a new password for you.", HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const wait = await this.limits.otpSend(user.phone);
    if (wait > 0) {
      throw new AppError("RATE_LIMITED", `Please wait ${wait} seconds before asking for another code.`, HttpStatus.TOO_MANY_REQUESTS, { resendIn: wait });
    }
    await this.sendCode(user.phone);
    return { sent: true, resendIn: OTP_COOLDOWN_SECONDS, expiresIn: OTP_MINUTES * 60 };
  }

  /**
   * A code to a number someone is about to be given (a parent's new mobile,
   * typed in by the school office): the same code, SMS and limits as signing in.
   */
  async sendNumberCode(phone: string): Promise<OtpSent> {
    const wait = await this.limits.otpSend(phone);
    if (wait > 0) {
      throw new AppError("RATE_LIMITED", `Please wait ${wait} seconds before asking for another code.`, HttpStatus.TOO_MANY_REQUESTS, { resendIn: wait });
    }
    await this.sendCode(phone);
    return { sent: true, resendIn: OTP_COOLDOWN_SECONDS, expiresIn: OTP_MINUTES * 60 };
  }

  /** Uses up the number's code if it matches, under the wrong-code lock; refuses otherwise. */
  async checkNumberCode(phone: string, code: string): Promise<void> {
    await this.limits.assertOpen("otp", phone);
    if (!(await this.consumeCode(phone, code))) {
      await this.limits.fail("otp", phone);
      throw wrongCode();
    }
    await this.limits.clear("otp", phone);
  }

  private async sendCode(phone: string) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.db.platform(async (tx) => {
      await tx.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.otpCode.create({ data: { phone, codeHash: this.codeHash(phone, code), expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) } });
    });
    await this.sms.send({
      to: phone,
      text: `${code} is your School ERP sign-in code. It works for ${OTP_MINUTES} minutes. Do not share it with anyone.`,
      dltTemplateId: env().SMS_DLT_OTP_TEMPLATE_ID,
      senderId: env().SMS_SENDER_ID,
    });
  }

  /** Uses up the number's latest code if it matches; a wrong one counts against it. */
  private consumeCode(phone: string, code: string): Promise<boolean> {
    return this.db.platform(async (tx) => {
      const otp = await tx.otpCode.findFirst({
        where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
      });
      if (!otp || otp.attempts >= OTP_TRIES) return false;
      if (otp.codeHash !== this.codeHash(phone, code)) {
        const attempts = otp.attempts + 1;
        await tx.otpCode.update({ where: { id: otp.id }, data: { attempts, consumedAt: attempts >= OTP_TRIES ? new Date() : null } });
        return false;
      }
      await tx.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
      return true;
    });
  }

  private codeHash(phone: string, code: string) {
    return createHmac("sha256", env().JWT_SECRET).update(`otp:${phone}:${code}`).digest("base64url");
  }

  async verifyOtp(input: { phone: string; code: string; surface: Surface; client: ClientKind; school?: string; as?: "parent" | "staff" }, meta: Meta): Promise<SignedIn> {
    await this.limits.assertOpen("otp", input.phone);
    const result = (await this.consumeCode(input.phone, input.code))
      ? await this.db.platform((tx) => tx.user.findUnique({ where: { phone: input.phone }, select: { id: true, active: true } }))
      : null;
    if (!result?.active) {
      await this.limits.fail("otp", input.phone);
      throw wrongCode();
    }
    await this.limits.clear("otp", input.phone);
    return this.afterIdentity(result.id, "otp", input, meta);
  }

  /** Students: the school's code, their admission number and password. */
  async student(input: { school: string; admissionNo: string; password: string; client: ClientKind }, meta: Meta): Promise<SignedIn> {
    const school = await this.db.platform((tx) =>
      tx.school.findFirst({ where: { OR: [{ code: input.school.toUpperCase() }, { slug: input.school.toLowerCase() }] }, select: { id: true, status: true } }),
    );
    // a school's own app signs in its own students only
    const reach = await this.apps.reach(meta.app?.brand);
    if (reach.kind === "none") throw appNotRegistered();
    if (reach.kind === "school" && school && school.id !== reach.school.id) throw notInAppSchool(reach.school.name, "student");
    const key = `${school?.id ?? input.school}:${input.admissionNo}`;
    await this.limits.assertOpen("st", key);
    const found = school
      ? await this.db.school(school.id, (tx) =>
          tx.studentLogin.findUnique({
            where: { schoolId_admissionNo: { schoolId: school.id, admissionNo: input.admissionNo } },
            include: { user: { select: { id: true, active: true, passwordHash: true } } },
          }),
        )
      : null;
    const ok = await verifyPassword(input.password, found?.user.passwordHash);
    if (!school || !found || !ok || !found.user.active) {
      await this.limits.fail("st", key);
      throw wrongPassword("school code, admission number");
    }
    await this.limits.clear("st", key);
    if (school.status === "suspended" || school.status === "archived") throw schoolPaused();
    const membership = await this.db.school(school.id, (tx) =>
      tx.membership.findFirst({ where: { schoolId: school.id, userId: found.userId, status: "active", role: { audience: "student" } }, select: { id: true } }),
    );
    if (!membership) throw new AppError("NO_ACCESS", "Your student sign-in is switched off. Please contact the school office.", HttpStatus.FORBIDDEN);
    return this.begin({ userId: found.userId, schoolId: school.id, membershipId: membership.id }, "student", input.client, meta);
  }

  /** The person picked a school (and role) from the list. */
  async select(input: { selectionToken: string; membershipId: string; client: ClientKind }, meta: Meta): Promise<SignedIn> {
    const claims = verifyJwt(input.selectionToken, env().JWT_SECRET, { aud: "school", typ: "select" });
    if (!claims) throw new AppError("SELECTION_EXPIRED", "That took too long. Please sign in again.", HttpStatus.UNAUTHORIZED);
    const allowed = Array.isArray(claims.mids) ? (claims.mids as string[]) : [];
    if (!allowed.includes(input.membershipId)) throw Errors.notFound("School");
    const m = await this.db.user(claims.sub, (tx) => tx.membership.findFirst({ where: { id: input.membershipId, userId: claims.sub, status: "active" }, select: { schoolId: true } }));
    if (!m) throw Errors.notFound("School");
    const reach = await this.apps.reach(meta.app?.brand);
    if (reach.kind === "none") throw appNotRegistered();
    if (!reaches(reach, m.schoolId)) throw Errors.notFound("School");
    return this.begin({ userId: claims.sub, schoolId: m.schoolId, membershipId: input.membershipId }, String(claims.method ?? "password"), input.client, meta);
  }

  /** The person's active memberships in schools that are open, for this surface (and the calling app's reach). */
  async choices(userId: string, surface: Surface, schoolHint?: string, reach?: AppReach): Promise<(MembershipChoice & { paused: boolean })[]> {
    const rows = await this.db.user(userId, (tx) =>
      tx.membership.findMany({
        where: { userId, status: "active" },
        include: { role: true, school: { select: { id: true, name: true, code: true, slug: true, brand: true, status: true } } },
      }),
    );
    const hint = schoolHint?.toLowerCase();
    return rows
      .filter((m) => surface === "app" || m.role.audience === "staff")
      .filter((m) => !hint || m.school.code.toLowerCase() === hint || m.school.slug === hint)
      .filter((m) => !reach || reaches(reach, m.school.id))
      .map((m) => ({
        membershipId: m.id,
        school: brief(m.school),
        role: { id: m.role.id, key: m.role.key, name: m.role.name, audience: m.role.audience, color: m.role.color },
        paused: m.school.status === "suspended" || m.school.status === "archived",
      }))
      .sort((a, b) => a.school.name.localeCompare(b.school.name) || a.role.name.localeCompare(b.role.name));
  }

  private async afterIdentity(userId: string, method: string, input: { surface: Surface; client: ClientKind; school?: string; as?: "parent" | "staff" }, meta: Meta): Promise<SignedIn> {
    // the design: "At login the server collects the user's links, keeps only those the app's client is allowed"
    const reach = await this.apps.reach(meta.app?.brand);
    if (reach.kind === "none") throw appNotRegistered();
    const all = await this.choices(userId, input.surface, input.school, reach);
    const unpaused = all.filter((c) => !c.paused);
    // a teacher who is also a parent (one account, two scopes): the role they chose in the app, when they have it
    const chosen = input.as ? unpaused.filter((c) => c.role.audience === input.as) : [];
    const open = chosen.length ? chosen : unpaused;
    if (open.length === 0) {
      if (all.length > 0) throw schoolPaused();
      if (reach.kind === "school") throw notInAppSchool(reach.school.name, method === "otp" ? "number" : "account");
      throw new AppError(
        "NO_ACCESS",
        input.surface === "admin"
          ? "This account can't use the admin panel. Teachers, parents and students sign in on the app."
          : "This account isn't linked to a school yet. Please contact your school office.",
        HttpStatus.FORBIDDEN,
      );
    }
    if (open.length === 1) {
      const c = open[0]!;
      return this.begin({ userId, schoolId: c.school.id, membershipId: c.membershipId }, method, input.client, meta);
    }
    const { token, exp } = signJwt(
      { typ: "select", aud: "school", sub: userId, mids: open.map((c) => c.membershipId), method },
      env().JWT_SECRET,
      SELECT_MINUTES * 60,
    );
    return {
      body: {
        status: "choose",
        selectionToken: token,
        expiresAt: new Date(exp * 1000).toISOString(),
        choices: open.map(({ paused: _paused, ...c }) => c),
      },
    };
  }

  /** Start a session for one membership: tokens, last sign-in, and (for staff) an audit entry. */
  private async begin(ids: { userId: string; schoolId: string; membershipId: string }, method: string, client: ClientKind, meta: Meta): Promise<SignedIn> {
    const { issued, who } = await this.db.school(
      ids.schoolId,
      async (tx) => {
        const who = await this.access.load(tx, ids);
        if (!who) throw Errors.unauthenticated();
        const issued = await this.sessions.start(tx, ids, client, meta);
        await tx.membership.update({ where: { id: ids.membershipId }, data: { lastSeenAt: new Date() } });
        await tx.user.update({ where: { id: ids.userId }, data: { lastLoginAt: new Date() } });
        if (who.audience === "staff") {
          await audit(tx, ids.schoolId, {
            action: "auth.sign_in",
            entity: "membership",
            entityId: ids.membershipId,
            after: { method, client, device: meta.device },
            actorId: ids.userId,
            ip: meta.ip,
            requestId: meta.requestId,
          });
        }
        return { issued, who: { ...who, familyId: issued.familyId } };
      },
      { userId: ids.userId },
    );
    const me = await this.me(who);
    return {
      body: {
        status: "signed_in",
        tokens: { accessToken: issued.accessToken, expiresAt: issued.expiresAt, refreshToken: client === "app" ? issued.refreshToken : undefined },
        me,
      },
      issued,
    };
  }

  /* ------------------------------------------------------------ session */

  async refresh(token: string | undefined, client: ClientKind, meta: Meta) {
    // read before the renewal's transaction, so nothing waits on a second connection inside it
    const reachOf = await this.apps.snapshot();
    const { issued, extra: who } = await this.sessions.rotate(token, client, meta, (tx, ids) =>
      // a sign-in whose app no longer reaches this school (moved or removed in the console) ends here
      reaches(reachOf(ids.app), ids.schoolId) ? this.access.load(tx, ids) : Promise.resolve(null),
    );
    const me = await this.me({ ...who, familyId: issued.familyId });
    return {
      body: { tokens: { accessToken: issued.accessToken, expiresAt: issued.expiresAt, refreshToken: client === "app" ? issued.refreshToken : undefined }, me },
      issued,
    };
  }

  async me(who: SchoolAccess): Promise<Me> {
    const [{ user, school, role, privacyNeeded }, memberships] = await Promise.all([
      this.db.school(who.schoolId, async (tx) => ({
        user: await tx.user.findUniqueOrThrow({ where: { id: who.userId }, select: { id: true, name: true, email: true, phone: true, passwordHash: true, mustChangePassword: true } }),
        school: await tx.school.findUniqueOrThrow({ where: { id: who.schoolId }, select: { id: true, name: true, code: true, slug: true, brand: true, idleMinutes: true } }),
        role: await tx.role.findUniqueOrThrow({ where: { schoolId_id: { schoolId: who.schoolId, id: who.roleId } }, select: { color: true } }),
        privacyNeeded: await mustAcceptPrivacy(tx, who),
      })),
      this.db.user(who.userId, (tx) =>
        tx.membership.findMany({
          where: { userId: who.userId, status: "active" },
          select: { id: true, schoolId: true, role: { select: { id: true, key: true, name: true, audience: true, color: true } } },
          orderBy: { createdAt: "asc" },
        }),
      ),
    ]);
    // one account, two scopes: staff and parent at the same school
    const other = memberships.find((m) => m.schoolId === who.schoolId && m.id !== who.membershipId && m.role.audience !== who.audience && m.role.audience !== "student");
    return {
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, hasPassword: Boolean(user.passwordHash), mustChangePassword: user.mustChangePassword },
      school: brief(school),
      membershipId: who.membershipId,
      role: { id: who.roleId, key: who.roleKey, name: who.roleName, audience: who.audience, color: role.color },
      permissions: who.permissions as Record<string, "all" | "assigned">,
      modules: who.modules,
      otherMemberships: Math.max(0, memberships.length - 1),
      alsoHere: other ? { membershipId: other.id, role: other.role } : null,
      privacyNeeded,
      idleMinutes: school.idleMinutes,
    };
  }

  /** The person's schools and roles open on this surface, marking the one they are in. */
  async memberships(who: SchoolAccess, surface: Surface): Promise<MembershipOption[]> {
    const all = await this.choices(who.userId, surface, undefined, await this.apps.reach(who.appBrand));
    return all.filter((c) => !c.paused).map(({ paused: _paused, ...c }) => ({ ...c, current: c.membershipId === who.membershipId }));
  }

  /** Move to another of the person's memberships: this device's sign-in ends and a new one starts there. */
  async switchTo(who: SchoolAccess, input: { membershipId: string; surface: Surface; client: ClientKind }, meta: Meta): Promise<SignedIn> {
    // the app the sign-in started in, and the one this call comes from
    const reach = await this.apps.reachOf([who.appBrand, meta.app?.brand]);
    const target = (await this.choices(who.userId, input.surface, undefined, reach)).find((c) => c.membershipId === input.membershipId);
    if (!target) throw Errors.notFound("School");
    if (target.paused) throw schoolPaused();
    if (who.familyId) {
      await this.db.school(who.schoolId, (tx) =>
        tx.refreshToken.updateMany({
          where: { schoolId: who.schoolId, familyId: who.familyId!, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "switched" },
        }),
      );
    }
    // the new sign-in stays the app's the old one was (a call without app headers mustn't drop it)
    const app = who.appBrand && meta.app?.brand !== who.appBrand ? await this.familyApp(who) : meta.app;
    return this.begin({ userId: who.userId, schoolId: target.school.id, membershipId: target.membershipId }, "switch", input.client, { ...meta, app });
  }

  /** The app (and version) this device's sign-in was last renewed from. */
  private async familyApp(who: SchoolAccess): Promise<AppIdentity | null> {
    if (!who.familyId) return null;
    const row = await this.db.school(who.schoolId, (tx) =>
      tx.refreshToken.findFirst({
        where: { schoolId: who.schoolId, familyId: who.familyId! },
        orderBy: { createdAt: "desc" },
        select: { appBrand: true, appPlatform: true, appVersion: true },
      }),
    );
    return row?.appBrand && row.appPlatform ? { brand: row.appBrand, platform: row.appPlatform, version: row.appVersion } : null;
  }

  signOutDevice(token: string | undefined) {
    return this.sessions.end(token);
  }

  platformSignOut(token: string | undefined) {
    return this.sessions.endPlatform(token);
  }

  /** Sign out on every device, in this school. */
  async signOutEverywhere(who: SchoolAccess) {
    await this.db.school(who.schoolId, (tx) =>
      tx.refreshToken.updateMany({
        where: { schoolId: who.schoolId, userId: who.userId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: "signed_out_everywhere" },
      }),
    );
    // and every computer trusted for the sign-in code forgets it
    await this.db.platform((tx) => tx.user.update({ where: { id: who.userId }, data: { trustResetAt: new Date() } }));
  }

  /** The devices signed in as this person in this school (the newest token of each sign-in). */
  async devices(who: SchoolAccess) {
    const rows = await this.db.school(who.schoolId, (tx) =>
      tx.refreshToken.findMany({
        where: { schoolId: who.schoolId, userId: who.userId, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
      }),
    );
    return rows.map((r) => ({
      id: r.id,
      device: r.device,
      ip: r.ip,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: (r.lastUsedAt ?? r.createdAt).toISOString(),
      current: r.familyId === who.familyId,
    }));
  }

  /** Sign out one of my devices (a lost phone). Another person's or school's id is "not found". */
  async endDevice(who: SchoolAccess, id: string) {
    await this.db.school(who.schoolId, async (tx) => {
      const row = await tx.refreshToken.findFirst({ where: { id, schoolId: who.schoolId, userId: who.userId } });
      if (!row) throw Errors.notFound("Device");
      await tx.refreshToken.updateMany({ where: { schoolId: who.schoolId, familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "device_removed" } });
    });
  }

  async changePassword(who: SchoolAccess, input: { current?: string; code?: string; next: string }, meta: Meta) {
    const user = await this.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: who.userId }, select: { passwordHash: true, phone: true } }));
    const byCode = Boolean(user.passwordHash && input.code !== undefined);
    if (byCode) {
      // a forgotten password: a code to their own mobile proves it's them, as it does at sign-in
      if (!user.phone) throw wrongCode();
      await this.limits.assertOpen("otp", user.phone);
      if (!(await this.consumeCode(user.phone, input.code!))) {
        await this.limits.fail("otp", user.phone);
        throw wrongCode();
      }
      await this.limits.clear("otp", user.phone);
    } else if (user.passwordHash) {
      if (!input.current || !(await verifyPassword(input.current, user.passwordHash))) {
        throw new AppError("WRONG_PASSWORD", "Your current password isn't right.", HttpStatus.UNPROCESSABLE_ENTITY);
      }
    }
    const passwordHash = await hashPassword(input.next);
    await this.db.school(
      who.schoolId,
      async (tx) => {
        await tx.user.update({ where: { id: who.userId }, data: { passwordHash, mustChangePassword: false } });
        // every other device signs in again with the new password
        await tx.refreshToken.updateMany({
          where: { schoolId: who.schoolId, userId: who.userId, revokedAt: null, NOT: who.familyId ? { familyId: who.familyId } : undefined },
          data: { revokedAt: new Date(), revokedReason: "password_changed" },
        });
        await audit(tx, who.schoolId, {
          action: user.passwordHash ? "auth.password_changed" : "auth.password_set",
          entity: "user",
          entityId: who.userId,
          after: byCode ? { with: "sms_code" } : undefined,
          actorId: who.userId,
          ip: meta.ip,
          requestId: meta.requestId,
        });
      },
      { userId: who.userId },
    );
  }

  /* ----------------------------------------------------------- platform */

  async platformSignIn(input: { email: string; password: string; code: string }, meta: Meta) {
    await this.limits.assertOpen("pf", input.email);
    const u = await this.db.platform((tx) => tx.platformUser.findUnique({ where: { email: input.email } }));
    const ok = await verifyPassword(input.password, u?.passwordHash);
    if (!u || !ok || !u.active) {
      await this.limits.fail("pf", input.email);
      throw wrongPassword("email");
    }
    if (!u.totpSecret) throw new AppError("TOTP_NOT_SET_UP", "Your authenticator app isn't set up yet. Ask a super admin to set it up.", HttpStatus.FORBIDDEN);
    const step = verifyTotp(decryptSecret(u.totpSecret, env().SECRETS_KEY), input.code);
    if (step === null || !(await this.limits.useTotpStep(u.id, step))) {
      await this.limits.fail("pf", input.email);
      throw new AppError("WRONG_CODE", "That authenticator code is wrong or was already used. Wait for the next code.", HttpStatus.UNAUTHORIZED);
    }
    await this.limits.clear("pf", input.email);
    await this.db.platform((tx) => tx.platformUser.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } }));
    const issued = await this.sessions.startPlatform(u.id, meta);
    return { body: { tokens: { accessToken: issued.accessToken, expiresAt: issued.expiresAt }, me: this.platformMe({ kind: "platform", platformUserId: u.id, role: u.role, email: u.email, name: u.name, mustChangePassword: u.mustChangePassword }) }, issued };
  }

  async platformRefresh(token: string | undefined, meta: Meta) {
    const { issued, platformUserId } = await this.sessions.rotatePlatform(token, meta);
    const who = await this.access.platform(platformUserId);
    if (!who) throw Errors.unauthenticated();
    return { body: { tokens: { accessToken: issued.accessToken, expiresAt: issued.expiresAt }, me: this.platformMe(who) }, issued };
  }

  platformMe(who: PlatformAccess): PlatformMe {
    return { id: who.platformUserId, name: who.name, email: who.email, role: who.role, mustChangePassword: who.mustChangePassword };
  }

  /** A console user's own password (the temporary one from a super admin, or any time). Other console sign-ins end. */
  async platformChangePassword(who: PlatformAccess, input: { current: string; next: string }, sessionFamily: string | null) {
    const u = await this.db.platform((tx) => tx.platformUser.findUniqueOrThrow({ where: { id: who.platformUserId }, select: { passwordHash: true } }));
    if (!(await verifyPassword(input.current, u.passwordHash))) {
      throw new AppError("WRONG_PASSWORD", "Your current password isn't right.", HttpStatus.UNPROCESSABLE_ENTITY);
    }
    if (await verifyPassword(input.next, u.passwordHash)) {
      throw Errors.validation("Choose a password different from the one you have now.");
    }
    const passwordHash = await hashPassword(input.next);
    await this.db.platform(async (tx) => {
      await tx.platformUser.update({ where: { id: who.platformUserId }, data: { passwordHash, mustChangePassword: false } });
      await tx.platformSession.updateMany({
        where: { platformUserId: who.platformUserId, revokedAt: null, NOT: sessionFamily ? { familyId: sessionFamily } : undefined },
        data: { revokedAt: new Date() },
      });
    });
  }
}
