import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL, isoUint8Array } from "@simplewebauthn/server/helpers";
import { db } from "@/server/db/client";
import { AppError, Errors } from "@/server/core/http/errors";
import { devices, users } from "./schema";
import { refreshHolder, type PinSurface } from "./lock";
import { NO_FINGERPRINT, note, openDevice, ownDevice, pinStatus, wrongTry } from "./pin";

/**
 * Fingerprint unlock (doc, Login methods: "4-digit app PIN or fingerprint after the first login").
 * The phone makes a WebAuthn credential that only its fingerprint (or face) sensor can use; the
 * server keeps the public key and checks a signature over a fresh challenge at each unlock. It
 * stands beside the PIN, never instead of it: the PIN is the way in when a finger doesn't read.
 */

/** A challenge is good for one use, within this long. */
export const CHALLENGE_TTL_SEC = 120;

export type RelyingParty = { id: string; origins: string[] };

/** The shape of a WebAuthn answer as a browser or phone sends it (checked properly by the verifier). */
const b64url = z.string().max(4096).regex(/^[A-Za-z0-9_-]*$/);
export const credentialJson = z.object({
  id: b64url,
  rawId: b64url,
  type: z.literal("public-key"),
  response: z.record(z.string(), z.unknown()),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
});

/**
 * The site a credential is tied to. APP_URL names it; a page on APP_URL's host or one of its
 * sub-domains is accepted as it is (each host keeps its own device cookie, so its own credential).
 * Native apps add their origins (e.g. android:apk-key-hash:...) in WEBAUTHN_APP_ORIGINS.
 */
export function relyingParty(pageOrigin?: string | null): RelyingParty {
  const base = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
  let origin = base?.origin ?? null;
  if (pageOrigin) {
    try {
      const page = new URL(pageOrigin);
      if (!base || page.hostname === base.hostname || page.hostname.endsWith(`.${base.hostname}`)) origin = page.origin;
    } catch {
      // not a URL: keep APP_URL's
    }
  }
  if (!origin) throw new AppError("FINGERPRINT_UNAVAILABLE", "Fingerprint unlock isn't set up on this server. Use your PIN.", 503);
  const apps = (process.env.WEBAUTHN_APP_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return { id: new URL(origin).hostname, origins: [origin, ...apps] };
}

const failed = (triesLeft?: number) =>
  new AppError("FINGERPRINT_FAILED", "The fingerprint couldn't be checked. Try again, or use your PIN.", triesLeft === undefined ? 400 : 401, triesLeft === undefined ? undefined : { triesLeft });

async function saveChallenge(deviceId: string, challenge: string) {
  await db.update(devices).set({ webauthnChallenge: challenge, webauthnChallengeAt: new Date() }).where(eq(devices.id, deviceId));
}

/** The device's challenge, used up: read and cleared under a row lock, so a replayed answer finds none. */
async function spendChallenge(deviceId: string) {
  const c = await db.transaction(async (tx) => {
    const [d] = await tx.select({ c: devices.webauthnChallenge, at: devices.webauthnChallengeAt }).from(devices).where(eq(devices.id, deviceId)).for("update");
    await tx.update(devices).set({ webauthnChallenge: null, webauthnChallengeAt: null }).where(eq(devices.id, deviceId));
    return d?.c && d.at && Date.now() - d.at.getTime() <= CHALLENGE_TTL_SEC * 1000 ? d.c : null;
  });
  if (!c) throw new AppError("FINGERPRINT_EXPIRED", "That took too long. Try again.", 400);
  return c;
}

/* Turning it on (signed in, with a PIN) ----------------------------------- */

/** WebAuthn creation options for this phone's own sensor. A PIN must be set first. */
export async function fingerprintSetupOptions(userId: string, deviceId: string | undefined, rp: RelyingParty) {
  const d = await ownDevice(userId, deviceId);
  if (!d.pinHash) throw new AppError("PIN_NOT_SET", "Set a PIN first. It's the way in when a fingerprint doesn't read.", 409);
  const [u] = await db.select({ name: users.name, mobile: users.mobile, email: users.email }).from(users).where(eq(users.id, userId));
  const options = await generateRegistrationOptions({
    rpName: "VPS",
    rpID: rp.id,
    userName: u?.mobile ?? u?.email ?? userId,
    userDisplayName: u?.name ?? "",
    userID: isoUint8Array.fromUTF8String(userId),
    attestationType: "none",
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "required" },
    timeout: 60_000,
  });
  await saveChallenge(d.id, options.challenge);
  return options;
}

/** Check the phone's answer and keep its public key. */
export async function fingerprintSetup(userId: string, deviceId: string | undefined, rp: RelyingParty, response: unknown, meta: { surface: PinSurface; ip?: string | null }) {
  const d = await ownDevice(userId, deviceId);
  if (!d.pinHash) throw new AppError("PIN_NOT_SET", "Set a PIN first. It's the way in when a fingerprint doesn't read.", 409);
  const expectedChallenge = await spendChallenge(d.id);
  const result = await verifyRegistrationResponse({ response: response as RegistrationResponseJSON, expectedChallenge, expectedOrigin: rp.origins, expectedRPID: rp.id, requireUserVerification: true }).catch(() => null);
  if (!result?.verified) throw failed();
  const c = result.registrationInfo.credential;
  await db
    .update(devices)
    .set({ fingerprintId: c.id, fingerprintKey: isoBase64URL.fromBuffer(c.publicKey), fingerprintCounter: c.counter, fingerprintSetAt: new Date() })
    .where(eq(devices.id, d.id));
  await note(userId, meta.surface, "auth.fingerprint_on", `Turned on fingerprint unlock on ${d.label ?? "a device"}`, meta.ip);
  return pinStatus(userId, d.id);
}

export async function fingerprintOff(userId: string, deviceId: string | undefined, meta: { surface: PinSurface; ip?: string | null }) {
  const d = await ownDevice(userId, deviceId);
  if (!d.fingerprintId) return pinStatus(userId, d.id);
  await db.update(devices).set(NO_FINGERPRINT).where(eq(devices.id, d.id));
  await note(userId, meta.surface, "auth.fingerprint_off", `Turned off fingerprint unlock on ${d.label ?? "a device"}`, meta.ip);
  return pinStatus(userId, d.id);
}

/* At the lock screen (the refresh token, no access token) ------------------ */

async function lockedDevice(rawRefresh: string | undefined | null, surface: PinSurface) {
  const held = await refreshHolder(rawRefresh, surface);
  if (!held) throw Errors.unauthenticated();
  const d = held.device;
  if (!d.pinHash || !d.fingerprintId || !d.fingerprintKey) throw new AppError("FINGERPRINT_NOT_SET", "Fingerprint unlock isn't on for this phone. Use your PIN.", 409);
  return d;
}

/** WebAuthn request options naming this phone's credential only. */
export async function fingerprintUnlockOptions(rawRefresh: string | undefined | null, surface: PinSurface, rp: RelyingParty) {
  const d = await lockedDevice(rawRefresh, surface);
  const options = await generateAuthenticationOptions({ rpID: rp.id, allowCredentials: [{ id: d.fingerprintId!, transports: ["internal"] }], userVerification: "required", timeout: 60_000 });
  await saveChallenge(d.id, options.challenge);
  return options;
}

/**
 * Unlock with the fingerprint. An answer the server can't verify counts as a wrong try, like a
 * wrong PIN (a finger the sensor doesn't know never gets this far: the phone itself refuses it).
 */
export async function unlockWithFingerprint(rawRefresh: string | undefined | null, surface: PinSurface, rp: RelyingParty, answer: unknown, meta: { ip?: string | null } = {}) {
  const d = await lockedDevice(rawRefresh, surface);
  const expectedChallenge = await spendChallenge(d.id);
  const response = answer as AuthenticationResponseJSON;
  const result =
    response?.id === d.fingerprintId
      ? await verifyAuthenticationResponse({
          response,
          expectedChallenge,
          expectedOrigin: rp.origins,
          expectedRPID: rp.id,
          credential: { id: d.fingerprintId!, publicKey: isoBase64URL.toBuffer(d.fingerprintKey!), counter: d.fingerprintCounter },
          requireUserVerification: true,
        }).catch(() => null)
      : null;
  if (!result?.verified) throw failed(await wrongTry(d, surface, meta));
  return openDevice(d, rawRefresh!, surface, { fingerprintCounter: result.authenticationInfo.newCounter });
}
