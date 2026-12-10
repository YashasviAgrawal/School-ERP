"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Errors } from "@/server/core/http/errors";
import { isPinSurface, type PinSurface } from "@/server/core/identity/lock";
import { forgetPin, lockNow, NO_LOCK_FOR_STUDENTS, removePin, setPin, skipPin, unlockWithPin } from "@/server/core/identity/pin";
import { credentialJson, fingerprintOff, fingerprintSetup, fingerprintSetupOptions, fingerprintUnlockOptions, relyingParty, unlockWithFingerprint } from "@/server/core/identity/fingerprint";
import { cookieNames, loginPath } from "./cookies";
import { runAction } from "./run-action";
import { clearSessionCookies, getClaims, readRefreshCookie, requestMeta, setSessionCookies } from "./web";

function app(surface: string): PinSurface {
  if (!isPinSurface(surface)) throw Errors.validation("Unknown app.");
  return surface;
}

const safeNext = (next: string | null | undefined, surface: string) => (next && next.startsWith(`/${surface}`) && !next.startsWith("//") ? next : `/${surface}`);

async function me(surface: PinSurface) {
  const claims = await getClaims(surface);
  if (!claims) throw Errors.unauthenticated();
  if (claims.knd === "student") throw NO_LOCK_FOR_STUDENTS();
  return claims;
}

/** The PIN pad on the lock screen. Too many wrong PINs sign this phone out. */
export async function unlockAction(surface: string, pin: string, next?: string) {
  const res = await runAction(async () => {
    const s = app(surface);
    const { ip } = await requestMeta();
    await setSessionCookies(s, await unlockWithPin(await readRefreshCookie(s), s, pin, { ip }));
  });
  if (res.ok) redirect(safeNext(next, surface));
  if (isPinSurface(surface) && (res.error.code === "PIN_LOCKED_OUT" || res.error.code === "UNAUTHENTICATED")) await clearSessionCookies(surface);
  return res;
}

/** "Forgot PIN?": sign this phone out and clear its PIN; an OTP signs back in. */
export async function forgotPinAction(surface: string) {
  const s = app(surface);
  const { ip } = await requestMeta();
  await forgetPin(await readRefreshCookie(s), s, { ip });
  await clearSessionCookies(s);
  redirect(loginPath(s));
}

export async function setPinAction(surface: string, pin: string) {
  return runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    const { ip } = await requestMeta();
    const status = await setPin(claims.sub, claims.did, pin, { surface: s, ip });
    return { set: status.set, lockAfterMinutes: status.lockAfterMinutes };
  });
}

export async function removePinAction(surface: string) {
  return runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    const { ip } = await requestMeta();
    const status = await removePin(claims.sub, claims.did, { surface: s, ip });
    return { set: status.set };
  });
}

/** "Not now" on the offer after login: not offered again on this phone (More still has it). */
export async function skipPinAction(surface: string, next?: string) {
  const res = await runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    await skipPin(claims.sub, claims.did);
  });
  if (res.ok) redirect(safeNext(next, surface));
  return res;
}

/**
 * "Lock now": drop the access token and go straight to the lock screen. A redirect from a server
 * action renders its target in the same request, past the proxy, so sending the phone home would
 * not show the lock.
 */
export async function lockNowAction(surface: string) {
  const res = await runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    await lockNow(claims.sub, claims.did);
    (await cookies()).delete(cookieNames(s).access);
  });
  if (res.ok) redirect(`/${surface}/unlock`);
  return res;
}

/* Fingerprint (WebAuthn, this phone's own sensor) ------------------------- */

/** The site the page is on, as the browser reports it (checked against APP_URL). */
async function pageSite() {
  return relyingParty((await headers()).get("origin"));
}

function answer(credential: unknown) {
  const parsed = credentialJson.safeParse(credential);
  if (!parsed.success) throw Errors.validation("The fingerprint answer wasn't understood. Try again.");
  return parsed.data;
}

export async function fingerprintSetupOptionsAction(surface: string) {
  return runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    return fingerprintSetupOptions(claims.sub, claims.did, await pageSite());
  });
}

export async function fingerprintSetupAction(surface: string, credential: unknown) {
  return runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    const { ip } = await requestMeta();
    const status = await fingerprintSetup(claims.sub, claims.did, await pageSite(), answer(credential), { surface: s, ip });
    return { fingerprint: status.fingerprint };
  });
}

export async function fingerprintOffAction(surface: string) {
  return runAction(async () => {
    const s = app(surface);
    const claims = await me(s);
    const { ip } = await requestMeta();
    const status = await fingerprintOff(claims.sub, claims.did, { surface: s, ip });
    return { fingerprint: status.fingerprint };
  });
}

/** At the lock screen: the request for this phone's own credential. */
export async function fingerprintUnlockOptionsAction(surface: string) {
  return runAction(async () => {
    const s = app(surface);
    return fingerprintUnlockOptions(await readRefreshCookie(s), s, await pageSite());
  });
}

export async function fingerprintUnlockAction(surface: string, credential: unknown, next?: string) {
  const res = await runAction(async () => {
    const s = app(surface);
    const { ip } = await requestMeta();
    await setSessionCookies(s, await unlockWithFingerprint(await readRefreshCookie(s), s, await pageSite(), answer(credential), { ip }));
  });
  if (res.ok) redirect(safeNext(next, surface));
  if (isPinSurface(surface) && (res.error.code === "PIN_LOCKED_OUT" || res.error.code === "UNAUTHENTICATED")) await clearSessionCookies(surface);
  return res;
}
