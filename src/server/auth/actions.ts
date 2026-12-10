"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  completeSecondFactor,
  familyRequestOtp,
  familyVerifyOtp,
  platformPasswordLogin,
  resendSecondFactor,
  staffPasswordLogin,
  studentPasswordLogin,
  switchTeacherSchool,
  teacherRequestOtp,
  teacherVerifyOtp,
} from "@/server/core/identity/service";
import { revokeAllForUser, revokeRefreshToken, type Surface } from "@/server/core/identity/tokens";
import { COMMON_CLIENTS, getBrandedFamilyClient } from "@/server/core/platform/schools";
import { baseCookieOptions, FAMILY_CLIENT_COOKIE, loginPath } from "./cookies";
import { clearSessionCookies, getClaims, readRefreshCookie, requestMeta, setSessionCookies } from "./web";
import { runAction } from "./run-action";
import { pinStatus } from "@/server/core/identity/pin";
import type { IssuedSession } from "@/server/core/identity/service";

function safeNext(next: string | null | undefined, surface: Surface) {
  return next && next.startsWith(`/${surface}`) && !next.startsWith("//") ? next : `/${surface}`;
}

/**
 * Where a parent or teacher goes after signing in: the offer to set an app PIN
 * comes first on a phone that has none (doc: "4-digit app PIN or fingerprint
 * after the first login"), then the screen they asked for.
 */
async function afterSignIn(surface: "family" | "teacher", session: IssuedSession, next?: string) {
  const to = safeNext(next, surface);
  // a student's own login has no app lock (its forgotten-PIN reset needs a mobile number)
  if (session.claims.knd === "student") return to;
  const { offer } = await pinStatus(session.claims.sub, session.deviceId);
  return offer ? `/${surface}/pin?next=${encodeURIComponent(to)}` : to;
}

/* Family ----------------------------------------------------------------- */

async function resolveFamilyClient(schoolCode?: string | null) {
  if (schoolCode) {
    const branded = await getBrandedFamilyClient(schoolCode);
    if (branded) return branded.id;
  }
  return COMMON_CLIENTS.family;
}

export async function familySendOtpAction(input: { mobile: string; schoolCode?: string | null }) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const clientId = await resolveFamilyClient(input.schoolCode);
    return familyRequestOtp({ mobile: input.mobile, clientId, ip });
  });
}

export async function familyVerifyOtpAction(input: { mobile: string; code: string; schoolCode?: string | null; next?: string }) {
  const res = await runAction(async () => {
    const meta = await requestMeta();
    const clientId = await resolveFamilyClient(input.schoolCode);
    const session = await familyVerifyOtp({ mobile: input.mobile, code: input.code, clientId, ...meta });
    await setSessionCookies("family", session);
    (await cookies()).set(FAMILY_CLIENT_COOKIE, clientId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
    return afterSignIn("family", session, input.next);
  });
  if (res.ok) redirect(res.data);
  return res;
}

/** A student signs in with their admission number and the password a parent set (read-only). */
export async function studentSignInAction(input: { schoolCode?: string | null; brandedCode?: string | null; admissionNo: string; password: string; next?: string }) {
  const res = await runAction(async () => {
    const meta = await requestMeta();
    const clientId = await resolveFamilyClient(input.brandedCode);
    const session = await studentPasswordLogin({ schoolCode: input.schoolCode ?? input.brandedCode, admissionNo: input.admissionNo, password: input.password, clientId, ...meta });
    await setSessionCookies("family", session);
    (await cookies()).set(FAMILY_CLIENT_COOKIE, clientId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
    return afterSignIn("family", session, input.next);
  });
  if (res.ok) redirect(res.data);
  return res;
}

/* Teacher ---------------------------------------------------------------- */

export async function teacherSendOtpAction(input: { mobile: string }) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    return teacherRequestOtp({ mobile: input.mobile, ip });
  });
}

export async function teacherVerifyOtpAction(input: { mobile: string; code: string; next?: string }) {
  const res = await runAction(async () => {
    const meta = await requestMeta();
    const session = await teacherVerifyOtp({ mobile: input.mobile, code: input.code, ...meta });
    await setSessionCookies("teacher", session);
    return afterSignIn("teacher", session, input.next);
  });
  if (res.ok) redirect(res.data);
  return res;
}

export async function teacherPasswordAction(input: { schoolCode: string; employeeId: string; password: string; next?: string }) {
  const res = await runAction(async () => {
    const meta = await requestMeta();
    const result = await staffPasswordLogin({
      surface: "teacher",
      schoolCode: input.schoolCode,
      identifier: input.employeeId,
      password: input.password,
      ...meta,
    });
    if (result.kind !== "session") return safeNext(input.next, "teacher");
    await setSessionCookies("teacher", result.session);
    return afterSignIn("teacher", result.session, input.next);
  });
  if (res.ok) redirect(res.data);
  return res;
}

export async function teacherSwitchSchoolAction(schoolId: string) {
  const res = await runAction(async () => {
    const claims = await getClaims("teacher");
    if (!claims) throw new Error("Not signed in");
    const meta = await requestMeta();
    const session = await switchTeacherSchool(claims.sub, schoolId, meta);
    await setSessionCookies("teacher", session);
  });
  if (res.ok) redirect("/teacher");
  return res;
}

/* Admin ------------------------------------------------------------------ */

export async function adminPasswordAction(input: { schoolCode: string; identifier: string; password: string }) {
  return runAction(async () => {
    const meta = await requestMeta();
    const result = await staffPasswordLogin({ surface: "admin", ...input, ...meta });
    if (result.kind !== "second_factor") throw new Error("Unexpected login state");
    return { pending: result.pending, maskedMobile: result.maskedMobile, devCode: result.devCode };
  });
}

export async function secondFactorAction(input: { surface: "admin" | "platform"; pending: string; code: string; next?: string }) {
  const res = await runAction(async () => {
    const meta = await requestMeta();
    const session = await completeSecondFactor({ pending: input.pending, code: input.code, ...meta });
    await setSessionCookies(input.surface, session);
  });
  if (res.ok) redirect(safeNext(input.next, input.surface));
  return res;
}

export async function resendSecondFactorAction(pending: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    return resendSecondFactor(pending, ip);
  });
}

/* Platform --------------------------------------------------------------- */

export async function platformPasswordAction(input: { email: string; password: string }) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    return platformPasswordLogin({ ...input, ip });
  });
}

/* Logout ----------------------------------------------------------------- */

export async function logoutAction(surface: Surface) {
  const student = (await getClaims(surface))?.knd === "student";
  await revokeRefreshToken(await readRefreshCookie(surface));
  await clearSessionCookies(surface);
  // a student goes back to the student sign-in, in their school's own app if that's where they were
  let target = student ? `${loginPath(surface)}/student` : loginPath(surface);
  if (surface === "family") {
    const client = (await cookies()).get(FAMILY_CLIENT_COOKIE)?.value;
    if (client?.startsWith("family-")) target += `?school=${client.slice("family-".length)}`;
  }
  redirect(target);
}

/** "Sign out of all devices" on the profile screen. */
export async function signOutEverywhereAction(surface: Surface) {
  const claims = await getClaims(surface);
  if (claims) await revokeAllForUser(claims.sub);
  await clearSessionCookies(surface);
  redirect(claims?.knd === "student" ? `${loginPath(surface)}/student` : loginPath(surface));
}
