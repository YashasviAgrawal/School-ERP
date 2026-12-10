/**
 * Fingerprint unlock (doc, login methods: "4-digit app PIN or fingerprint after the first
 * login"). A software authenticator signs real WebAuthn answers; the server must accept its own
 * phone's finger only, once per challenge, and keep the PIN as the way in.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { devices } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { issueRefreshToken, registerDevice, signAccessToken } from "@/server/core/identity/tokens";
import { forgetTouch } from "@/server/core/identity/lock";
import { appLock, MAX_PIN_TRIES, removePin, setPin } from "@/server/core/identity/pin";
import { CHALLENGE_TTL_SEC, relyingParty } from "@/server/core/identity/fingerprint";
import { COMMON_CLIENTS } from "@/server/core/platform/schools";
import { POST as refreshPOST } from "@/app/api/auth/v1/token/refresh/route";
import { POST as unlockPOST } from "@/app/api/auth/v1/pin/unlock/route";
import { POST as unlockOptionsPOST } from "@/app/api/auth/v1/fingerprint/options/route";
import { POST as fingerprintUnlockPOST } from "@/app/api/auth/v1/fingerprint/unlock/route";
import { POST as setupOptionsPOST } from "@/app/api/[surface]/v1/me/fingerprint/options/route";
import { DELETE as fingerprintDELETE, PUT as fingerprintPUT } from "@/app/api/[surface]/v1/me/fingerprint/route";
import { GET as pinGET } from "@/app/api/[surface]/v1/me/pin/route";
import { softAuthenticator } from "./helpers/soft-authenticator";
import { call, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup } = twoSchools({ hex: "b4b4", code: "FINGER", prefix: "9876543" });

beforeAll(async () => {
  await setup();
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

type Phone = Awaited<ReturnType<typeof phone>>;

/** A phone signed in to an app, with a PIN set. */
async function phone(who: "teacher" | "parent", opts: { pin?: boolean } = {}) {
  const surface = who === "teacher" ? "teacher" : "family";
  const userId = who === "teacher" ? w.A.teacher : w.A.parent;
  const clientId = COMMON_CLIENTS[surface];
  const deviceId = await registerDevice(userId, clientId, "Test phone");
  const refresh = await issueRefreshToken({ userId, deviceId, clientId, surface, schoolId: who === "teacher" ? w.A.id : null });
  const access = await signAccessToken({ sub: userId, srf: surface, cid: clientId, did: deviceId, ...(who === "teacher" ? { sch: w.A.id } : { stu: [w.A.kid], knd: "parent" as const }) });
  if (opts.pin !== false) await setPin(userId, deviceId, "2580", { surface });
  return { surface, userId, deviceId, refresh: refresh.token, access };
}

const device = async (id: string) => (await withSystem((tx) => tx.select().from(devices).where(eq(devices.id, id))))[0];
const away = async (id: string, min: number) => {
  forgetTouch(id);
  await withSystem((tx) => tx.update(devices).set({ lastSeenAt: new Date(Date.now() - min * 60_000) }).where(eq(devices.id, id)));
};

const setupOptions = (p: Phone) => call(setupOptionsPOST, `/api/${p.surface}/v1/me/fingerprint/options`, { surface: p.surface }, { token: p.access, method: "POST" });
const putFingerprint = (p: Phone, credential: unknown) => call(fingerprintPUT, `/api/${p.surface}/v1/me/fingerprint`, { surface: p.surface }, { token: p.access, method: "PUT", body: credential });
const unlockOptions = (p: Phone) => call(unlockOptionsPOST, "/api/auth/v1/fingerprint/options", {}, { method: "POST", body: { refreshToken: p.refresh, surface: p.surface } });
const unlockWith = (p: Phone, credential: unknown) => call(fingerprintUnlockPOST, "/api/auth/v1/fingerprint/unlock", {}, { method: "POST", body: { refreshToken: p.refresh, surface: p.surface, credential } });
const refreshNow = (p: Phone) => call(refreshPOST, "/api/auth/v1/token/refresh", {}, { method: "POST", body: { refreshToken: p.refresh, surface: p.surface } });

/** Turn fingerprint unlock on for this phone with this sensor. */
async function enrol(p: Phone, sensor = softAuthenticator()) {
  const opts = await setupOptions(p);
  expect(opts.status).toBe(200);
  const res = await putFingerprint(p, sensor.create(opts.json as { challenge: string }));
  expect(res.status, res.text).toBe(200);
  return sensor;
}

/** Unlock with the sensor; on success the phone carries on with the rotated refresh token. */
async function fingerUnlock(p: Phone, sensor: ReturnType<typeof softAuthenticator>, o: { from?: string; verified?: boolean } = {}) {
  const opts = await unlockOptions(p);
  expect(opts.status, opts.text).toBe(200);
  const res = await unlockWith(p, sensor.get(opts.json as { challenge: string }, o));
  if (res.status === 200) p.refresh = String(res.json.refreshToken);
  return res;
}

describe("the site a fingerprint belongs to", () => {
  it("is APP_URL's host, and a page on it or a sub-domain answers as itself; any other page can't move it", () => {
    expect(relyingParty(null)).toEqual({ id: "localhost", origins: ["http://localhost:3000"] });
    expect(relyingParty("http://localhost:3000")).toEqual({ id: "localhost", origins: ["http://localhost:3000"] });
    expect(relyingParty("http://school.localhost:3000").id).toBe("school.localhost");
    expect(relyingParty("https://evil.example")).toEqual({ id: "localhost", origins: ["http://localhost:3000"] });
    expect(relyingParty("not a url").id).toBe("localhost");
  });
});

describe("turning it on", () => {
  it("needs a PIN first, as the way in when a finger doesn't read", async () => {
    const p = await phone("parent", { pin: false });
    const res = await setupOptions(p);
    expect(res.status).toBe(409);
    expect((res.json.error as { code: string }).code).toBe("PIN_NOT_SET");
  });

  it("asks this phone's own sensor, with the finger checked, and keeps only the public key", async () => {
    const p = await phone("parent");
    const opts = await setupOptions(p);
    expect(opts.status).toBe(200);
    expect(opts.json.rp).toEqual({ name: "VPS", id: "localhost" });
    expect(opts.json.authenticatorSelection).toMatchObject({ authenticatorAttachment: "platform", userVerification: "required" });
    expect(opts.json.attestation).toBe("none");

    const sensor = softAuthenticator();
    const res = await putFingerprint(p, sensor.create(opts.json as { challenge: string }));
    expect(res.status, res.text).toBe(200);
    expect(res.json).toMatchObject({ set: true, fingerprint: true });
    const d = await device(p.deviceId);
    expect(d.fingerprintId).toBe(sensor.id);
    expect(d.fingerprintKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(d.webauthnChallenge).toBeNull();
    expect(await appLock(p.userId, p.deviceId)).toEqual({ on: true, fingerprint: true });
    expect((await call(pinGET, "/api/family/v1/me/pin", { surface: "family" }, { token: p.access })).json.fingerprint).toBe(true);
    const audit = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.actorId, p.userId), eq(auditLogs.action, "auth.fingerprint_on"))));
    expect(audit.length).toBeGreaterThan(0);
  });

  it("refuses an answer made for another site, an answer sent twice, and one sent too late", async () => {
    const p = await phone("teacher");
    const other = softAuthenticator({ origin: "https://evil.example", rpId: "evil.example" });
    let opts = await setupOptions(p);
    let res = await putFingerprint(p, other.create(opts.json as { challenge: string }));
    expect(res.status).toBe(400);
    expect((res.json.error as { code: string }).code).toBe("FINGERPRINT_FAILED");

    const sensor = softAuthenticator();
    opts = await setupOptions(p);
    const answer = sensor.create(opts.json as { challenge: string });
    expect((await putFingerprint(p, answer)).status).toBe(200);
    res = await putFingerprint(p, answer);
    expect((res.json.error as { code: string }).code).toBe("FINGERPRINT_EXPIRED");

    opts = await setupOptions(p);
    await withSystem((tx) => tx.update(devices).set({ webauthnChallengeAt: new Date(Date.now() - (CHALLENGE_TTL_SEC + 5) * 1000) }).where(eq(devices.id, p.deviceId)));
    res = await putFingerprint(p, softAuthenticator().create(opts.json as { challenge: string }));
    expect((res.json.error as { code: string }).code).toBe("FINGERPRINT_EXPIRED");
    expect((await device(p.deviceId)).fingerprintId).toBe(sensor.id);
  });

  it("is refused without a token, from the admin panel, and with a malformed answer", async () => {
    const p = await phone("teacher");
    expect((await call(setupOptionsPOST, "/api/teacher/v1/me/fingerprint/options", { surface: "teacher" }, { method: "POST" })).status).toBe(401);
    expect((await call(setupOptionsPOST, "/api/admin/v1/me/fingerprint/options", { surface: "admin" }, { token: p.access, method: "POST" })).status).toBe(404);
    expect((await putFingerprint(p, { id: "x", type: "password" })).status).toBe(422);
  });
});

describe("at the lock screen", () => {
  it("opens a locked phone with its own finger, and the app carries on", async () => {
    const p = await phone("parent");
    const sensor = await enrol(p);
    await away(p.deviceId, 16);
    expect((await refreshNow(p)).status).toBe(423);
    const res = await fingerUnlock(p, sensor);
    expect(res.status, res.text).toBe(200);
    expect(res.json.accessToken).toBeTruthy();
    expect((await refreshNow(p)).status).toBe(200);
    const d = await device(p.deviceId);
    expect(d.fingerprintCounter).toBeGreaterThan(0);
    expect(d.pinFailures).toBe(0);
  });

  it("names only this phone's credential, and says so when the phone has only a PIN", async () => {
    const p = await phone("teacher");
    const sensor = await enrol(p);
    await away(p.deviceId, 16);
    const opts = await unlockOptions(p);
    expect(opts.json.allowCredentials).toEqual([{ id: sensor.id, type: "public-key", transports: ["internal"] }]);
    expect(opts.json.userVerification).toBe("required");

    const pinOnly = await phone("teacher");
    const res = await unlockOptions(pinOnly);
    expect(res.status).toBe(409);
    expect((res.json.error as { code: string }).code).toBe("FINGERPRINT_NOT_SET");
  });

  it("refuses another phone's finger, a skipped finger and another site's answer, counting each as a wrong try", async () => {
    const p = await phone("parent");
    await enrol(p);
    await away(p.deviceId, 16);
    const stranger = softAuthenticator();
    let res = await fingerUnlock(p, stranger);
    expect(res.status).toBe(401);
    expect(res.json.error).toMatchObject({ code: "FINGERPRINT_FAILED", details: { triesLeft: MAX_PIN_TRIES - 1 } });

    const own = softAuthenticator();
    const q = await phone("parent");
    await enrol(q, own);
    await away(q.deviceId, 16);
    res = await fingerUnlock(q, own, { verified: false });
    expect(res.json.error).toMatchObject({ code: "FINGERPRINT_FAILED", details: { triesLeft: MAX_PIN_TRIES - 1 } });
    res = await fingerUnlock(q, own, { from: "https://evil.example" });
    expect(res.json.error).toMatchObject({ code: "FINGERPRINT_FAILED", details: { triesLeft: MAX_PIN_TRIES - 2 } });
    // the right PIN still opens it, and resets the count
    const pin = await call(unlockPOST, "/api/auth/v1/pin/unlock", {}, { method: "POST", body: { refreshToken: q.refresh, surface: "family", pin: "2580" } });
    expect(pin.status).toBe(200);
    expect((await device(q.deviceId)).pinFailures).toBe(0);
  });

  it("an answer can't be replayed", async () => {
    const p = await phone("teacher");
    const sensor = await enrol(p);
    await away(p.deviceId, 16);
    const opts = await unlockOptions(p);
    const answer = sensor.get(opts.json as { challenge: string });
    const first = await unlockWith(p, answer);
    expect(first.status).toBe(200);
    p.refresh = String(first.json.refreshToken);
    await away(p.deviceId, 16);
    const again = await unlockWith(p, answer);
    expect((again.json.error as { code: string }).code).toBe("FINGERPRINT_EXPIRED");
  });

  it("wrong tries shared with the PIN: the fifth signs the phone out and clears both", async () => {
    const p = await phone("parent");
    await enrol(p);
    await away(p.deviceId, 16);
    for (let i = 0; i < MAX_PIN_TRIES - 1; i++) {
      const res = await call(unlockPOST, "/api/auth/v1/pin/unlock", {}, { method: "POST", body: { refreshToken: p.refresh, surface: "family", pin: "1357" } });
      expect((res.json.error as { code: string }).code).toBe("PIN_WRONG");
    }
    const res = await fingerUnlock(p, softAuthenticator());
    expect((res.json.error as { code: string }).code).toBe("PIN_LOCKED_OUT");
    const d = await device(p.deviceId);
    expect(d.pinHash).toBeNull();
    expect(d.fingerprintId).toBeNull();
    expect((await refreshNow(p)).status).toBe(401);
  });
});

describe("turning it off", () => {
  it("the fingerprint alone, or with the PIN", async () => {
    const p = await phone("teacher");
    await enrol(p);
    const off = await call(fingerprintDELETE, "/api/teacher/v1/me/fingerprint", { surface: "teacher" }, { token: p.access, method: "DELETE" });
    expect(off.json).toMatchObject({ set: true, fingerprint: false });
    expect((await device(p.deviceId)).fingerprintKey).toBeNull();

    await enrol(p);
    await removePin(p.userId, p.deviceId, { surface: "teacher" });
    const d = await device(p.deviceId);
    expect(d.pinHash).toBeNull();
    expect(d.fingerprintId).toBeNull();
    expect(await appLock(p.userId, p.deviceId)).toEqual({ on: false, fingerprint: false });

    // the parent app the same way
    const q = await phone("parent");
    await enrol(q);
    expect((await call(fingerprintDELETE, "/api/family/v1/me/fingerprint", { surface: "family" }, { token: q.access, method: "DELETE" })).json).toMatchObject({ set: true, fingerprint: false });
  });

  it("a School A login reaches only its own phone", async () => {
    const mine = await phone("parent");
    const theirs = await phone("teacher");
    await enrol(theirs);
    // a token naming someone else's device is refused outright
    const forged = await signAccessToken({ sub: mine.userId, srf: "family", cid: COMMON_CLIENTS.family, did: theirs.deviceId, stu: [w.A.kid], knd: "parent" });
    const res = await call(fingerprintDELETE, "/api/family/v1/me/fingerprint", { surface: "family" }, { token: forged, method: "DELETE" });
    expect(res.status).toBe(401);
    expect((await device(theirs.deviceId)).fingerprintId).not.toBeNull();
  });
});
