import { createHmac } from "node:crypto";
import type { Surface } from "@erp/contracts";
import { env } from "../config/env";
import { signJwt, verifyJwt } from "./jwt";

/**
 * The admin panel's second sign-in step (the design document's "Login
 * methods": password, then an OTP). After a right password, a school that
 * asks for it gets a 6-digit code by SMS to the person's mobile; a browser
 * can be trusted for 30 days so the code isn't asked at every sign-in.
 *
 * A trusted browser keeps a signed token in an httpOnly cookie. It stops
 * counting when the person's password changes (the token carries a
 * fingerprint of the password's hash, so a reset by the school or the
 * platform team forgets every trusted computer), or when they sign out
 * everywhere (users.trust_reset_at).
 */
export const TRUST_COOKIE = "erp_tb";
export const TRUST_DAYS = 30;
/** How long the code step stays open after the password. */
export const STEP_MINUTES = 10;

/** A short fingerprint of the password hash: no hash, no trust. */
function passwordPrint(hash: string | null) {
  return createHmac("sha256", env().JWT_SECRET)
    .update(`trust:${hash ?? ""}`)
    .digest("base64url")
    .slice(0, 22);
}

export function trustToken(user: { id: string; passwordHash: string | null }, now = Date.now()) {
  const { token, exp } = signJwt(
    { typ: "trust", aud: "school", sub: user.id, pwf: passwordPrint(user.passwordHash), at: now },
    env().JWT_SECRET,
    TRUST_DAYS * 86_400,
    now,
  );
  return { token, expires: new Date(exp * 1000) };
}

/** Whether this browser's token trusts this person, as they are now. */
export function trusted(token: string | undefined, user: { id: string; passwordHash: string | null; trustResetAt: Date | null }, now = Date.now()): boolean {
  if (!token || !user.passwordHash) return false;
  const c = verifyJwt(token, env().JWT_SECRET, { aud: "school", typ: "trust" }, now);
  if (!c || c.sub !== user.id || c.pwf !== passwordPrint(user.passwordHash)) return false;
  const at = typeof c.at === "number" ? c.at : 0;
  return !user.trustResetAt || at > user.trustResetAt.getTime();
}

export type StepClaims = { userId: string; surface: Surface; school?: string };

/** What the code step carries between the password and the code. */
export function stepToken(s: StepClaims) {
  const { token, exp } = signJwt({ typ: "step", aud: "school", sub: s.userId, surface: s.surface, school: s.school }, env().JWT_SECRET, STEP_MINUTES * 60);
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export function readStep(token: string): StepClaims | null {
  const c = verifyJwt(token, env().JWT_SECRET, { aud: "school", typ: "step" });
  if (!c) return null;
  const surface = c.surface === "admin" ? "admin" : "app";
  return { userId: c.sub, surface, school: typeof c.school === "string" ? c.school : undefined };
}

/** "0001": the last four digits, all the screen shows of the number. */
export const phoneEnding = (phone: string) => phone.slice(-4);
