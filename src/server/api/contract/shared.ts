import { z } from "zod";
import { credentialJson } from "@/server/core/identity/fingerprint";
import { op } from "./define";
import { AppLock, Cursor, IsoDateTime, Ok, PushStatus, Uuid, WebAuthnOptions } from "./common";

/** Operations every app surface has (`/api/{surface}/v1/...`), shaped once. */
export const sharedBodies = {
  markRead: z.object({ read: z.union([z.literal("all"), z.array(z.uuid()).min(1).max(200)]).describe('"all", or the ids to mark as read') }),
  setPin: z.object({ pin: z.string().max(8).describe("4 digits; not 1111 or 1234") }),
  fingerprint: credentialJson,
  push: z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("web"),
        endpoint: z.url().max(1000).describe("PushSubscription.endpoint"),
        keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }).describe("PushSubscription keys, base64url"),
      })
      .describe("The installed app's web-push subscription (PushSubscription.toJSON())"),
    z.object({ kind: z.literal("fcm"), token: z.string().min(20).max(4096).describe("The native app's FCM registration token") }),
  ]),
};

export const configOp = (surface: "platform" | "admin" | "teacher" | "family") =>
  op({
    id: "getConfig",
    method: "get",
    path: "/config",
    tag: "App",
    summary: "Modules on, permissions, and the minimum and latest app version",
    description:
      "Call it at start-up. Without a token it still answers the version check. Below `minSupportedVersion` show a blocking “Please update” screen with `storeUrl`; below `latestVersion`, a dismissible banner.",
    auth: false,
    response: z.object({
      surface: z.literal(surface),
      apiVersion: z.string(),
      minSupportedVersion: z.string(),
      latestVersion: z.string(),
      updateRequired: z.boolean(),
      updateAvailable: z.boolean(),
      storeUrl: z.string().nullable(),
      modules: z.array(z.string()).describe("Module keys switched on for the school, e.g. attendance, diary"),
      permissions: z.record(z.string(), z.string()).describe("Permission key → scope (school or assigned)"),
      languages: z.array(z.string()),
      ...(surface === "family" ? { privacyNotice: z.object({ version: z.string(), acknowledged: z.boolean() }).optional().describe("Signed in: show the notice until it is acknowledged") } : {}),
      ...(surface === "teacher" || surface === "family"
        ? {
            tour: z.object({ seen: z.boolean() }).optional().describe("Signed in: show the first-launch tour until seen"),
            webPushKey: z.string().nullable().optional().describe("The VAPID public key the installed app subscribes to web push with; null when push isn't set up"),
          }
        : {}),
    }),
    errors: [404],
  });

const Notification = z.object({
  id: Uuid,
  type: z.string().describe("e.g. announcement.published, attendance.absent"),
  title: z.string(),
  body: z.string().nullable(),
  link: z.string().nullable().describe("Deep link to the exact item"),
  tone: z.enum(["info", "success", "warning", "danger"]),
  studentId: Uuid.nullable().describe("Family: the child it is about (switch to that child before opening the link)"),
  read: z.boolean(),
  createdAt: IsoDateTime,
});

export const inboxOps = [
  op({
    id: "listNotifications",
    method: "get",
    path: "/me/notifications",
    tag: "Notifications",
    summary: "The notification inbox, newest first, with the unread count",
    query: { cursor: z.string().optional(), limit: z.number().int().min(1).max(100).optional().describe("Default 50") },
    response: z.object({ unread: z.number().int(), items: z.array(Notification), nextCursor: Cursor }),
    errors: [401, 404, 422],
  }),
  op({ id: "markNotificationsRead", method: "post", path: "/me/notifications", tag: "Notifications", summary: "Mark notifications as read", body: sharedBodies.markRead, response: Ok, errors: [401, 404, 422] }),
];

const Tour = z.object({ app: z.enum(["teacher", "family"]), seen: z.boolean() });

export const appOps = [
  op({ id: "getAppLock", method: "get", path: "/me/pin", tag: "App lock", summary: "This phone's app lock", response: AppLock, errors: [401, 403, 404] }),
  op({ id: "setPin", method: "put", path: "/me/pin", tag: "App lock", summary: "Set or change this phone's PIN", body: sharedBodies.setPin, response: AppLock, errors: [401, 403, 404, 422] }),
  op({ id: "removePin", method: "delete", path: "/me/pin", tag: "App lock", summary: "Turn the app lock off on this phone", response: AppLock, errors: [401, 403, 404] }),
  op({ id: "lockNow", method: "post", path: "/me/pin/lock", tag: "App lock", summary: "Lock now: the next refresh asks for the PIN", response: z.object({ locked: z.literal(true) }), errors: [401, 403, 404, 409] }),
  op({
    id: "fingerprintSetupOptions",
    method: "post",
    path: "/me/fingerprint/options",
    tag: "App lock",
    summary: "WebAuthn creation options for this phone's fingerprint sensor",
    description: "409 PIN_NOT_SET until the phone has a PIN: the PIN stays the way in when a finger doesn't read.",
    response: WebAuthnOptions,
    errors: [401, 403, 404, 409],
  }),
  op({ id: "setFingerprint", method: "put", path: "/me/fingerprint", tag: "App lock", summary: "Turn fingerprint unlock on with the sensor's answer", body: sharedBodies.fingerprint, response: AppLock, errors: [400, 401, 403, 404, 409, 422] }),
  op({ id: "removeFingerprint", method: "delete", path: "/me/fingerprint", tag: "App lock", summary: "Turn fingerprint unlock off; the PIN stays", response: AppLock, errors: [401, 403, 404] }),
  op({
    id: "getPush",
    method: "get",
    path: "/me/push",
    tag: "Alerts",
    summary: "Whether this phone gets alerts",
    response: PushStatus,
    errors: [401, 403, 404],
  }),
  op({
    id: "setPush",
    method: "put",
    path: "/me/push",
    tag: "Alerts",
    summary: "Turn alerts on for this phone",
    description:
      "Send the installed app's web-push subscription, or a native app's FCM token. One per phone: sending again replaces it, and a subscription another sign-in on this phone had is taken from it. Web push goes only to the browsers' own push services.",
    body: sharedBodies.push,
    response: PushStatus,
    errors: [401, 403, 404, 409, 422],
  }),
  op({ id: "removePush", method: "delete", path: "/me/push", tag: "Alerts", summary: "Turn alerts off for this phone (the inbox still gets everything)", response: PushStatus, errors: [401, 403, 404] }),
  op({ id: "testPush", method: "post", path: "/me/push/test", tag: "Alerts", summary: "Send a test alert to this phone", response: z.object({ sent: z.literal(true) }), errors: [401, 403, 404, 409, 429] }),
  op({ id: "getTour", method: "get", path: "/me/tour", tag: "App", summary: "Whether the first-launch tour was seen", response: Tour, errors: [401, 404] }),
  op({ id: "finishTour", method: "post", path: "/me/tour", tag: "App", summary: "The tour was finished or skipped", response: Tour, errors: [401, 404] }),
];
