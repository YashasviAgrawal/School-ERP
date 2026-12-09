import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/server/db/client";
import { devices, refreshTokens } from "./schema";
import { keyedHash, safeEqual } from "./crypto";
import { ACCESS_TTL_SEC, type Surface } from "./tokens";

/**
 * The app lock (doc, login methods: "4-digit app PIN or fingerprint after the
 * first login"). A device with a PIN locks once it has gone unused this long.
 * It equals the access token's life on purpose: a token is issued no later
 * than the last use, so a phone left longer than this always comes back
 * through a refresh, and the refresh is where the lock is checked. Nothing
 * on the phone can skip it.
 */
export const LOCK_AFTER_SEC = ACCESS_TTL_SEC;
export const PIN_SURFACES = ["teacher", "family"] as const;
export type PinSurface = (typeof PIN_SURFACES)[number];
export const isPinSurface = (s: unknown): s is PinSurface => (PIN_SURFACES as readonly unknown[]).includes(s);

export function deviceLocked(d: { pinHash: string | null; lastSeenAt: Date }, now = new Date()) {
  return !!d.pinHash && now.getTime() - d.lastSeenAt.getTime() >= LOCK_AFTER_SEC * 1000;
}

/** The refresh token's row and its device, if the token is genuine and still usable. Nothing is rotated. */
export async function refreshHolder(raw: string | undefined | null, surface: Surface) {
  const [id, secret] = (raw ?? "").split(".");
  if (!id || !secret || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(refreshTokens).where(eq(refreshTokens.id, id));
  if (!row || row.surface !== surface || row.revokedAt || !safeEqual(row.tokenHash, keyedHash(secret))) return null;
  const now = new Date();
  if (row.expiresAt < now || row.absoluteExpiresAt < now) return null;
  const [device] = await db.select().from(devices).where(eq(devices.id, row.deviceId));
  if (!device || device.revokedAt) return null;
  return { row, device };
}

const touched = new Map<string, number>();

/**
 * The app was used on this device. Written at most once a minute per device.
 * It never wakes a locked device: an access token still in hand after "Lock
 * now" can't undo the lock; only the PIN (or signing in again) does.
 */
export async function touchDevice(deviceId: string | undefined | null) {
  if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) return;
  const now = Date.now();
  if ((touched.get(deviceId) ?? 0) > now - 60_000) return;
  if (touched.size > 10_000) touched.clear();
  touched.set(deviceId, now);
  await db
    .update(devices)
    .set({ lastSeenAt: new Date(now) })
    .where(and(eq(devices.id, deviceId), isNull(devices.revokedAt), or(isNull(devices.pinHash), gt(devices.lastSeenAt, new Date(now - LOCK_AFTER_SEC * 1000)))));
}

/** Forget the once-a-minute memory for a device (after it is locked on purpose). */
export function forgetTouch(deviceId: string) {
  touched.delete(deviceId);
}
