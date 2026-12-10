import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withSystem } from "@/server/db/tenant";
import { audit } from "@/server/core/audit";
import { AppError, Errors } from "@/server/core/http/errors";
import { devices, refreshTokens, users } from "./schema";
import { hashPassword, verifyPassword } from "./crypto";
import { forgetTouch, isPinSurface, LOCK_AFTER_SEC, refreshHolder, type PinSurface } from "./lock";
import { verifyAccessToken } from "./tokens";
import { refreshSession, type IssuedSession } from "./service";
import { pinProblem, type PinProblem } from "@/lib/pin";

export { pinProblem };

/** Wrong PINs allowed before the device is signed out and needs an OTP again. */
export const MAX_PIN_TRIES = 5;

const PROBLEM_TEXT: Record<PinProblem, string> = {
  PIN_FORMAT: "Use exactly 4 digits.",
  PIN_SAME_DIGITS: "Pick a PIN that's harder to guess than the same digit four times.",
  PIN_RUN: "Pick a PIN that's harder to guess than a run like 1234.",
};

/** The PIN is hashed with the device's id, so it opens that device only. */
const material = (deviceId: string, pin: string) => `${deviceId}:${pin}`;

export async function ownDevice(userId: string, deviceId: string | undefined) {
  if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) throw Errors.unauthenticated();
  const [d] = await db.select().from(devices).where(and(eq(devices.id, deviceId), eq(devices.userId, userId)));
  if (!d || d.revokedAt) throw Errors.unauthenticated();
  return d;
}

export async function note(userId: string, surface: string, action: string, summary: string, ip?: string | null) {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId));
  await withSystem((tx) => audit(tx, { schoolId: null, actorId: userId, actorName: u?.name ?? null, surface, action, summary, ip: ip ?? null }));
}

export type PinStatus = { set: boolean; setAt: Date | null; offer: boolean; fingerprint: boolean; lockAfterMinutes: number };

/** This device's app lock, for More and the app's own lock watcher. Never throws. */
export async function appLock(userId: string, deviceId: string | undefined | null) {
  if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) return { on: false, fingerprint: false };
  const [d] = await db
    .select({ pin: devices.pinHash, fingerprint: devices.fingerprintId })
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.userId, userId), isNull(devices.revokedAt)));
  return { on: !!d?.pin, fingerprint: !!d?.pin && !!d?.fingerprint };
}

export async function appLockOn(userId: string, deviceId: string | undefined | null) {
  return (await appLock(userId, deviceId)).on;
}

/**
 * offer: the app should offer to set a PIN (none yet, and "Not now" wasn't chosen on this device).
 * fingerprint: this device can also be opened with its fingerprint.
 */
export async function pinStatus(userId: string, deviceId: string | undefined): Promise<PinStatus> {
  const d = await ownDevice(userId, deviceId);
  return { set: !!d.pinHash, setAt: d.pinSetAt, offer: !d.pinHash && !d.pinSkippedAt, fingerprint: !!d.pinHash && !!d.fingerprintId, lockAfterMinutes: LOCK_AFTER_SEC / 60 };
}

/** Clearing the PIN clears the fingerprint too: the PIN is the way in when a fingerprint doesn't read. */
export const NO_FINGERPRINT = { fingerprintId: null, fingerprintKey: null, fingerprintCounter: 0, fingerprintSetAt: null, webauthnChallenge: null, webauthnChallengeAt: null };

export async function setPin(userId: string, deviceId: string | undefined, pin: string, meta: { surface: PinSurface; ip?: string | null }) {
  const problem = pinProblem(pin);
  if (problem) throw new AppError(problem, PROBLEM_TEXT[problem], 422);
  const d = await ownDevice(userId, deviceId);
  const had = !!d.pinHash;
  const now = new Date();
  await db
    .update(devices)
    .set({ pinHash: await hashPassword(material(d.id, pin)), pinSetAt: now, pinFailures: 0, lastSeenAt: now })
    .where(eq(devices.id, d.id));
  await note(userId, meta.surface, had ? "auth.pin_changed" : "auth.pin_set", `${had ? "Changed" : "Set"} the app PIN on ${d.label ?? "a device"}`, meta.ip);
  return pinStatus(userId, d.id);
}

export async function removePin(userId: string, deviceId: string | undefined, meta: { surface: PinSurface; ip?: string | null }) {
  const d = await ownDevice(userId, deviceId);
  if (!d.pinHash) return pinStatus(userId, d.id);
  await db.update(devices).set({ pinHash: null, pinSetAt: null, pinFailures: 0, pinSkippedAt: new Date(), ...NO_FINGERPRINT }).where(eq(devices.id, d.id));
  await note(userId, meta.surface, "auth.pin_removed", `Turned off the app PIN on ${d.label ?? "a device"}`, meta.ip);
  return pinStatus(userId, d.id);
}

/** "Not now" on the offer after login. */
export async function skipPin(userId: string, deviceId: string | undefined) {
  const d = await ownDevice(userId, deviceId);
  await db.update(devices).set({ pinSkippedAt: new Date() }).where(eq(devices.id, d.id));
  return pinStatus(userId, d.id);
}

/** "Lock now": the next screen asks for the PIN. */
export async function lockNow(userId: string, deviceId: string | undefined) {
  const d = await ownDevice(userId, deviceId);
  if (!d.pinHash) throw new AppError("PIN_NOT_SET", "Set a PIN first.", 409);
  await db.update(devices).set({ lastSeenAt: new Date(Date.now() - (LOCK_AFTER_SEC + 1) * 1000) }).where(eq(devices.id, d.id));
  forgetTouch(d.id);
  return { locked: true };
}

/** Sign one device out everywhere and clear its PIN (too many wrong PINs, or "Forgot PIN"). */
async function signOutDevice(deviceId: string) {
  const now = new Date();
  await db.update(refreshTokens).set({ revokedAt: now }).where(and(eq(refreshTokens.deviceId, deviceId), isNull(refreshTokens.revokedAt)));
  await db.update(devices).set({ pinHash: null, pinSetAt: null, pinFailures: 0, pinSkippedAt: null, ...NO_FINGERPRINT }).where(eq(devices.id, deviceId));
}

type Device = typeof devices.$inferSelect;

/**
 * One wrong try at the lock screen (a wrong PIN, or a fingerprint the server can't verify): the
 * tries left, or the fifth signs the device out and throws PIN_LOCKED_OUT.
 */
export async function wrongTry(d: Device, surface: PinSurface, meta: { ip?: string | null }) {
  const [u] = await db
    .update(devices)
    .set({ pinFailures: sql`${devices.pinFailures} + 1` })
    .where(eq(devices.id, d.id))
    .returning({ n: devices.pinFailures });
  const left = MAX_PIN_TRIES - u.n;
  if (left <= 0) {
    await signOutDevice(d.id);
    await note(d.userId, surface, "auth.pin_locked_out", `Signed out after ${MAX_PIN_TRIES} wrong tries at the app lock on ${d.label ?? "a device"}`, meta.ip);
    throw new AppError("PIN_LOCKED_OUT", "Too many wrong PINs. Please sign in again with an OTP.", 401);
  }
  return left;
}

/** The lock screen was passed: reset the tries and continue the session (fresh access token, rotated refresh token). */
export async function openDevice(d: Device, rawRefresh: string, surface: PinSurface, extra: Partial<Device> = {}): Promise<IssuedSession> {
  await db.update(devices).set({ ...extra, pinFailures: 0, lastSeenAt: new Date() }).where(eq(devices.id, d.id));
  const session = await refreshSession(rawRefresh, surface, { unlocked: true });
  if (!session) throw Errors.unauthenticated();
  return session;
}

/** Unlock with the PIN. Each wrong PIN counts; the fifth signs the device out. */
export async function unlockWithPin(rawRefresh: string | undefined | null, surface: PinSurface, pin: string, meta: { ip?: string | null } = {}): Promise<IssuedSession> {
  const held = await refreshHolder(rawRefresh, surface);
  if (!held) throw Errors.unauthenticated();
  const d = held.device;
  if (d.pinHash) {
    const ok = /^\d{4}$/.test(pin) && (await verifyPassword(material(d.id, pin), d.pinHash));
    if (!ok) {
      const left = await wrongTry(d, surface, meta);
      throw new AppError("PIN_WRONG", `Wrong PIN. ${left === 1 ? "1 try" : `${left} tries`} left.`, 401, { triesLeft: left });
    }
  }
  return openDevice(d, rawRefresh!, surface);
}

/** "Forgot PIN": sign this device out and clear its PIN; an OTP signs back in and a new PIN can be set. */
export async function forgetPin(rawRefresh: string | undefined | null, surface: PinSurface, meta: { ip?: string | null } = {}) {
  const held = await refreshHolder(rawRefresh, surface);
  if (!held) return;
  await signOutDevice(held.device.id);
  await note(held.device.userId, surface, "auth.pin_forgotten", `Forgot the app PIN on ${held.device.label ?? "a device"}; signed out to sign in again with an OTP`, meta.ip);
}

/** For the REST routes under /api/{teacher|family}/v1/me/pin: the caller and their app. */
/**
 * A student's own login has no app lock: a forgotten PIN is reset with an OTP to the
 * account's mobile, and a student login has none. Its parent can turn it off instead.
 */
export const NO_LOCK_FOR_STUDENTS = () => new AppError("STUDENT_LOGIN", "A student login doesn't use an app lock.", 403);

export async function pinCaller(surface: string, auth: string | null) {
  if (!isPinSurface(surface)) throw Errors.notFound("App PIN");
  const claims = await verifyAccessToken(auth?.replace(/^Bearer\s+/i, ""), surface);
  if (!claims) throw Errors.unauthenticated();
  if (claims.knd === "student") throw NO_LOCK_FOR_STUDENTS();
  return { claims, surface };
}
