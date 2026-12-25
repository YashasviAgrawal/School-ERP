import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatPhone, todayIn } from "@erp/contracts";
import { hashPassword } from "@erp/db";
import type { Redis } from "ioredis";
import { REDIS } from "../src/common/redis.module";
import { env } from "../src/config/env";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

/**
 * When someone can't sign in: the school sets a new password for one of its
 * staff (Team access), and gives, renews or switches off a student's own app
 * sign-in (the student's profile).
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let sms: ConsoleSmsSender;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const audit = (action: string) => api.get(`/api/v2/audit?action=${action}`).set(auth(admin));

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  sms = app.get(SMS_SENDER);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
});
afterAll(async () => {
  // the student sign-ins this suite gave are people of their own
  const logins = await w?.db.school(w.A.id, (tx) => tx.studentLogin.findMany({ where: { schoolId: w.A.id }, select: { userId: true } }));
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { id: { in: (logins ?? []).map((l) => l.userId) } } }));
  await w?.cleanup();
  await app?.close();
});

describe("a new password for a member of staff", () => {
  it("gives a temporary password, shown once, that works and must be changed; the old one and old sessions stop", async () => {
    const before = await signIn(app, w.people.teacherA.phone!);
    // locked out by five wrong passwords: the new one still works at once
    await app.get<Redis>(REDIS).set(`erp:auth:fail:pw:${w.people.teacherA.phone!}`, 5, "EX", 900);
    const res = await api.post(`/api/v2/team/${w.m.teacherA.id}/password`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.login).toBe(formatPhone(w.people.teacherA.phone));
    expect(res.body.password).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+[A-Z][a-z]+-\d{3}$/);

    const old = await api.post("/api/v2/auth/password").send({ identifier: w.people.teacherA.phone, password: PASSWORD, surface: "app", client: "app" });
    expect(old.status).toBe(401);
    const refreshed = await api.post("/api/v2/auth/refresh").send({ refreshToken: before.refreshToken });
    expect(refreshed.status).toBe(401);

    const next = await api
      .post("/api/v2/auth/password")
      .send({ identifier: w.people.teacherA.phone, password: res.body.password, surface: "admin", client: "app" });
    expect(next.status).toBe(200);
    expect(next.body.me.user.mustChangePassword).toBe(true);

    const log = await audit("member.password");
    expect(log.body.items[0]).toMatchObject({ action: "member.password", subject: "Teacher A", after: { devices: 1 } });
    expect(JSON.stringify(log.body.items[0])).not.toContain(res.body.password);

    // back to the suite's password for the tests that follow
    const passwordHash = await hashPassword(PASSWORD);
    await w.db.platform((tx) => tx.user.update({ where: { id: w.people.teacherA.id }, data: { passwordHash, mustChangePassword: false } }));
  });

  it("refuses your own password (Account), parents and students, and teachers without the permission", async () => {
    const own = await api.post(`/api/v2/team/${w.m.adminA.id}/password`).set(auth(admin));
    expect(own.status).toBe(422);
    expect(own.body.error.message).toBe("Change your own password in My profile.");
    for (const m of [w.m.parentA.id, w.m.studentA.id]) {
      const res = await api.post(`/api/v2/team/${m}/password`).set(auth(admin));
      expect(res.status).toBe(422);
      expect(res.body.error.message).toMatch(/admission record/);
    }
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    expect((await api.post(`/api/v2/team/${w.m.adminA.id}/password`).set(auth(teacher))).status).toBe(403);
    expect((await api.post(`/api/v2/team/${w.m.adminB.id}/password`).set(auth(admin))).status).toBe(404);
  });

  it("refuses someone who also uses another school: their password is theirs", async () => {
    const added = await api.post("/api/v2/team").set(auth(admin)).send({ name: "Shared", email: w.people.accountantB.email, roleId: w.A.roles.front_office });
    expect(added.status).toBe(201);
    const res = await api.post(`/api/v2/team/${added.body.member.membershipId}/password`).set(auth(admin));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "USES_ANOTHER_SCHOOL" });
    expect(res.body.error.message).toMatch(/^Accountant B also uses another school/);
    const still = await api.post("/api/v2/auth/password").send({ identifier: w.people.accountantB.email, password: PASSWORD, surface: "admin", client: "app" });
    expect(still.status).toBe(200);
  });
});

describe("a forgotten password of your own", () => {
  const codeFor = (phone: string) => /(\d{6})/.exec(sms.lastTo(phone)?.text ?? "")?.[1];

  it("is replaced with a code by SMS to your own mobile in place of the old password", async () => {
    const phone = w.people.teacherA.phone!;
    const me = await signIn(app, phone);
    const other = await signIn(app, phone);
    const sent = await api.post("/api/v2/auth/password/code").set(auth(me.accessToken)).send({});
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ sent: true, resendIn: 30, expiresIn: 300 });
    expect(sms.lastTo(phone)!.dltTemplateId).toBe(env().SMS_DLT_OTP_TEMPLATE_ID);
    const code = codeFor(phone)!;

    const without = await api.put("/api/v2/auth/password").set(auth(me.accessToken)).send({ next: "NewSecret123" });
    expect(without.status).toBe(422);
    expect(without.body.error.code).toBe("WRONG_PASSWORD");
    const wrong = await api
      .put("/api/v2/auth/password")
      .set(auth(me.accessToken))
      .send({ code: code === "000000" ? "111111" : "000000", next: "NewSecret123" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("WRONG_CODE");

    const ok = await api.put("/api/v2/auth/password").set(auth(me.accessToken)).send({ code, next: "NewSecret123" });
    expect(ok.status).toBe(204);
    const reused = await api.put("/api/v2/auth/password").set(auth(me.accessToken)).send({ code, next: "Another123" });
    expect(reused.status).toBe(401);

    const old = await api.post("/api/v2/auth/password").send({ identifier: phone, password: PASSWORD, surface: "app", client: "app" });
    expect(old.status).toBe(401);
    const fresh = await api.post("/api/v2/auth/password").send({ identifier: phone, password: "NewSecret123", surface: "app", client: "app" });
    expect(fresh.status).toBe(200);
    // the other device signs in again; this one stays
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: other.refreshToken })).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: me.refreshToken })).status).toBe(200);

    const log = await audit("auth.password_changed");
    expect(log.body.items[0]).toMatchObject({ action: "auth.password_changed", after: { with: "sms_code" } });

    const passwordHash = await hashPassword(PASSWORD);
    await w.db.platform((tx) => tx.user.update({ where: { id: w.people.teacherA.id }, data: { passwordHash } }));
    await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  });

  it("needs a mobile number on the account, and waits between codes", async () => {
    const noPhone = (await signIn(app, w.people.adminB.email!)).accessToken;
    const res = await api.post("/api/v2/auth/password/code").set(auth(noPhone)).send({});
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_MOBILE");

    const phone = w.people.teacherA.phone!;
    const teacher = (await signIn(app, phone)).accessToken;
    expect((await api.post("/api/v2/auth/password/code").set(auth(teacher)).send({})).status).toBe(200);
    const again = await api.post("/api/v2/auth/password/code").set(auth(teacher)).send({});
    expect(again.status).toBe(429);
    expect(again.body.error.details.resendIn).toBeGreaterThan(0);
    await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);

    expect((await api.post("/api/v2/auth/password/code").send({})).status).toBe(401);
  });
});

describe("a student's own app sign-in", () => {
  let student: { id: string; admissionNo: string };
  const signInAs = (admissionNo: string, password: string) =>
    api.post("/api/v2/auth/student").send({ school: w.A.code.toLowerCase(), admissionNo, password, client: "app" });

  beforeAll(async () => {
    await api
      .post("/api/v2/academics/quick-setup")
      .set(auth(admin))
      .send({ classes: ["Class 8"], sections: ["A"], subjects: ["English"] });
    const s = await api.get("/api/v2/academics/structure").set(auth(admin));
    const res = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({
        name: "Meera Joshi",
        gender: "female",
        dateOfBirth: "2012-08-01",
        sectionId: s.body.classes[0].sections[0].id,
        guardians: [{ name: "Anil Joshi", phone: w.people.parent.phone, relation: "father" }],
      });
    expect(res.status).toBe(201);
    student = res.body;
    expect(res.body.appSignIn).toBe("none");
  });

  it("is given with the school code, admission number and a password, and works in the app", async () => {
    const res = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ schoolCode: w.A.code, admissionNo: student.admissionNo });
    const ok = await signInAs(student.admissionNo, res.body.password);
    expect(ok.status).toBe(200);
    expect(ok.body.me).toMatchObject({ role: { audience: "student" }, user: { name: "Meera Joshi" } });

    const detail = await api.get(`/api/v2/students/${student.id}`).set(auth(admin));
    expect(detail.body).toMatchObject({ appSignIn: "on", hasLogin: true });
    expect((await audit("student.sign_in_given")).body.items[0]).toMatchObject({ subject: "Meera Joshi" });
  });

  it("gets a new password that replaces the old one and signs the student out", async () => {
    const first = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    const session = await signInAs(student.admissionNo, first.body.password);
    const res = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.password).not.toBe(first.body.password);
    expect((await signInAs(student.admissionNo, first.body.password)).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: session.body.tokens.refreshToken })).status).toBe(401);
    expect((await signInAs(student.admissionNo, res.body.password)).status).toBe(200);
    expect((await audit("student.sign_in_password")).body.items[0]).toMatchObject({ subject: "Meera Joshi" });
  });

  it("is switched off and on again by the office", async () => {
    const pw = (await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin))).body.password;
    const off = await api.delete(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ appSignIn: "off", hasLogin: false });
    const refused = await signInAs(student.admissionNo, pw);
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toBe("Your student sign-in is switched off. Please contact the school office.");
    expect((await api.delete(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin))).status).toBe(422);

    const again = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    expect((await signInAs(student.admissionNo, again.body.password)).status).toBe(200);
  });

  it("goes off when the student leaves, and can't be given until they are re-admitted", async () => {
    const pw = (await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin))).body.password;
    const left = await api.put(`/api/v2/students/${student.id}/status`).set(auth(admin)).send({ status: "left", leftOn: todayIn(), reason: "Moved to Pune" });
    expect(left.status).toBe(200);
    expect(left.body.appSignIn).toBe("off");
    expect((await signInAs(student.admissionNo, pw)).status).toBe(403);
    const give = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin));
    expect(give.status).toBe(422);
    expect(give.body.error.message).toBe("Meera Joshi has left. Re-admit them first.");

    const back = await api.put(`/api/v2/students/${student.id}/status`).set(auth(admin)).send({ status: "active" });
    expect(back.body.appSignIn).toBe("off");
    expect((await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(admin))).status).toBe(200);
  });

  it("is for people who can admit and edit students", async () => {
    const teacher = (await signIn(app, w.people.teacherA.phone!, {})).accessToken;
    const res = await api.post(`/api/v2/students/${student.id}/app-sign-in`).set(auth(teacher));
    expect(res.status).toBe(403);
  });
});
