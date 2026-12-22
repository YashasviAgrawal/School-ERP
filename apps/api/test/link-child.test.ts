import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * "Link a child" (the design's edge cases): a father whose number is on
 * record at School A, and whose son's record at School B has only the
 * mother's number, adds himself with a code sent to the mother's phone.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let sms: ConsoleSmsSender;
let redis: Redis;
let adminA: string;
let adminB: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
let n = 0;
const made: string[] = [];
const mobile = () => {
  const m = `7${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};
const lastText = (phone: string) => sms.lastTo(phone)?.text ?? "";
const codeIn = (text: string) => /(\d{6})/.exec(text)?.[1] ?? "";

/** A parent signs in to the app at a school with an SMS code. */
const appSignIn = async (phone: string, school: string) => {
  await redis.del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone, surface: "app" });
  const res = await api.post("/api/v2/auth/otp/verify").send({ phone, code: codeIn(lastText(phone)), surface: "app", client: "app", school });
  expect(res.body.status, JSON.stringify(res.body)).toBe("signed_in");
  return res.body.tokens.accessToken as string;
};
const clearLimits = (userId: string) => redis.del(`erp:link:cool:${userId}`, `erp:link:hour:${userId}`, `erp:link:miss:${userId}`);

const father = mobile();
const mother = mobile();
const stranger = mobile();
let fatherToken: string;
let fatherId: string;
let strangerToken: string;
let kabir: { id: string; admissionNo: string };

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  sms = app.get(SMS_SENDER);
  redis = app.get(REDIS);
  adminA = (await signIn(app, w.people.adminA.email!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;

  const setup = async (token: string) => {
    await api
      .post("/api/v2/academics/quick-setup")
      .set(auth(token))
      .send({ classes: ["Class 6"], sections: ["A"], subjects: ["English"] });
    const s = await api.get("/api/v2/academics/structure").set(auth(token));
    return s.body.classes[0].sections[0].id as string;
  };
  const admit = async (token: string, sectionId: string, name: string, dateOfBirth: string, guardians: { name: string; phone: string; relation: string }[]) => {
    const res = await api.post("/api/v2/students").set(auth(token)).send({ name, gender: "male", dateOfBirth, sectionId, guardians });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; admissionNo: string; guardians: { userId: string; name: string }[] };
  };
  // School A: the father's daughter; School B: his son, with only the mother's number
  const a = await admit(adminA, await setup(adminA), "Diya Mehta", "2014-03-02", [{ name: "Vikram Mehta", phone: father, relation: "father" }]);
  fatherId = a.guardians[0]!.userId;
  // School B's plan has no academics: its year, section and the son go in directly
  const neha = await w.db.platform((tx) => tx.user.create({ data: { name: "Neha Mehta", phone: `+91${mother}` } }));
  kabir = await w.db.school(w.B.id, async (tx) => {
    const session = await tx.academicSession.create({
      data: { schoolId: w.B.id, name: "2026-27", startsOn: new Date("2026-04-01"), endsOn: new Date("2027-03-31"), status: "current" },
    });
    const k = await tx.schoolClass.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "Class 6", position: 1 } });
    const section = await tx.section.create({ data: { schoolId: w.B.id, classId: k.id, name: "A" } });
    const st = await tx.student.create({ data: { schoolId: w.B.id, admissionNo: "GV-2024-017", name: "Kabir Mehta", dateOfBirth: new Date("2016-08-19") } });
    await tx.enrolment.create({ data: { schoolId: w.B.id, studentId: st.id, sessionId: session.id, sectionId: section.id, rollNo: 1 } });
    await tx.studentGuardian.create({ data: { schoolId: w.B.id, studentId: st.id, userId: neha.id, relation: "mother", primary: true } });
    await tx.membership.create({ data: { schoolId: w.B.id, userId: neha.id, roleId: w.B.roles.parent } });
    return { id: st.id, admissionNo: st.admissionNo };
  });
  await admit(adminA, (await api.get("/api/v2/academics/structure").set(auth(adminA))).body.classes[0].sections[0].id, "Someone Else", "2015-01-01", [
    { name: "Stranger Danger", phone: stranger, relation: "guardian" },
  ]);
  fatherToken = await appSignIn(`+91${father}`, w.A.code);
  strangerToken = await appSignIn(`+91${stranger}`, w.A.code);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await w?.cleanup();
  await app?.close();
});

describe("finding the school", () => {
  it("by its code or part of its name, open schools only", async () => {
    const byCode = await api.get("/api/v2/my/link-child/schools").query({ q: w.B.code }).set(auth(fatherToken));
    expect(byCode.status, JSON.stringify(byCode.body)).toBe(200);
    expect(byCode.body).toEqual([{ code: w.B.code, name: "Test School B", city: null }]);
    const short = await api.get("/api/v2/my/link-child/schools").query({ q: "ab" }).set(auth(fatherToken));
    expect(short.status).toBe(422);
    expect(short.body.error.message).toBe("q: Type at least 3 letters of the school's name.");
  });
});

describe("linking a child", () => {
  it("refuses details that don't match, and stops after five", async () => {
    await clearLimits(fatherId);
    const send = (body: object) =>
      api
        .post("/api/v2/my/link-child")
        .set(auth(fatherToken))
        .send({ school: w.B.code, relation: "father", ...body });
    const wrongDob = await send({ admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-20" });
    expect(wrongDob.status).toBe(404);
    expect(wrongDob.body.error.message).toBe(
      "No student at Test School B has that admission number and date of birth. Check them on a fee receipt or the school ID card.",
    );
    expect((await send({ admissionNo: "NOPE-1", dateOfBirth: "2016-08-19" })).status).toBe(404);
    expect((await send({ school: "NOSCHOOL", admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-19" })).status).toBe(404);
    expect((await send({ admissionNo: kabir.admissionNo, dateOfBirth: "" })).body.error.message).toBe("dateOfBirth: Enter the date of birth.");
    expect((await send({ admissionNo: "NOPE-2", dateOfBirth: "2016-08-19" })).status).toBe(404);
    expect((await send({ admissionNo: "NOPE-3", dateOfBirth: "2016-08-19" })).status).toBe(404);
    // five misses: even the right details wait
    const blocked = await send({ admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-19" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/^Too many details didn't match\. Try again in \d+ minutes, or ask the school office\.$/);
    expect(sms.lastTo(`+91${mother}`)).toBeUndefined();
  });

  it("sends a code to the parent on record, naming who asks, and links with it", async () => {
    await clearLimits(fatherId);
    const start = await api
      .post("/api/v2/my/link-child")
      .set(auth(fatherToken))
      .send({ school: w.B.code.toLowerCase(), admissionNo: kabir.admissionNo.toLowerCase(), dateOfBirth: "2016-08-19", relation: "father" });
    expect(start.status, JSON.stringify(start.body)).toBe(201);
    expect(start.body).toMatchObject({ school: "Test School B", sentTo: `${mother.slice(0, 2)}•••••${mother.slice(-3)}`, expiresIn: 600, resendIn: 60 });
    const text = lastText(`+91${mother}`);
    expect(text).toBe(
      `${codeIn(text)} is the code to let Vikram Mehta (${father.slice(0, 2)}•••••${father.slice(-3)}) see Kabir's records at Test School B in the school app. Share it only with them. It works for 10 minutes.`,
    );
    const code = codeIn(text);

    // asking again at once waits
    const again = await api
      .post("/api/v2/my/link-child")
      .set(auth(fatherToken))
      .send({ school: w.B.code, admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-19", relation: "father" });
    expect(again.status).toBe(429);

    // the code is no sign-in code for the mother's number
    const asMother = await api.post("/api/v2/auth/otp/verify").send({ phone: `+91${mother}`, code, surface: "app", client: "app" });
    expect(asMother.body.status).not.toBe("signed_in");

    // someone else can't use the request
    expect((await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(strangerToken)).send({ code })).status).toBe(410);

    const wrong = await api
      .post(`/api/v2/my/link-child/${start.body.id}/confirm`)
      .set(auth(fatherToken))
      .send({ code: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.message).toBe("That code is wrong. 4 tries left.");

    const ok = await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(fatherToken)).send({ code });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ school: { code: w.B.code, name: "Test School B" }, student: { name: "Kabir Mehta", classLabel: "6 A" }, told: 1 });
    expect(ok.body.membershipId).toEqual(expect.any(String));

    // once only
    expect((await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(fatherToken)).send({ code })).status).toBe(410);

    // the father opens School B and sees Kabir
    const sw = await api.post("/api/v2/auth/switch").set(auth(fatherToken)).send({ membershipId: ok.body.membershipId, surface: "app", client: "app" });
    expect(sw.body.status, JSON.stringify(sw.body)).toBe("signed_in");
    const kids = await api.get("/api/v2/my/children").set(auth(sw.body.tokens.accessToken));
    expect(kids.body.map((k: { name: string }) => k.name)).toEqual(["Kabir Mehta"]);

    // the school's records: a second guardian, not primary; the mother told; the audit
    const rec = await api.get(`/api/v2/students/${kabir.id}`).set(auth(adminB));
    expect(rec.body.guardians.map((g: { name: string; relation: string; primary: boolean }) => [g.name, g.relation, g.primary])).toEqual([
      ["Neha Mehta", "mother", true],
      ["Vikram Mehta", "father", false],
    ]);
    const told = await w.db.school(w.B.id, (tx) =>
      tx.notification.findFirst({ where: { schoolId: w.B.id, user: { phone: `+91${mother}` } }, orderBy: { createdAt: "desc" } }),
    );
    expect(told).toMatchObject({
      title: "Vikram Mehta can now see Kabir",
      body: "Vikram Mehta was added as Kabir's father in the school app, with the code sent to your phone. If no one in the family asked for this, tell the school office.",
      urgent: true,
    });
    const log = await w.db.school(w.B.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.B.id, action: "guardian.link" } }));
    expect(log).toMatchObject({ entity: "student", entityId: kabir.id, subject: "Kabir Mehta", actorId: fatherId });
    expect(log!.after).toEqual({ guardian: "Vikram Mehta", relation: "father", confirmedBy: "Neha Mehta" });
  });

  it("says when the child is already linked", async () => {
    await clearLimits(fatherId);
    const res = await api
      .post("/api/v2/my/link-child")
      .set(auth(fatherToken))
      .send({ school: w.B.code, admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-19", relation: "father" });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("You can already see Kabir in the app.");
  });

  it("drops the request after five wrong codes", async () => {
    await clearLimits(fatherId);
    const id = (await api.get("/api/v2/students").set(auth(adminA))).body.items.find((s: { name: string }) => s.name === "Diya Mehta").id as string;
    const diya = (await api.get(`/api/v2/students/${id}`).set(auth(adminA))).body as { admissionNo: string };
    const start = await api
      .post("/api/v2/my/link-child")
      .set(auth(strangerToken))
      .send({ school: w.A.code, admissionNo: diya.admissionNo, dateOfBirth: "2014-03-02", relation: "guardian" });
    expect(start.status, JSON.stringify(start.body)).toBe(201);
    const code = codeIn(lastText(`+91${father}`));
    const bad = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(strangerToken)).send({ code: bad });
    const last = await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(strangerToken)).send({ code: bad });
    expect(last.body.error.message).toBe("That code is wrong, and too many were tried. Start again to get a new one.");
    expect((await api.post(`/api/v2/my/link-child/${start.body.id}/confirm`).set(auth(strangerToken)).send({ code })).status).toBe(410);
  });

  it("is for a parent's own sign-in: staff and students are refused", async () => {
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    const body = { school: w.B.code, admissionNo: kabir.admissionNo, dateOfBirth: "2016-08-19", relation: "father" };
    expect((await api.post("/api/v2/my/link-child").set(auth(teacher)).send(body)).status).toBe(404);
    expect((await api.post("/api/v2/my/link-child").set(auth(adminA)).send(body)).status).toBe(404);
    expect((await api.post(`/api/v2/my/link-child/00000000-0000-4000-8000-000000000000/confirm`).set(auth(teacher)).send({ code: "123456" })).status).toBe(404);
  });
});
