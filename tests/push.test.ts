/**
 * Alerts on the phone (doc: "Delivered as a push notification and kept in an in-app list"; "All
 * alerts go through one Notifications service: push, SMS and the in-app inbox"). The installed apps
 * subscribe to web push; the server encrypts each alert to the phone (RFC 8291) and signs it (VAPID,
 * RFC 8292). Here a local push service stands in for Google's or Apple's, and decrypts what it gets
 * with the phone's own key.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { createDecipheriv, createECDH, hkdfSync, randomBytes, type ECDH } from "node:crypto";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { importJWK, jwtVerify } from "jose";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { devices, refreshTokens, users } from "@/server/core/identity/schema";
import { notificationDeliveries, notificationPreferences, notifications } from "@/server/core/notifications/schema";
import { rateLimitHits } from "@/server/core/http/schema";
import { issueRefreshToken, registerDevice, revokeRefreshToken, signAccessToken } from "@/server/core/identity/tokens";
import { COMMON_CLIENTS } from "@/server/core/platform/schools";
import { notify } from "@/server/core/notifications";
import { deliverQueued } from "@/server/core/notifications/delivery";
import { openNotification } from "@/server/core/notifications/open";
import { encryptPayload, newVapidKeys, pushServiceAllowed, vapidAuthorization } from "@/server/core/notifications/web-push";
import { DELETE as pushDELETE, GET as pushGET, PUT as pushPUT } from "@/app/api/[surface]/v1/me/push/route";
import { POST as pushTestPOST } from "@/app/api/[surface]/v1/me/push/test/route";
import { GET as configGET } from "@/app/api/[surface]/v1/config/route";
import { call, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup, BRANDED_A } = twoSchools({ hex: "f9f9", code: "WEBPUSH", prefix: "9876548" });

/* ------------------------------------------------------------------ a push service on this machine */

type Got = { path: string; headers: Record<string, string | string[] | undefined>; body: Buffer };
const got: Got[] = [];
const answers: number[] = [];
let server: Server;
let base = "";

const KEYS = newVapidKeys();
const saved = { pub: process.env.VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY, sub: process.env.VAPID_SUBJECT, extra: process.env.WEB_PUSH_EXTRA_HOSTS };

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      got.push({ path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks) });
      res.statusCode = answers.shift() ?? 201;
      res.end();
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  base = `http://127.0.0.1:${port}`;
  process.env.VAPID_PUBLIC_KEY = KEYS.publicKey;
  process.env.VAPID_PRIVATE_KEY = KEYS.privateKey;
  process.env.VAPID_SUBJECT = "mailto:alerts@school.example";
  process.env.WEB_PUSH_EXTRA_HOSTS = `127.0.0.1:${port}`;
  await setup();
}, 60_000);

afterAll(async () => {
  await withSystem((tx) => tx.delete(rateLimitHits).where(like(rateLimitHits.bucket, "push:%")));
  await cleanup();
  await new Promise((ok) => server.close(ok));
  for (const [k, v] of [["VAPID_PUBLIC_KEY", saved.pub], ["VAPID_PRIVATE_KEY", saved.priv], ["VAPID_SUBJECT", saved.sub], ["WEB_PUSH_EXTRA_HOSTS", saved.extra]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await sqlClient.end();
});

beforeEach(() => {
  got.length = 0;
  answers.length = 0;
});

/* ------------------------------------------------------------------ a phone */

/** A browser's push subscription: its own key pair and auth secret, at our push service. */
function browser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `${base}/send/${randomBytes(8).toString("hex")}`;
  return { ecdh, auth, sub: { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } } };
}

/** What the phone reads: the alert, decrypted with its own key (RFC 8291 in reverse). */
function read(body: Buffer, ecdh: ECDH, auth: Buffer) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const serverKey = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const shared = ecdh.computeSecret(serverKey);
  const ikm = Buffer.from(hkdfSync("sha256", shared, auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), serverKey]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2); // the last record
  return JSON.parse(plain.subarray(0, plain.length - 1).toString());
}

/** A phone signed in to an app (a real device row), and its access token. */
async function phone(who: "parent" | "teacher", clientId?: string) {
  const surface = who === "teacher" ? "teacher" : "family";
  const userId = who === "teacher" ? w.A.teacher : w.A.parent;
  const cid = clientId ?? COMMON_CLIENTS[surface];
  const deviceId = await registerDevice(userId, cid, "Test phone");
  const refresh = await issueRefreshToken({ userId, deviceId, clientId: cid, surface, schoolId: who === "teacher" ? w.A.id : null });
  const access = await signAccessToken({ sub: userId, srf: surface, cid, did: deviceId, ...(who === "teacher" ? { sch: w.A.id } : { stu: [w.A.kid], knd: "parent" as const }) });
  return { surface, userId, deviceId, access, refresh: refresh.token };
}

const turnOn = (p: { access: string; surface: string }, body: unknown) => call(pushPUT, `/api/${p.surface}/v1/me/push`, { surface: p.surface }, { token: p.access, method: "PUT", body });
const deviceRow = async (id: string) => (await withSystem((tx) => tx.select().from(devices).where(eq(devices.id, id))))[0];
const deliveries = (userId: string) => withSystem((tx) => tx.select().from(notificationDeliveries).where(and(eq(notificationDeliveries.userId, userId), eq(notificationDeliveries.channel, "push"))));
/** Each test starts with no phone taking alerts and nothing waiting to go (the schools' setup queues alerts too). */
async function quiet() {
  await withSystem((tx) => tx.update(devices).set({ pushKind: null, pushToken: null, pushKeys: null, pushSetAt: null }).where(inArray(devices.userId, [w.A.parent, w.A.teacher])));
  await deliverQueued();
  got.length = 0;
}

async function alert(school: "A" | "B", to: string, n: { audience: "family" | "teacher"; type?: string; important?: boolean; hi?: boolean; link?: string }) {
  const schoolId = w[school].id;
  await withTenant({ schoolId }, (tx) =>
    notify(tx, schoolId, [{ userId: to, studentId: n.audience === "family" ? w.A.kid : null }], {
      audience: n.audience,
      type: n.type ?? "announcement.published",
      title: "Annual Day on Friday",
      body: "Gates open at 9 am.",
      ...(n.hi ? { hi: { title: "शुक्रवार को वार्षिक उत्सव", body: "गेट सुबह 9 बजे खुलेंगे।" } } : {}),
      link: n.link ?? `/${n.audience}/notices`,
      important: n.important,
    }),
  );
}

/* ------------------------------------------------------------------ the cryptography */

describe("encryption and signing", () => {
  it("encrypts exactly as the RFC 8291 worked example", () => {
    const out = encryptPayload(
      { endpoint: "https://push.example.net/x", keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" } },
      Buffer.from("When I grow up, I want to be a watermelon"),
      { salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), serverPrivateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url") },
    );
    expect(out.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("signs for the push service it sends to, for 12 hours, with our public key", async () => {
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc");
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(m[2]).toBe(KEYS.publicKey);
    const pub = Buffer.from(KEYS.publicKey, "base64url");
    const key = await importJWK({ kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") }, "ES256");
    const { payload } = await jwtVerify(m[1], key, { audience: "https://fcm.googleapis.com" });
    expect(payload.sub).toBe("mailto:alerts@school.example");
    expect(payload.exp! - Date.now() / 1000).toBeGreaterThan(11.9 * 3600);
    expect(payload.exp! - Date.now() / 1000).toBeLessThanOrEqual(12 * 3600);
  });

  it("only ever sends to the browsers' own push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
      "https://web.push.apple.com/QGx",
      `${base}/send/x`,
    ])
      expect(pushServiceAllowed(ok), ok).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "http://127.0.0.1:5432/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil-push.apple.com.example/x",
      "not a url",
    ])
      expect(pushServiceAllowed(bad), bad).toBe(false);
  });
});

/* ------------------------------------------------------------------ turning alerts on */

describe("turning alerts on for a phone", () => {
  it("keeps the installed app's subscription on this phone, and turns it off again", async () => {
    const p = await phone("parent");
    const off = await call(pushGET, "/api/family/v1/me/push", { surface: "family" }, { token: p.access });
    expect(off.json).toEqual({ on: false, kind: null, setAt: null, webPushKey: KEYS.publicKey });
    const { sub } = browser();
    const on = await turnOn(p, { kind: "web", ...sub });
    expect(on.status).toBe(200);
    expect(on.json).toMatchObject({ on: true, kind: "web" });
    expect(await deviceRow(p.deviceId)).toMatchObject({ pushKind: "web", pushToken: sub.endpoint, pushKeys: sub.keys });
    const gone = await call(pushDELETE, "/api/family/v1/me/push", { surface: "family" }, { token: p.access, method: "DELETE" });
    expect(gone.json).toMatchObject({ on: false });
    expect(await deviceRow(p.deviceId)).toMatchObject({ pushToken: null, pushKeys: null });
  });

  it("refuses an address that isn't a push service, and keys that aren't real", async () => {
    const p = await phone("teacher");
    const { sub } = browser();
    for (const endpoint of ["https://169.254.169.254/latest", "http://10.0.0.5:8080/x", "https://intranet.school.example/x"]) {
      const res = await turnOn(p, { kind: "web", ...sub, endpoint });
      expect(res.status, endpoint).toBe(422);
    }
    const notAPoint = Buffer.alloc(65, 7);
    notAPoint[0] = 4;
    expect((await turnOn(p, { kind: "web", ...sub, keys: { ...sub.keys, p256dh: notAPoint.toString("base64url") } })).status).toBe(422);
    expect((await turnOn(p, { kind: "web", ...sub, keys: { ...sub.keys, auth: "short" } })).status).toBe(422);
    expect((await deviceRow(p.deviceId)).pushToken).toBeNull();
  });

  it("takes a subscription another sign-in on the same phone had, so their alerts stop showing here", async () => {
    const before = await phone("parent");
    const { sub } = browser();
    await turnOn(before, { kind: "web", ...sub });
    const after = await phone("teacher");
    await turnOn(after, { kind: "web", ...sub });
    expect((await deviceRow(before.deviceId)).pushToken).toBeNull();
    expect((await deviceRow(after.deviceId)).pushToken).toBe(sub.endpoint);
  });

  it("takes a native app's FCM token too", async () => {
    const p = await phone("teacher");
    const res = await turnOn(p, { kind: "fcm", token: "fcm-token-" + "a".repeat(140) });
    expect(res.json).toMatchObject({ on: true, kind: "fcm" });
  });

  it("says when push isn't set up on the server, and the config hands out the key", async () => {
    const p = await phone("parent");
    const teacherConfig = await call(configGET, "/api/teacher/v1/config", { surface: "teacher" });
    expect(teacherConfig.json.webPushKey).toBe(KEYS.publicKey);
    expect((await call(configGET, "/api/admin/v1/config", { surface: "admin" })).json).not.toHaveProperty("webPushKey");
    const key = process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    try {
      expect((await turnOn(p, { kind: "web", ...browser().sub })).status).toBe(409);
      expect((await call(configGET, "/api/family/v1/config", { surface: "family" })).json.webPushKey).toBeNull();
    } finally {
      process.env.VAPID_PUBLIC_KEY = key;
    }
  });

  it("is for parents and teachers: a student's own login gets none", async () => {
    const t = await signAccessToken({ sub: w.A.parent, srf: "family", cid: COMMON_CLIENTS.family, did: "x", stu: [w.A.kid], knd: "student" });
    const res = await call(pushGET, "/api/family/v1/me/push", { surface: "family" }, { token: t });
    expect(res.status).toBe(403);
    expect(res.json).toMatchObject({ error: { code: "STUDENT_LOGIN" } });
    expect((await call(pushGET, "/api/admin/v1/me/push", { surface: "admin" }, { token: t })).status).toBe(404);
  });
});

/* ------------------------------------------------------------------ alerts reaching phones */

describe("alerts reach the phone", () => {
  it("encrypted to that phone, signed by us, and opening the exact item when tapped", async () => {
    await quiet();
    const p = await phone("parent");
    const b = browser();
    await turnOn(p, { kind: "web", ...b.sub });
    await alert("A", w.A.parent, { audience: "family" });
    await deliverQueued();
    expect(got).toHaveLength(1);
    const req = got[0];
    expect(req.path).toBe(new URL(b.sub.endpoint).pathname);
    expect(req.headers).toMatchObject({ "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "normal" });
    expect(String(req.headers.authorization)).toMatch(new RegExp(`^vapid t=.+, k=${KEYS.publicKey}$`));
    const shown = read(req.body, b.ecdh, b.auth);
    const [n] = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.title, "Annual Day on Friday"))).orderBy(desc(notifications.createdAt)).limit(1));
    expect(shown).toEqual({ title: "Annual Day on Friday", body: "Gates open at 9 am.", url: `/family/notifications/open/${n.id}`, tag: n.id, urgent: false, icon: "/pwa/family/icon/192", badge: "/pwa/family/icon/96/badge" });
    expect((await deliveries(w.A.parent)).find((d) => d.notificationId === n.id)).toMatchObject({ status: "sent", audience: "family", title: "Annual Day on Friday" });
    // the push service can't read it: the text isn't in what it got
    expect(req.body.toString("latin1")).not.toContain("Annual");
  });

  it("in the person's own language; urgent ones wake the phone", async () => {
    await quiet();
    const p = await phone("parent");
    const b = browser();
    await turnOn(p, { kind: "web", ...b.sub });
    await withSystem((tx) => tx.update(users).set({ preferredLanguage: "hi" }).where(eq(users.id, w.A.parent)));
    try {
      await alert("A", w.A.parent, { audience: "family", hi: true, important: true });
      await deliverQueued();
    } finally {
      await withSystem((tx) => tx.update(users).set({ preferredLanguage: "en" }).where(eq(users.id, w.A.parent)));
    }
    expect(got[0].headers).toMatchObject({ urgency: "high", ttl: String(4 * 3600) });
    expect(read(got[0].body, b.ecdh, b.auth)).toMatchObject({ title: "शुक्रवार को वार्षिक उत्सव", body: "गेट सुबह 9 बजे खुलेंगे।", urgent: true });
  });

  it("only in the app it is for, and a school's own app gets only that school's alerts", async () => {
    await quiet();
    const family = await phone("parent");
    const ownApp = await phone("parent", BRANDED_A);
    const [fb, ob] = [browser(), browser()];
    await turnOn(family, { kind: "web", ...fb.sub });
    await turnOn(ownApp, { kind: "web", ...ob.sub });
    // the same person also signed in to the teacher app on another phone
    const teacherUser = w.A.parent;
    const tDevice = await registerDevice(teacherUser, COMMON_CLIENTS.teacher, "Staff phone");
    await issueRefreshToken({ userId: teacherUser, deviceId: tDevice, clientId: COMMON_CLIENTS.teacher, surface: "teacher", schoolId: w.A.id });
    const tb = browser();
    const tToken = await signAccessToken({ sub: teacherUser, srf: "teacher", cid: COMMON_CLIENTS.teacher, did: tDevice, sch: w.A.id });
    await turnOn({ access: tToken, surface: "teacher" }, { kind: "web", ...tb.sub });

    await alert("A", w.A.parent, { audience: "family" });
    await deliverQueued();
    expect(got.map((g) => g.path).sort()).toEqual([new URL(fb.sub.endpoint).pathname, new URL(ob.sub.endpoint).pathname].sort());
    // School A's own app shows its own icon
    const fromOwnApp = got.find((g) => g.path === new URL(ob.sub.endpoint).pathname)!;
    expect(read(fromOwnApp.body, ob.ecdh, ob.auth).icon).toBe(`/pwa/family/icon/192?school=${w.A.code}`);

    got.length = 0;
    await alert("B", w.A.parent, { audience: "family" });
    await deliverQueued();
    expect(got.map((g) => g.path)).toEqual([new URL(fb.sub.endpoint).pathname]);

    got.length = 0;
    await alert("A", w.A.parent, { audience: "teacher", type: "request.raised" });
    await deliverQueued();
    expect(got.map((g) => g.path)).toEqual([new URL(tb.sub.endpoint).pathname]);
    expect(read(got[0].body, tb.ecdh, tb.auth).url).toMatch(/^\/teacher\/notifications\/open\//);
  });

  it("not to a phone that signed out or whose session ran out, nor for an alert the person muted", async () => {
    await quiet();
    const p = await phone("parent");
    const b = browser();
    await turnOn(p, { kind: "web", ...b.sub });
    await withSystem((tx) => tx.insert(notificationPreferences).values({ userId: w.A.parent, muted: ["notices"] }).onConflictDoUpdate({ target: notificationPreferences.userId, set: { muted: ["notices"] } }));
    try {
      await alert("A", w.A.parent, { audience: "family" });
      await deliverQueued();
      expect(got).toHaveLength(0);
      // urgent notices come through anyway
      await alert("A", w.A.parent, { audience: "family", important: true });
      await deliverQueued();
      expect(got).toHaveLength(1);
    } finally {
      await withSystem((tx) => tx.delete(notificationPreferences).where(eq(notificationPreferences.userId, w.A.parent)));
    }
    // signed out: the browser still holds the subscription, but nothing is sent to it
    got.length = 0;
    await revokeRefreshToken(p.refresh);
    await alert("A", w.A.parent, { audience: "family" });
    await deliverQueued();
    expect(got).toHaveLength(0);
    // a session that ran out, the same
    const q = await phone("parent");
    const qb = browser();
    await turnOn(q, { kind: "web", ...qb.sub });
    await withSystem((tx) => tx.update(refreshTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(refreshTokens.deviceId, q.deviceId)));
    await alert("A", w.A.parent, { audience: "family" });
    await deliverQueued();
    expect(got).toHaveLength(0);
  });

  it("forgets a phone whose push service says it's gone, and records a push service that failed", async () => {
    await quiet();
    const p = await phone("parent");
    const b = browser();
    await turnOn(p, { kind: "web", ...b.sub });
    answers.push(500);
    await alert("A", w.A.parent, { audience: "family", type: "diary.digest" });
    await deliverQueued();
    const failed = (await deliveries(w.A.parent)).filter((d) => d.status === "failed");
    expect(failed.at(-1)?.error).toMatch(/answered 500/);
    expect((await deviceRow(p.deviceId)).pushToken).toBe(b.sub.endpoint);

    answers.push(410);
    await alert("A", w.A.parent, { audience: "family", type: "diary.digest" });
    await deliverQueued();
    expect((await deviceRow(p.deviceId)).pushToken).toBeNull();
    const last = (await deliveries(w.A.parent)).sort((x, y) => +x.createdAt - +y.createdAt).at(-1)!;
    expect(last).toMatchObject({ status: "skipped", error: "The phone no longer takes alerts." });
  });
});

/* ------------------------------------------------------------------ the test alert, and opening */

describe("the test alert and a tap on an alert", () => {
  it("sends a test alert to this phone only, and not more than 5 in 15 minutes", async () => {
    await quiet();
    const p = await phone("teacher");
    const off = await call(pushTestPOST, "/api/teacher/v1/me/push/test", { surface: "teacher" }, { token: p.access, method: "POST" });
    expect(off.status).toBe(409);
    const b = browser();
    await turnOn(p, { kind: "web", ...b.sub });
    const res = await call(pushTestPOST, "/api/teacher/v1/me/push/test", { surface: "teacher" }, { token: p.access, method: "POST" });
    expect(res.json).toEqual({ sent: true });
    expect(read(got[0].body, b.ecdh, b.auth)).toMatchObject({ title: "Alerts are working", url: "/teacher/notifications", icon: "/pwa/teacher/icon/192" });
    for (let i = 0; i < 4; i++) await call(pushTestPOST, "/api/teacher/v1/me/push/test", { surface: "teacher" }, { token: p.access, method: "POST" });
    expect((await call(pushTestPOST, "/api/teacher/v1/me/push/test", { surface: "teacher" }, { token: p.access, method: "POST" })).status).toBe(429);
  });

  it("opens the person's own notification, marks it read, and nothing of anyone else's", async () => {
    await alert("A", w.A.parent, { audience: "family", link: "/family/notices/abc" });
    const [n] = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.link, "/family/notices/abc"))));
    expect(await openNotification(w.A.teacher, "family", n.id)).toBeNull();
    expect(await openNotification(w.A.parent, "teacher", n.id)).toBeNull();
    expect(await openNotification(w.A.parent, "family", "not-an-id")).toBeNull();
    const opened = await openNotification(w.A.parent, "family", n.id);
    expect(opened).toMatchObject({ link: "/family/notices/abc", studentId: w.A.kid, schoolId: w.A.id });
    const [after] = await withSystem((tx) => tx.select().from(notifications).where(eq(notifications.id, n.id)));
    expect(after.readAt).not.toBeNull();
    // a link outside the app is never followed
    await alert("A", w.A.parent, { audience: "family", link: "//evil.example/x" });
    const [odd] = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.link, "//evil.example/x"))));
    expect((await openNotification(w.A.parent, "family", odd.id))?.link).toBeNull();
  });
});
