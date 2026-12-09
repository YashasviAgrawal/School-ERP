import { SignJWT, jwtVerify } from "jose";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { AppError, Errors } from "@/server/core/http/errors";
import { rateLimit } from "@/server/core/http/rate-limit";
import { audit } from "@/server/core/audit";
import { staff } from "@/server/core/people/schema";
import { PLATFORM_ROLES } from "@/server/core/rbac/registry";
import { COMMON_CLIENTS, getClient, getSchoolByCode, getSchoolById, type AppClient } from "@/server/core/platform/schools";
import { platformStaff, users } from "./schema";
import { maskMobile, normalizeMobile, verifyPassword } from "./crypto";
import { sendOtp, verifyOtp } from "./otp";
import { familyScope, staffMemberships, staffPermissions } from "./scope";
import { deviceLocked, refreshHolder } from "./lock";
import {
  ACCESS_TTL_SEC,
  issueRefreshToken,
  registerDevice,
  rotateRefreshToken,
  signAccessToken,
  type AccessClaims,
  type Surface,
} from "./tokens";

export type IssuedSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  deviceId: string;
  claims: AccessClaims;
  refreshExpiresAt: Date;
};

type DeviceInfo = { deviceId?: string | null; label?: string | null; ip?: string | null };

export async function findUserByMobile(mobile: string) {
  const [u] = await db.select().from(users).where(eq(users.mobile, mobile));
  return u ?? null;
}

async function findUserByEmail(email: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  return u ?? null;
}

async function requireClient(clientId: string, type: AppClient["type"]) {
  const client = await getClient(clientId);
  if (!client || client.type !== type) throw new AppError("UNKNOWN_CLIENT", "This app is not registered. Please update the app.", 400);
  return client;
}

async function buildClaims(userId: string, surface: Surface, client: AppClient, deviceId: string, schoolId?: string | null): Promise<AccessClaims> {
  const claims: AccessClaims = { sub: userId, srf: surface, cid: client.id, did: deviceId };
  if (surface === "family") {
    const scope = await familyScope(userId, client);
    if (!scope.studentIds.length) throw Errors.unauthenticated();
    claims.stu = scope.studentIds;
    claims.knd = "parent";
    if (client.schoolId) claims.sch = client.schoolId;
  } else if (surface === "admin" || surface === "teacher") {
    if (!schoolId) throw Errors.unauthenticated();
    const memberships = await staffMemberships(userId);
    if (!memberships.some((m) => m.schoolId === schoolId)) throw Errors.unauthenticated();
    claims.sch = schoolId;
  } else if (surface === "platform") {
    const [p] = await db.select().from(platformStaff).where(eq(platformStaff.userId, userId));
    if (!p?.active) throw Errors.unauthenticated();
  }
  return claims;
}

async function issueSession(
  userId: string,
  surface: Surface,
  client: AppClient,
  device: DeviceInfo,
  schoolId?: string | null,
): Promise<IssuedSession> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || user.status !== "active") throw new AppError("ACCOUNT_DISABLED", "This account is disabled. Please contact the school office.", 403);
  const deviceId = await registerDevice(userId, client.id, device.label, device.deviceId);
  const claims = await buildClaims(userId, surface, client, deviceId, schoolId);
  const accessToken = await signAccessToken(claims);
  const refresh = await issueRefreshToken({ userId, deviceId, clientId: client.id, surface, schoolId: claims.sch ?? null });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  await withSystem((tx) =>
    audit(tx, {
      schoolId: claims.sch ?? null,
      actorId: userId,
      actorName: user.name,
      surface,
      action: "auth.login",
      summary: `Signed in to the ${surface} app`,
      ip: device.ip,
    }),
  );
  return { accessToken, refreshToken: refresh.token, expiresIn: ACCESS_TTL_SEC, deviceId, claims, refreshExpiresAt: refresh.row.expiresAt };
}

/**
 * Rotate a refresh token and rebuild the scope (a newly linked child appears on the next refresh).
 * A device with an app PIN that has been away too long is refused with PIN_REQUIRED (423):
 * the app shows its PIN pad, and `unlockWithPin` continues from there.
 */
export async function refreshSession(rawRefresh: string, surface: Surface, opts: { unlocked?: boolean } = {}): Promise<IssuedSession | null> {
  if (!opts.unlocked && (surface === "teacher" || surface === "family")) {
    const held = await refreshHolder(rawRefresh, surface);
    if (held && deviceLocked(held.device)) throw new AppError("PIN_REQUIRED", "Enter your app PIN to continue.", 423);
  }
  const rotated = await rotateRefreshToken(rawRefresh, surface);
  if (!rotated.ok) return null;
  const client = await getClient(rotated.row.clientId);
  if (!client) return null;
  try {
    const claims = await buildClaims(rotated.row.userId, surface, client, rotated.row.deviceId, rotated.row.schoolId);
    return {
      accessToken: await signAccessToken(claims),
      refreshToken: rotated.token,
      expiresIn: ACCESS_TTL_SEC,
      deviceId: rotated.row.deviceId,
      claims,
      refreshExpiresAt: rotated.row.expiresAt,
    };
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------------- */
/* Family: mobile + OTP                                                    */
/* --------------------------------------------------------------------- */

export async function familyRequestOtp(input: { mobile: string; clientId: string; ip?: string | null }) {
  const client = await requireClient(input.clientId, "family");
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation("Please enter a valid 10-digit mobile number.");
  const user = await findUserByMobile(mobile);
  const scope = user ? await familyScope(user.id, client) : null;
  if (!scope?.studentIds.length) {
    const school = client.schoolId ? await getSchoolById(client.schoolId) : null;
    throw new AppError(
      "NOT_REGISTERED",
      school
        ? `This number is not registered with ${school.name}. Please contact the school office.`
        : "This number is not linked to any student at a VPS school. Please contact your school office.",
      404,
    );
  }
  const sent = await sendOtp(mobile, "login", input.ip);
  return { ...sent, maskedMobile: maskMobile(mobile) };
}

export async function familyVerifyOtp(input: { mobile: string; code: string; clientId: string } & DeviceInfo) {
  const client = await requireClient(input.clientId, "family");
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation("Please enter a valid 10-digit mobile number.");
  await verifyOtp(mobile, "login", input.code);
  const user = await findUserByMobile(mobile);
  if (!user) throw Errors.unauthenticated();
  if (!user.mobileVerifiedAt) await db.update(users).set({ mobileVerifiedAt: new Date() }).where(eq(users.id, user.id));
  return issueSession(user.id, "family", client, input);
}

/* --------------------------------------------------------------------- */
/* Teacher: mobile + OTP, or employee ID + password                        */
/* --------------------------------------------------------------------- */

export async function teacherRequestOtp(input: { mobile: string; ip?: string | null }) {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation("Please enter a valid 10-digit mobile number.");
  const user = await findUserByMobile(mobile);
  const memberships = user ? await staffMemberships(user.id) : [];
  if (!memberships.length) {
    throw new AppError("NOT_REGISTERED", "This number is not registered as staff at a VPS school. Please contact your school office.", 404);
  }
  const sent = await sendOtp(mobile, "login", input.ip);
  return { ...sent, maskedMobile: maskMobile(mobile) };
}

export async function teacherVerifyOtp(input: { mobile: string; code: string; schoolId?: string | null } & DeviceInfo) {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation("Please enter a valid 10-digit mobile number.");
  await verifyOtp(mobile, "login", input.code);
  const user = await findUserByMobile(mobile);
  if (!user) throw Errors.unauthenticated();
  const memberships = await staffMemberships(user.id);
  const chosen = memberships.find((m) => m.schoolId === input.schoolId) ?? memberships[0];
  if (!chosen) throw Errors.unauthenticated();
  const client = await requireClient(COMMON_CLIENTS.teacher, "teacher");
  return issueSession(user.id, "teacher", client, input, chosen.schoolId);
}

/** Teacher works in two VPS schools: one account, two memberships, a school switcher. */
export async function switchTeacherSchool(userId: string, schoolId: string, device: DeviceInfo) {
  const memberships = await staffMemberships(userId);
  if (!memberships.some((m) => m.schoolId === schoolId)) throw Errors.forbidden("open this school");
  const client = await requireClient(COMMON_CLIENTS.teacher, "teacher");
  return issueSession(userId, "teacher", client, device, schoolId);
}

/* --------------------------------------------------------------------- */
/* Staff password login (admin panel → OTP second step; teacher employee ID) */
/* --------------------------------------------------------------------- */

async function findStaffUser(schoolId: string, identifier: string) {
  const id = identifier.trim();
  if (id.includes("@")) return findUserByEmail(id);
  const mobile = normalizeMobile(id);
  if (mobile && id.replace(/\D/g, "").length >= 10) return findUserByMobile(mobile);
  // Employee ID within the school
  const row = await withTenant({ schoolId }, async (tx) => {
    const [s] = await tx.select({ userId: staff.userId }).from(staff).where(and(eq(staff.schoolId, schoolId), eq(staff.employeeNo, id.toUpperCase())));
    return s;
  });
  if (!row) return null;
  const [u] = await db.select().from(users).where(eq(users.id, row.userId));
  return u ?? null;
}

function pendingKey() {
  return new TextEncoder().encode(`${process.env.AUTH_SECRET}:second-factor`);
}

export async function staffPasswordLogin(input: {
  surface: "admin" | "teacher";
  schoolCode: string;
  identifier: string;
  password: string;
  ip?: string | null;
} & DeviceInfo) {
  const school = await getSchoolByCode(input.schoolCode);
  if (!school || school.status === "suspended") throw new AppError("UNKNOWN_SCHOOL", "We couldn't find a school with that code.", 404);
  await rateLimit(`pw:${school.id}:${input.identifier.toLowerCase()}`, 8, 15 * 60);
  if (input.ip) await rateLimit(`pw:ip:${input.ip}`, 50, 15 * 60);

  const user = await findStaffUser(school.id, input.identifier);
  const valid = user && (await verifyPassword(input.password, user.passwordHash));
  if (!user || !valid) throw new AppError("INVALID_CREDENTIALS", "The username or password is not correct.", 401);

  const memberships = await staffMemberships(user.id);
  if (!memberships.some((m) => m.schoolId === school.id)) {
    throw new AppError("NOT_STAFF", `This account is not registered as staff at ${school.name}.`, 403);
  }

  if (input.surface === "teacher") {
    const client = await requireClient(COMMON_CLIENTS.teacher, "teacher");
    return { kind: "session" as const, session: await issueSession(user.id, "teacher", client, input, school.id) };
  }

  const perms = await staffPermissions(user.id, school.id);
  if (!perms.canUseAdminPanel()) {
    throw new AppError("NO_ADMIN_ACCESS", "Your role doesn't include the admin panel. Please use the Teacher app.", 403);
  }
  if (!user.mobile) throw new AppError("NO_MOBILE", "Add a mobile number to this account to finish signing in.", 400);

  // Second login step: OTP to the staff member's mobile.
  const sent = await sendOtp(user.mobile, "second_factor", input.ip);
  const pending = await new SignJWT({ uid: user.id, sch: school.id, srf: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(pendingKey());
  return { kind: "second_factor" as const, pending, maskedMobile: maskMobile(user.mobile), devCode: sent.devCode };
}

export async function platformPasswordLogin(input: { email: string; password: string; ip?: string | null }) {
  await rateLimit(`pw:platform:${input.email.toLowerCase()}`, 8, 15 * 60);
  const user = await findUserByEmail(input.email);
  const valid = user && (await verifyPassword(input.password, user.passwordHash));
  if (!user || !valid) throw new AppError("INVALID_CREDENTIALS", "The email or password is not correct.", 401);
  const [p] = await db.select().from(platformStaff).where(eq(platformStaff.userId, user.id));
  if (!p?.active) throw new AppError("NOT_PLATFORM_STAFF", "This account is not part of the VPS team.", 403);
  if (!user.mobile) throw new AppError("NO_MOBILE", "Add a mobile number to this account to finish signing in.", 400);
  const sent = await sendOtp(user.mobile, "second_factor", input.ip);
  const pending = await new SignJWT({ uid: user.id, srf: "platform" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(pendingKey());
  return { pending, maskedMobile: maskMobile(user.mobile), devCode: sent.devCode, roleName: PLATFORM_ROLES[p.role].name };
}

export async function completeSecondFactor(input: { pending: string; code: string } & DeviceInfo) {
  let payload: { uid: string; sch?: string; srf: "admin" | "platform" };
  try {
    payload = (await jwtVerify(input.pending, pendingKey())).payload as typeof payload;
  } catch {
    throw new AppError("LOGIN_EXPIRED", "Your sign-in took too long. Please start again.", 400);
  }
  const [user] = await db.select().from(users).where(eq(users.id, payload.uid));
  if (!user?.mobile) throw Errors.unauthenticated();
  await verifyOtp(user.mobile, "second_factor", input.code);
  if (payload.srf === "platform") {
    const client = await requireClient(COMMON_CLIENTS.platform, "platform");
    return issueSession(user.id, "platform", client, input);
  }
  const client = await requireClient(COMMON_CLIENTS.admin, "admin");
  return issueSession(user.id, "admin", client, input, payload.sch);
}

export async function resendSecondFactor(pending: string, ip?: string | null) {
  let payload: { uid: string };
  try {
    payload = (await jwtVerify(pending, pendingKey())).payload as typeof payload;
  } catch {
    throw new AppError("LOGIN_EXPIRED", "Your sign-in took too long. Please start again.", 400);
  }
  const [user] = await db.select().from(users).where(eq(users.id, payload.uid));
  if (!user?.mobile) throw Errors.unauthenticated();
  return sendOtp(user.mobile, "second_factor", ip);
}
