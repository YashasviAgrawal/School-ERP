import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { devices, users } from "@/server/core/identity/schema";
import { verifyAccessToken } from "@/server/core/identity/tokens";
import { translator } from "@/lib/i18n";
import { appClients, schools } from "@/server/core/platform/schema";
import { ownDevice } from "@/server/core/identity/pin";
import { rateLimit } from "@/server/core/http/rate-limit";
import { AppError, Errors } from "@/server/core/http/errors";
import { sendWebPush, subscriptionProblem, vapidKeys, type WebPushPayload } from "./web-push";

/**
 * Alerts on a phone (doc: "Delivered as a push notification and kept in an in-app list"). Each
 * signed-in phone can hold one way to reach it: the installed app's web-push subscription, or a
 * native app's FCM token. The inbox keeps everything whether or not push is on.
 */

export type PushInput = { kind: "web"; endpoint: string; keys: { p256dh: string; auth: string } } | { kind: "fcm"; token: string };
export type PushStatus = { on: boolean; kind: "web" | "fcm" | null; setAt: string | null; webPushKey: string | null };

/** The key the installed apps subscribe with (null: push isn't set up on this server). */
export const webPushKey = () => vapidKeys()?.publicKey ?? null;

const status = (d: { pushKind: "web" | "fcm" | null; pushToken: string | null; pushSetAt: Date | null }): PushStatus => ({
  on: Boolean(d.pushToken),
  kind: d.pushToken ? d.pushKind : null,
  setAt: d.pushToken && d.pushSetAt ? d.pushSetAt.toISOString() : null,
  webPushKey: webPushKey(),
});

export async function pushStatus(userId: string, deviceId: string | undefined): Promise<PushStatus> {
  return status(await ownDevice(userId, deviceId));
}

/**
 * Turn alerts on for this phone. A subscription belongs to one browser: if another sign-in on this
 * phone had it (someone else used the phone before, and never signed out), it is taken from them,
 * so their alerts stop showing here.
 */
export async function savePush(userId: string, deviceId: string | undefined, input: PushInput): Promise<PushStatus> {
  const d = await ownDevice(userId, deviceId);
  let token: string;
  let keys: { p256dh: string; auth: string } | null = null;
  if (input.kind === "web") {
    if (!webPushKey()) throw new AppError("PUSH_NOT_SET_UP", "Alerts on this phone aren't set up for this school system yet.", 409);
    const problem = subscriptionProblem(input);
    if (problem) throw Errors.validation(problem);
    token = input.endpoint;
    keys = { p256dh: input.keys.p256dh, auth: input.keys.auth };
  } else {
    token = input.token.trim();
    if (!/^[\w:.\-]{20,4096}$/.test(token)) throw Errors.validation("That push token doesn't look right.");
  }
  const now = new Date();
  await db.update(devices).set({ pushKind: null, pushToken: null, pushKeys: null, pushSetAt: null }).where(and(eq(devices.pushToken, token), ne(devices.id, d.id)));
  const [row] = await db.update(devices).set({ pushKind: input.kind, pushToken: token, pushKeys: keys, pushSetAt: now }).where(eq(devices.id, d.id)).returning();
  return status(row);
}

export async function removePush(userId: string, deviceId: string | undefined): Promise<PushStatus> {
  const d = await ownDevice(userId, deviceId);
  const [row] = await db.update(devices).set({ pushKind: null, pushToken: null, pushKeys: null, pushSetAt: null }).where(eq(devices.id, d.id)).returning();
  return status(row);
}

/** For the app's layout: the subscription this phone has on the server, and the key (no throw: a page must render). */
export async function phonePush(userId: string, deviceId: string | undefined | null) {
  const key = webPushKey();
  if (!key || !deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) return { key, endpoint: null as string | null };
  const [d] = await db
    .select({ kind: devices.pushKind, token: devices.pushToken })
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.userId, userId), isNull(devices.revokedAt)));
  return { key, endpoint: d?.kind === "web" ? d.token : null };
}

/* ------------------------------------------------------------------ sending to phones */

export type PushDevice = {
  id: string;
  userId: string;
  kind: "web" | "fcm" | null;
  token: string;
  keys: { p256dh: string; auth: string } | null;
  app: "platform" | "admin" | "teacher" | "family";
  /** a school's own app: only that school's alerts, with its icon */
  clientSchoolId: string | null;
  clientSchoolCode: string | null;
};

export type Alert = { title: string; body?: string | null; url: string; tag?: string; urgent?: boolean };

/**
 * Every phone of these people that has alerts on and is still signed in: a phone that signed out,
 * whose session ran out, or that was signed out by wrong PINs gets nothing, even though the browser
 * still holds the subscription. Signing in again on the same phone brings the alerts back.
 */
export async function pushDevicesOf(userIds: string[]): Promise<PushDevice[]> {
  if (!userIds.length) return [];
  const rows = await db
    .select({
      id: devices.id,
      userId: devices.userId,
      kind: devices.pushKind,
      token: devices.pushToken,
      keys: devices.pushKeys,
      app: appClients.type,
      clientSchoolId: appClients.schoolId,
      clientSchoolCode: schools.code,
    })
    .from(devices)
    .innerJoin(appClients, eq(appClients.id, devices.clientId))
    .leftJoin(schools, eq(schools.id, appClients.schoolId))
    .where(
      and(
        inArray(devices.userId, userIds),
        isNotNull(devices.pushToken),
        isNull(devices.revokedAt),
        sql`exists (select 1 from refresh_tokens rt where rt.user_id = ${devices.userId} and rt.device_id = ${devices.id} and rt.revoked_at is null and rt.expires_at > now() and rt.absolute_expires_at > now())`,
      ),
    );
  return rows.map((r) => ({ ...r, token: r.token! }));
}

/** Whether a phone's app is the one an alert is for: the right app, and not another school's own app. */
export function reaches(device: PushDevice, alert: { audience: string | null; schoolId: string }) {
  if (!alert.audience) return true;
  return device.app === alert.audience && (!device.clientSchoolId || device.clientSchoolId === alert.schoolId);
}

/** The phone's icon for an alert: the app's own, or the school's own app's. */
function look(device: PushDevice): Pick<WebPushPayload, "icon" | "badge"> {
  const app = device.app === "teacher" ? "teacher" : "family";
  return { icon: `/pwa/${app}/icon/192${device.clientSchoolCode ? `?school=${device.clientSchoolCode}` : ""}`, badge: `/pwa/${app}/icon/96/badge` };
}

/**
 * Send one alert to one phone. Web push goes to the browser's push service when the keys are set;
 * FCM (native apps) and an unconfigured server log it instead, as SMS does in development.
 * "gone": the phone no longer takes alerts, and is forgotten.
 */
export async function pushToDevice(device: PushDevice, alert: Alert): Promise<"sent" | "gone"> {
  if (device.kind === "web" && device.keys && vapidKeys()) {
    const res = await sendWebPush({ endpoint: device.token, keys: device.keys }, { ...alert, ...look(device) });
    if (res === "gone") await db.update(devices).set({ pushKind: null, pushToken: null, pushKeys: null, pushSetAt: null }).where(and(eq(devices.id, device.id), eq(devices.pushToken, device.token)));
    return res;
  }
  if (process.env.NODE_ENV !== "test") console.log(`[push → ${device.kind ?? "device"} ${device.token.slice(0, 16)}…] ${alert.title}${alert.body ? ` — ${alert.body}` : ""}`);
  return "sent";
}

/** "Send a test alert": shows on this phone now, in the person's language, so they can see alerts work. */
export async function testPush(userId: string, deviceId: string | undefined) {
  const d = await ownDevice(userId, deviceId);
  if (!d.pushToken) throw new AppError("PUSH_OFF", "Turn alerts on for this phone first.", 409);
  await rateLimit(`push:test:${d.id}`, 5, 15 * 60);
  const [device] = (await pushDevicesOf([userId])).filter((x) => x.id === d.id);
  if (!device) throw new AppError("PUSH_OFF", "Turn alerts on for this phone first.", 409);
  const [u] = await db.select({ lang: users.preferredLanguage }).from(users).where(eq(users.id, userId));
  const t = translator(u?.lang).push;
  const app = device.app === "teacher" ? "teacher" : "family";
  const res = await pushToDevice(device, { title: t.testTitle, body: t.testBody, url: `/${app}/notifications`, tag: `test-${Date.now()}` });
  if (res === "gone") throw new AppError("PUSH_GONE", "This phone stopped taking alerts. Turn them on again.", 409);
  return { sent: true as const };
}

/** Alerts are for parents and teachers; a student's own login gets none. */
export const NO_PUSH_FOR_STUDENTS = () => new AppError("STUDENT_LOGIN", "Alerts go to parents' phones; a student login doesn't get them.", 403);

/** The REST caller of /api/{teacher|family}/v1/me/push: the token's own phone. */
export async function pushCaller(surface: string, auth: string | null) {
  if (surface !== "teacher" && surface !== "family") throw Errors.notFound("Alerts");
  const claims = await verifyAccessToken(auth?.replace(/^Bearer\s+/i, ""), surface);
  if (!claims) throw Errors.unauthenticated();
  if (claims.knd === "student") throw NO_PUSH_FOR_STUDENTS();
  return { claims, surface };
}
