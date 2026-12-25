import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { signJwt } from "../src/auth/jwt";
import { totp } from "../src/auth/totp";
import { env } from "../src/config/env";
import type { Redis } from "ioredis";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let sms: ConsoleSmsSender;
let api: ReturnType<typeof client>;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  sms = app.get(SMS_SENDER);
  api = client(app);
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const codeFor = (phone: string) => /(\d{6})/.exec(sms.lastTo(phone)?.text ?? "")?.[1];

describe("staff sign in with email or phone and a password", () => {
  it("signs the school admin in on the admin panel, with the refresh token in an httpOnly cookie", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: w.people.adminA.email, password: PASSWORD, surface: "admin", client: "web" });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("signed_in");
    expect(res.body.tokens.refreshToken).toBeUndefined();
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/erp_rt=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/v2\/auth/);
    expect(res.body.me.school.id).toBe(w.A.id);
    expect(res.body.me.role.key).toBe("school_admin");
    expect(res.body.me.permissions["roles.manage"]).toBe("all");
  });

  it("takes a mobile number typed the Indian way", async () => {
    const local = w.people.adminA.phone!.slice(3);
    const typed = `0${local.slice(0, 5)} ${local.slice(5)}`;
    const res = await api.post("/api/v2/auth/password").send({ identifier: typed, password: PASSWORD, surface: "admin" });
    expect(res.status).toBe(200);
  });

  it("refuses a wrong password, then locks the account's password sign-in after five", async () => {
    const id = w.people.adminB.email!;
    for (let i = 0; i < 5; i++) {
      const res = await api.post("/api/v2/auth/password").send({ identifier: id, password: "wrong-1234" });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("WRONG_PASSWORD");
    }
    const locked = await api.post("/api/v2/auth/password").send({ identifier: id, password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("SIGN_IN_LOCKED");
  });

  it("answers an unknown account exactly like a wrong password", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: `nobody-${w.tag}@test.local`, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("WRONG_PASSWORD");
  });

  it("keeps parents and students out of the admin panel (no code is sent, though the limit still counts)", async () => {
    const phone = w.people.parent.phone!;
    const res = await api.post("/api/v2/auth/otp/request").send({ phone, surface: "admin" });
    expect(res.status).toBe(200);
    expect(sms.lastTo(phone)).toBeUndefined();
    await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  });

  it("checks the body with the shared schema", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: "12", password: "" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("parents sign in with a code by SMS and pick the school", () => {
  it("sends nothing for an unknown number but answers the same", async () => {
    const unknown = `+9196${String(Date.now()).slice(-8)}`;
    const res = await api.post("/api/v2/auth/otp/request").send({ phone: unknown });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: true, resendIn: 30, expiresIn: 300 });
    expect(sms.lastTo(unknown)).toBeUndefined();
  });

  let selection: { selectionToken: string; choices: { membershipId: string; school: { id: string }; role: { key: string } }[] };

  it("sends a code with the DLT template, refuses a wrong code, and offers both schools for the right one", async () => {
    const phone = w.people.parent.phone!;
    const sent = await api.post("/api/v2/auth/otp/request").send({ phone });
    expect(sent.status).toBe(200);
    const msg = sms.lastTo(phone)!;
    expect(msg.dltTemplateId).toBe(env().SMS_DLT_OTP_TEMPLATE_ID);
    const code = codeFor(phone)!;

    const again = await api.post("/api/v2/auth/otp/request").send({ phone });
    expect(again.status).toBe(429);
    expect(again.body.error.details.resendIn).toBeGreaterThan(0);

    const wrong = await api.post("/api/v2/auth/otp/verify").send({ phone, code: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("WRONG_CODE");

    const ok = await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app" });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("choose");
    selection = ok.body;
    expect(selection.choices.map((c) => c.school.id).sort()).toEqual([w.A.id, w.B.id].sort());
    expect(selection.choices.every((c) => c.role.key === "parent")).toBe(true);

    const reused = await api.post("/api/v2/auth/otp/verify").send({ phone, code });
    expect(reused.status).toBe(401);
  });

  it("signs in to the school picked, and only one that was offered", async () => {
    const forged = await api.post("/api/v2/auth/select").send({ selectionToken: selection.selectionToken, membershipId: w.m.adminA.id, client: "app" });
    expect(forged.status).toBe(404);

    const pick = selection.choices.find((c) => c.school.id === w.B.id)!;
    const res = await api.post("/api/v2/auth/select").send({ selectionToken: selection.selectionToken, membershipId: pick.membershipId, client: "app" });
    expect(res.status).toBe(200);
    expect(res.body.me.school.id).toBe(w.B.id);
    expect(res.body.me.role.audience).toBe("parent");
    expect(res.body.me.otherMemberships).toBe(1);
    expect(res.body.tokens.refreshToken).toMatch(new RegExp(`^${w.B.id}\\.`));
  });

  it("a school hint (a branded app, a school's own admin address) limits the choice to that school", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: w.people.adminA.email, password: PASSWORD, school: w.A.code.toLowerCase() });
    expect(res.body.status).toBe("signed_in");
    const none = await api.post("/api/v2/auth/password").send({ identifier: w.people.adminA.email, password: PASSWORD, school: w.B.code.toLowerCase() });
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe("NO_ACCESS");
  });
});

describe("students sign in with the school code and admission number", () => {
  it("signs the student in on the app", async () => {
    const res = await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.me.role.audience).toBe("student");
    expect(res.body.tokens.refreshToken).toBeTruthy();
  });

  it("gives one answer for a wrong school, number or password", async () => {
    for (const body of [
      { school: "NOSUCHSCHOOL", admissionNo: w.admissionNo, password: PASSWORD },
      { school: w.B.code, admissionNo: w.admissionNo, password: PASSWORD },
      { school: w.A.code, admissionNo: "nope", password: PASSWORD },
      { school: w.A.code, admissionNo: w.admissionNo, password: "wrong" },
    ]) {
      const res = await api.post("/api/v2/auth/student").send(body);
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe("That school code, admission number and password don't match.");
    }
  });
});

describe("tokens: 15-minute access, rotating refresh", () => {
  it("rotates the refresh token, treats a quick repeat as a tab race, and ends the family when an old one comes back", async () => {
    const first = await signIn(app, w.people.teacherA.phone!);
    const r1 = await api.post("/api/v2/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.tokens.refreshToken).not.toBe(first.refreshToken);
    expect(r1.body.me.role.key).toBe("teacher");

    const race = await api.post("/api/v2/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(race.status).toBe(409);
    expect(race.body.error.code).toBe("REFRESH_RACE");

    // the old token turns up a minute later: someone copied it
    const id = first.refreshToken.split(".")[1]!;
    await w.db.school(w.A.id, (tx) => tx.refreshToken.update({ where: { id }, data: { rotatedAt: new Date(Date.now() - 60_000) } }));
    const stolen = await api.post("/api/v2/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(stolen.status).toBe(401);
    const victim = await api.post("/api/v2/auth/refresh").send({ refreshToken: r1.body.tokens.refreshToken });
    expect(victim.status).toBe(401);
  });

  it("takes the web's cookie only with the X-ERP-Client header", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: w.people.adminA.email, password: PASSWORD, surface: "admin", client: "web" });
    const cookie = String(res.headers["set-cookie"]).split(";")[0]!;
    const bare = await api.post("/api/v2/auth/refresh").set("cookie", cookie).send({});
    expect(bare.status).toBe(400);
    const ok = await api.post("/api/v2/auth/refresh").set("cookie", cookie).set("x-erp-client", "web").send({});
    expect(ok.status).toBe(200);
    expect(ok.body.tokens.refreshToken).toBeUndefined();
    expect(String(ok.headers["set-cookie"])).toMatch(/erp_rt=/);
  });

  it("refuses a forged, foreign or console token on school routes", async () => {
    const t = await signIn(app, w.people.adminA.email!);
    expect((await api.get("/api/v2/auth/me").set(bearer(t.accessToken))).status).toBe(200);
    expect((await api.get("/api/v2/auth/me").set(bearer(t.accessToken.slice(0, -2) + "xx"))).status).toBe(401);
    const forged = signJwt({ typ: "access", aud: "school", sub: w.people.adminA.id, sid: w.A.id, mid: w.m.adminA.id }, "not-the-secret-0123456789abcdef0123", 60);
    expect((await api.get("/api/v2/auth/me").set(bearer(forged.token))).status).toBe(401);
    // a real signature, but claiming School B with School A's membership
    const crossed = signJwt({ typ: "access", aud: "school", sub: w.people.adminA.id, sid: w.B.id, mid: w.m.adminA.id }, env().JWT_SECRET, 60);
    expect((await api.get("/api/v2/auth/me").set(bearer(crossed.token))).status).toBe(401);
    const platform = signJwt({ typ: "access", aud: "platform", sub: w.platform.id }, env().JWT_SECRET, 60);
    expect((await api.get("/api/v2/auth/me").set(bearer(platform.token))).status).toBe(401);
    expect((await api.get("/api/v2/auth/me")).status).toBe(401);
  });

  it("stops a suspended membership at its next request, and a paused school too", async () => {
    const t = await signIn(app, w.people.accountantB.email!);
    await w.db.school(w.B.id, (tx) => tx.membership.update({ where: { id: w.m.accountantB.id }, data: { status: "suspended" } }));
    expect((await api.get("/api/v2/auth/me").set(bearer(t.accessToken))).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: t.refreshToken })).status).toBe(401);
    await w.db.school(w.B.id, (tx) => tx.membership.update({ where: { id: w.m.accountantB.id }, data: { status: "active" } }));

    const tok = await signIn(app, w.people.accountantB.email!);
    await w.db.platform((tx) => tx.school.update({ where: { id: w.B.id }, data: { status: "suspended" } }));
    const paused = await api.get("/api/v2/auth/me").set(bearer(tok.accessToken));
    expect(paused.status).toBe(403);
    expect(paused.body.error.code).toBe("SCHOOL_PAUSED");
    await w.db.platform((tx) => tx.school.update({ where: { id: w.B.id }, data: { status: "active" } }));
  });

  it("signs out one device, lists devices, and signs out a lost phone", async () => {
    const phone1 = await signIn(app, w.people.teacherA.phone!);
    const phone2 = await signIn(app, w.people.teacherA.phone!);
    const list = await api.get("/api/v2/auth/devices").set(bearer(phone1.accessToken));
    expect(list.status).toBe(200);
    const mine = list.body.find((d: { current: boolean }) => d.current);
    expect(mine).toBeTruthy();
    const other = list.body.find((d: { id: string }) => d.id === phone2.refreshToken.split(".")[1]);
    expect(other).toBeTruthy();

    // another school's (or person's) device id is simply not found
    const foreign = await signIn(app, w.people.accountantB.email!);
    const foreignId = foreign.refreshToken.split(".")[1]!;
    expect((await api.delete(`/api/v2/auth/devices/${foreignId}`).set(bearer(phone1.accessToken))).status).toBe(404);

    expect((await api.delete(`/api/v2/auth/devices/${other.id}`).set(bearer(phone1.accessToken))).status).toBe(204);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: phone2.refreshToken })).status).toBe(401);

    expect((await api.post("/api/v2/auth/sign-out").send({ refreshToken: phone1.refreshToken })).status).toBe(204);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: phone1.refreshToken })).status).toBe(401);
  });

  it("changes the password, which signs out the other devices", async () => {
    const here = await signIn(app, w.people.teacherA.phone!);
    const there = await signIn(app, w.people.teacherA.phone!);
    const wrong = await api.put("/api/v2/auth/password").set(bearer(here.accessToken)).send({ current: "nope", next: "NewPass123" });
    expect(wrong.status).toBe(422);
    const weak = await api.put("/api/v2/auth/password").set(bearer(here.accessToken)).send({ current: PASSWORD, next: "short" });
    expect(weak.status).toBe(422);
    const ok = await api.put("/api/v2/auth/password").set(bearer(here.accessToken)).send({ current: PASSWORD, next: "NewPass123" });
    expect(ok.status).toBe(204);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: there.refreshToken })).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: here.refreshToken })).status).toBe(200);
    // put it back for the other tests
    const back = await api.post("/api/v2/auth/password").send({ identifier: w.people.teacherA.phone, password: "NewPass123", client: "app" });
    await api.put("/api/v2/auth/password").set(bearer(back.body.tokens.accessToken)).send({ current: "NewPass123", next: PASSWORD });
  });

  it("writes staff sign-ins to the school's audit log, never the password", async () => {
    const rows = await w.db.school(w.A.id, (tx) => tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "auth.sign_in" } }));
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(PASSWORD);
    const changed = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "auth.password_changed" } }));
    expect(changed?.actorId).toBe(w.people.teacherA.id);
  });
});

describe("the console: email, password and an authenticator code", () => {
  it("signs in with the current code, refuses it a second time, and refuses a wrong one", async () => {
    const code = totp(w.platform.totp);
    const res = await api.post("/api/v2/platform/auth/sign-in").send({ email: w.platform.email, password: PASSWORD, code });
    expect(res.status).toBe(200);
    expect(res.body.me.role).toBe("super_admin");
    expect(String(res.headers["set-cookie"])).toMatch(/erp_prt=.*Path=\/api\/v2\/platform\/auth/);

    const replay = await api.post("/api/v2/platform/auth/sign-in").send({ email: w.platform.email, password: PASSWORD, code });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("WRONG_CODE");

    const me = await api.get("/api/v2/platform/auth/me").set(bearer(res.body.tokens.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(w.platform.email);

    // a school token can't open console routes, and the console token can't open school routes
    const school = await signIn(app, w.people.adminA.email!);
    expect((await api.get("/api/v2/platform/auth/me").set(bearer(school.accessToken))).status).toBe(401);
    expect((await api.get("/api/v2/auth/me").set(bearer(res.body.tokens.accessToken))).status).toBe(401);

    const cookie = String(res.headers["set-cookie"]).split(";")[0]!;
    const refreshed = await api.post("/api/v2/platform/auth/refresh").set("cookie", cookie).set("x-erp-client", "web");
    expect(refreshed.status).toBe(200);
    expect((await api.post("/api/v2/platform/auth/sign-out").set("cookie", String(refreshed.headers["set-cookie"]).split(";")[0]!)).status).toBe(204);
  });

  it("refuses a wrong password before looking at the code", async () => {
    const res = await api.post("/api/v2/platform/auth/sign-in").send({ email: w.platform.email, password: "wrong", code: totp(w.platform.totp) });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("WRONG_PASSWORD");
  });
});

describe("switching school without signing in again", () => {
  it("lists the person's schools, moves this device to the one picked and ends the old sign-in", async () => {
    // the parent of two sets a password, so the test can sign in without a code
    await w.db.platform(async (tx) => tx.user.update({ where: { id: w.people.parent.id }, data: { passwordHash: await hashPassword(PASSWORD) } }));
    const first = await signIn(app, w.people.parent.phone!, { school: w.A.code.toLowerCase() });

    const list = await api.get("/api/v2/auth/memberships").set(bearer(first.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.map((o: { school: { id: string } }) => o.school.id).sort()).toEqual([w.A.id, w.B.id].sort());
    expect(list.body.find((o: { current: boolean }) => o.current).school.id).toBe(w.A.id);
    const toB = list.body.find((o: { school: { id: string } }) => o.school.id === w.B.id);

    // the admin panel lists only staff roles: the parent has none
    const admin = await api.get("/api/v2/auth/memberships?surface=admin").set(bearer(first.accessToken));
    expect(admin.body).toEqual([]);
    expect((await api.post("/api/v2/auth/switch").set(bearer(first.accessToken)).send({ membershipId: toB.membershipId, surface: "admin", client: "app" })).status).toBe(404);

    // someone else's membership, even in a school the person belongs to, is not found
    expect((await api.post("/api/v2/auth/switch").set(bearer(first.accessToken)).send({ membershipId: w.m.adminB.id, client: "app" })).status).toBe(404);

    const res = await api.post("/api/v2/auth/switch").set(bearer(first.accessToken)).send({ membershipId: toB.membershipId, client: "app" });
    expect(res.status).toBe(200);
    expect(res.body.me.school.id).toBe(w.B.id);
    expect(res.body.tokens.refreshToken).toMatch(new RegExp(`^${w.B.id}\\.`));
    // the old sign-in on this device is over
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: first.refreshToken })).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: res.body.tokens.refreshToken })).status).toBe(200);
  });
});
