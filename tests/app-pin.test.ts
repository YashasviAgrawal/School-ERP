/**
 * The app lock (doc, login methods: "Parent — 4-digit app PIN or fingerprint
 * after the first login"; "Teacher — App PIN or fingerprint"). The PIN belongs
 * to one phone, the lock is checked on the server when a session is refreshed,
 * and five wrong PINs sign the phone out.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { devices, refreshTokens } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { issueRefreshToken, registerDevice, signAccessToken } from "@/server/core/identity/tokens";
import { deviceLocked, forgetTouch, LOCK_AFTER_SEC, refreshHolder, touchDevice } from "@/server/core/identity/lock";
import { appLockOn, MAX_PIN_TRIES, pinStatus, setPin, skipPin } from "@/server/core/identity/pin";
import { refreshSession } from "@/server/core/identity/service";
import { COMMON_CLIENTS } from "@/server/core/platform/schools";
import { pinProblem } from "@/lib/pin";
import { POST as refreshPOST } from "@/app/api/auth/v1/token/refresh/route";
import { POST as unlockPOST } from "@/app/api/auth/v1/pin/unlock/route";
import { POST as forgotPOST } from "@/app/api/auth/v1/pin/forgot/route";
import { DELETE as pinDELETE, GET as pinGET, PUT as pinPUT } from "@/app/api/[surface]/v1/me/pin/route";
import { POST as lockPOST } from "@/app/api/[surface]/v1/me/pin/lock/route";
import { call, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup, adminA } = twoSchools({ hex: "f2f2", code: "APPPIN", prefix: "9876542" });

beforeAll(async () => {
  await setup();
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

/** A phone signed in to an app: its device, a refresh token and an access token for that device. */
async function phone(who: "teacher" | "parent") {
  const surface = who === "teacher" ? "teacher" : "family";
  const userId = who === "teacher" ? w.A.teacher : w.A.parent;
  const clientId = COMMON_CLIENTS[surface];
  const deviceId = await registerDevice(userId, clientId, "Test phone");
  const refresh = await issueRefreshToken({ userId, deviceId, clientId, surface, schoolId: who === "teacher" ? w.A.id : null });
  const access = await signAccessToken({ sub: userId, srf: surface, cid: clientId, did: deviceId, ...(who === "teacher" ? { sch: w.A.id } : { stu: [w.A.kid], knd: "parent" as const }) });
  return { surface, userId, deviceId, refresh: refresh.token, access };
}

const device = async (id: string) => (await withSystem((tx) => tx.select().from(devices).where(eq(devices.id, id))))[0];
/** Pretend the phone was put down `min` minutes ago. */
const away = async (id: string, min: number) => {
  forgetTouch(id);
  await withSystem((tx) => tx.update(devices).set({ lastSeenAt: new Date(Date.now() - min * 60_000) }).where(eq(devices.id, id)));
};
const refreshNow = (p: { refresh: string; surface: string }) => call(refreshPOST, "/api/auth/v1/token/refresh", {}, { method: "POST", body: { refreshToken: p.refresh, surface: p.surface } });
const unlock = (p: { refresh: string; surface: string }, pin: string) => call(unlockPOST, "/api/auth/v1/pin/unlock", {}, { method: "POST", body: { refreshToken: p.refresh, surface: p.surface, pin } });
const putPin = (p: { access: string; surface: string }, pin: string) => call(pinPUT, `/api/${p.surface}/v1/me/pin`, { surface: p.surface }, { token: p.access, method: "PUT", body: { pin } });

describe("the PIN itself", () => {
  it("is 4 digits and not one anyone would try first", () => {
    for (const bad of ["123", "12345", "12a4", "", "0000", "7777", "1234", "4321", "0123", "6789", "9876"]) expect(pinProblem(bad), bad).not.toBeNull();
    expect(pinProblem("1111")).toBe("PIN_SAME_DIGITS");
    expect(pinProblem("3456")).toBe("PIN_RUN");
    expect(pinProblem("12")).toBe("PIN_FORMAT");
    for (const good of ["2580", "1357", "8901", "7391", "1122", "0429"]) expect(pinProblem(good), good).toBeNull();
  });

  it("locks only a phone with a PIN, and only after the access token's life away", () => {
    const now = new Date();
    const ago = (sec: number) => new Date(now.getTime() - sec * 1000);
    expect(LOCK_AFTER_SEC).toBe(15 * 60);
    expect(deviceLocked({ pinHash: null, lastSeenAt: ago(3600) }, now)).toBe(false);
    expect(deviceLocked({ pinHash: "x", lastSeenAt: ago(LOCK_AFTER_SEC - 5) }, now)).toBe(false);
    expect(deviceLocked({ pinHash: "x", lastSeenAt: ago(LOCK_AFTER_SEC) }, now)).toBe(true);
  });
});

describe("setting a PIN", () => {
  it("is offered after the first login, and 'Not now' stops the offer on that phone only", async () => {
    const a = await phone("parent");
    expect((await pinStatus(a.userId, a.deviceId)).offer).toBe(true);
    await skipPin(a.userId, a.deviceId);
    expect(await pinStatus(a.userId, a.deviceId)).toMatchObject({ set: false, offer: false });
    const b = await phone("parent");
    expect((await pinStatus(b.userId, b.deviceId)).offer).toBe(true);
  });

  it("is set, read and turned off for this phone through REST", async () => {
    const p = await phone("teacher");
    const weak = await putPin(p, "1234");
    expect(weak.status).toBe(422);
    expect(weak.json.error).toMatchObject({ code: "PIN_RUN" });

    const set = await putPin(p, "2580");
    expect(set.status, set.text).toBe(200);
    expect(set.json).toMatchObject({ set: true, offer: false, lockAfterMinutes: 15 });
    const d = await device(p.deviceId);
    expect(d.pinHash).toBeTruthy();
    expect(d.pinHash).not.toContain("2580");
    expect(await appLockOn(p.userId, p.deviceId)).toBe(true);
    expect((await call(pinGET, "/api/teacher/v1/me/pin", { surface: "teacher" }, { token: p.access })).json).toMatchObject({ set: true });

    const off = await call(pinDELETE, "/api/teacher/v1/me/pin", { surface: "teacher" }, { token: p.access, method: "DELETE" });
    expect(off.json).toMatchObject({ set: false, offer: false });
    expect(await appLockOn(p.userId, p.deviceId)).toBe(false);

    const logs = await withSystem((tx) => tx.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.actorId, p.userId)));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["auth.pin_set", "auth.pin_removed"]));
  });

  it("works the same in the parent app: set, lock now, turn off", async () => {
    const p = await phone("parent");
    expect((await putPin(p, "2580")).json).toMatchObject({ set: true, lockAfterMinutes: 15 });
    expect((await call(lockPOST, "/api/family/v1/me/pin/lock", { surface: "family" }, { token: p.access, method: "POST" })).json).toEqual({ locked: true });
    expect((await refreshNow(p)).status).toBe(423);
    expect((await call(pinDELETE, "/api/family/v1/me/pin", { surface: "family" }, { token: p.access, method: "DELETE" })).json).toMatchObject({ set: false });
    expect(await appLockOn(p.userId, p.deviceId)).toBe(false);
  });

  it("refuses the admin panel, a missing token, and a token for someone else's phone", async () => {
    expect((await call(pinGET, "/api/admin/v1/me/pin", { surface: "admin" }, { token: await adminA() })).status).toBe(404);
    expect((await call(pinPUT, "/api/teacher/v1/me/pin", { surface: "teacher" }, { method: "PUT", body: { pin: "2580" } })).status).toBe(401);
    const parentPhone = await phone("parent");
    // a teacher's token naming the parent's phone
    const forged = await signAccessToken({ sub: w.A.teacher, srf: "teacher", cid: COMMON_CLIENTS.teacher, did: parentPhone.deviceId, sch: w.A.id });
    expect((await putPin({ access: forged, surface: "teacher" }, "2580")).status).toBe(401);
    expect((await device(parentPhone.deviceId)).pinHash).toBeNull();
  });
});

describe("the lock", () => {
  it("lets a phone in use carry on, and asks for the PIN after 15 minutes away", async () => {
    const p = await phone("parent");
    await setPin(p.userId, p.deviceId, "2580", { surface: "family" });

    // in use: each screen notes it, so the refresh just goes through
    await away(p.deviceId, 14);
    await touchDevice(p.deviceId);
    const fresh = await refreshNow(p);
    expect(fresh.status, fresh.text).toBe(200);
    p.refresh = fresh.json.refreshToken as string;

    await away(p.deviceId, 16);
    const locked = await refreshNow(p);
    expect(locked.status).toBe(423);
    expect(locked.json.error).toMatchObject({ code: "PIN_REQUIRED" });
    // the refresh token was not used up: the PIN pad can still continue the session
    expect(await refreshHolder(p.refresh, "family")).not.toBeNull();
    await expect(refreshSession(p.refresh, "family")).rejects.toMatchObject({ code: "PIN_REQUIRED" });

    const wrong = await unlock(p, "1357");
    expect(wrong.status).toBe(401);
    expect(wrong.json.error).toMatchObject({ code: "PIN_WRONG", details: { triesLeft: MAX_PIN_TRIES - 1 } });

    const ok = await unlock(p, "2580");
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json).toHaveProperty("accessToken");
    expect(ok.json.refreshToken).not.toBe(p.refresh);
    const d = await device(p.deviceId);
    expect(d.pinFailures).toBe(0);
    expect(deviceLocked(d)).toBe(false);
    // the old refresh token is spent
    expect((await refreshNow(p)).status).toBe(401);
  });

  it("a phone without a PIN is never locked, however long it was away", async () => {
    const p = await phone("teacher");
    await away(p.deviceId, 600);
    expect((await refreshNow(p)).status).toBe(200);
  });

  it("'Lock now' locks at once", async () => {
    const p = await phone("teacher");
    expect((await call(lockPOST, "/api/teacher/v1/me/pin/lock", { surface: "teacher" }, { token: p.access, method: "POST" })).status).toBe(409);
    await setPin(p.userId, p.deviceId, "7391", { surface: "teacher" });
    const lock = await call(lockPOST, "/api/teacher/v1/me/pin/lock", { surface: "teacher" }, { token: p.access, method: "POST" });
    expect(lock.json).toEqual({ locked: true });
    // a request with the access token still in hand doesn't undo it
    await touchDevice(p.deviceId);
    expect(deviceLocked(await device(p.deviceId))).toBe(true);
    expect((await refreshNow(p)).status).toBe(423);
    expect((await unlock(p, "7391")).status).toBe(200);
  });

  it("five wrong PINs sign the phone out and clear its PIN; an OTP sign-in starts again", async () => {
    const p = await phone("parent");
    await setPin(p.userId, p.deviceId, "2580", { surface: "family" });
    const other = await issueRefreshToken({ userId: p.userId, deviceId: p.deviceId, clientId: COMMON_CLIENTS.family, surface: "family" });
    await away(p.deviceId, 30);
    for (let i = 1; i < MAX_PIN_TRIES; i++) {
      const r = await unlock(p, "0429");
      expect(r.json.error).toMatchObject({ code: "PIN_WRONG", details: { triesLeft: MAX_PIN_TRIES - i } });
    }
    const last = await unlock(p, "0429");
    expect(last.status).toBe(401);
    expect(last.json.error).toMatchObject({ code: "PIN_LOCKED_OUT" });
    // even the right PIN does nothing now
    expect((await unlock(p, "2580")).status).toBe(401);
    const live = await withSystem((tx) => tx.select().from(refreshTokens).where(and(eq(refreshTokens.deviceId, p.deviceId), isNull(refreshTokens.revokedAt))));
    expect(live).toHaveLength(0);
    expect((await refreshNow({ refresh: other.token, surface: "family" })).status).toBe(401);
    const d = await device(p.deviceId);
    expect(d.pinHash).toBeNull();
    expect((await pinStatus(p.userId, p.deviceId)).offer).toBe(true);
    // signing in again (an OTP) reuses the phone, with no count left over
    expect(await registerDevice(p.userId, COMMON_CLIENTS.family, null, p.deviceId)).toBe(p.deviceId);
  });

  it("'Forgot PIN?' signs the phone out and clears the PIN", async () => {
    const p = await phone("teacher");
    await setPin(p.userId, p.deviceId, "2580", { surface: "teacher" });
    await away(p.deviceId, 20);
    const r = await call(forgotPOST, "/api/auth/v1/pin/forgot", {}, { method: "POST", body: { refreshToken: p.refresh, surface: "teacher" } });
    expect(r.status).toBe(200);
    expect((await refreshNow(p)).status).toBe(401);
    expect((await device(p.deviceId)).pinHash).toBeNull();
  });

  it("a PIN opens its own phone only", async () => {
    const a = await phone("parent");
    const b = await phone("parent");
    await setPin(a.userId, a.deviceId, "2580", { surface: "family" });
    // the same hash copied onto another phone does not open it
    const hash = (await device(a.deviceId)).pinHash;
    await withSystem((tx) => tx.update(devices).set({ pinHash: hash }).where(eq(devices.id, b.deviceId)));
    await away(b.deviceId, 20);
    expect((await unlock(b, "2580")).json.error).toMatchObject({ code: "PIN_WRONG" });
    // and a teacher's refresh token can't be unlocked as the parent app
    const t = await phone("teacher");
    expect((await unlock({ refresh: t.refresh, surface: "family" }, "2580")).status).toBe(401);
  });
});
