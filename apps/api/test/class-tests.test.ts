import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * Class tests (the design's "Test"): a teacher sets a test for a section
 * and subject they teach (a class teacher for any subject of their section,
 * the principal anywhere); families hear of it and see it coming up; its
 * marks go on a mark sheet like an exam paper's and reach families as the
 * school chooses: from the teacher, on checking, or from the office.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let teacherB: string;
let principal: string;
let parent: string;
let otherParent: string;
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const students: Record<string, string> = {};
const made: string[] = [];
const stamp = String(Date.now() % 100_000_000).padStart(8, "0");
const ishaanParent = `+9171${stamp}`;
const phones = { teacherB: `+9170${stamp}`, principal: `+9169${stamp}` };

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const set = (body: object, token = teacher) => api.post("/api/v2/tests").set(auth(token)).send(body);
const sheet = (id: string, token = teacher) => api.get(`/api/v2/marks/sheets/${id}`).set(auth(token));
const enter = (id: string, marks: object[], submit = false, token = teacher) => api.put(`/api/v2/marks/sheets/${id}`).set(auth(token)).send({ marks, submit });
const inbox = (userPhone: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, category: "exams", user: { phone: userPhone } },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true, data: true },
    }),
  );
const audits = (action: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.auditLog.findMany({ where: { schoolId: w.A.id, action }, orderBy: { createdAt: "asc" }, select: { subject: true, before: true, after: true } }),
  );

async function otp(phone: string) {
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  return (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken as string;
}

async function staff(name: string, phone: string, roleId: string) {
  const { hashPassword } = await import("@erp/db");
  const u = await w.db.platform(async (tx) => tx.user.create({ data: { name, phone, passwordHash: await hashPassword("Test@1234") } }));
  made.push(u.id);
  const m = await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId } }));
  return m.id;
}

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B"], subjects: ["English", "Mathematics", "Science"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const x of s.body.classes[0].sections) sections[`6 ${x.name}`] = x.id;
  for (const x of s.body.subjects) subjects[x.name] = x.id;

  // Teacher A: class teacher of 6 A and maths teacher of 6 B; Teacher B: class teacher of 6 B
  const teacherBId = await staff("Teacher Six B", phones.teacherB, w.A.roles.teacher);
  await staff("The Principal", phones.principal, w.A.roles.principal);
  const put = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: w.m.teacherA.id })).status).toBe(200);
  expect((await put(`/api/v2/academics/sections/${sections["6 B"]}/class-teacher`, { membershipId: teacherBId })).status).toBe(200);
  expect((await put(`/api/v2/academics/sections/${sections["6 B"]}/subjects/${subjects.Mathematics}/teacher`, { membershipId: w.m.teacherA.id })).status).toBe(
    200,
  );
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  teacherB = (await signIn(app, phones.teacherB)).accessToken;
  principal = (await signIn(app, phones.principal)).accessToken;

  const t = today();
  const from = `${Number(t.slice(5, 7)) >= 4 ? t.slice(0, 4) : Number(t.slice(0, 4)) - 1}-04-01`;
  const admit = async (name: string, section: string, guardian: string, phone: string) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[section], admissionDate: from, guardians: [{ name: guardian, phone: phone.replace("+91", ""), relation: "father" }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    students[name] = r.body.id;
  };
  await admit("Aarav Gupta", "6 A", "Parent of two", w.people.parent.phone!);
  await admit("Riya Gupta", "6 B", "Parent of two", w.people.parent.phone!);
  await admit("Ishaan Rao", "6 A", "Ishaan's father", ishaanParent);
  parent = await otp(w.people.parent.phone!);
  otherParent = await otp(ishaanParent);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: ishaanParent }] } }));
  await w?.cleanup();
  await app?.close();
});

describe("who sets a test", () => {
  it("a class teacher for any subject of their section, a subject teacher for their subject", async () => {
    const r = await api.get("/api/v2/tests/targets").set(auth(teacher));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.sections.map((s: { label: string; subjects: { name: string }[] }) => [s.label, s.subjects.map((x) => x.name)])).toEqual([
      ["6 A", ["English", "Mathematics", "Science"]],
      ["6 B", ["Mathematics"]],
    ]);
    const b = await api.get("/api/v2/tests/targets").set(auth(teacherB));
    expect(b.body.sections.map((s: { label: string }) => s.label)).toEqual(["6 B"]);
  });

  it("offers the section's school days for six weeks: no Sundays, no holidays", async () => {
    const from = addDays(today(), 3);
    const to = addDays(today(), 5);
    const holiday = await w.db.school(w.A.id, async (tx) => {
      const session = await tx.academicSession.findFirstOrThrow({ where: { schoolId: w.A.id, status: "current" } });
      return tx.holiday.create({
        data: { schoolId: w.A.id, sessionId: session.id, title: "Test break", startsOn: new Date(`${from}T00:00:00Z`), endsOn: new Date(`${to}T00:00:00Z`) },
      });
    });
    try {
      const r = await api.get("/api/v2/tests/targets").set(auth(teacher));
      const days: string[] = r.body.sections[0].days;
      expect(days.length).toBeGreaterThan(20);
      expect(days.every((d) => d >= today() && d <= addDays(today(), 41))).toBe(true);
      expect(days.some((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0)).toBe(false);
      expect(days.filter((d) => d >= from && d <= to)).toEqual([]);
      // a week on (or the day after, when that is a Sunday) is a school day
      const week = [addDays(today(), 7), addDays(today(), 8)].find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0)!;
      expect(days).toContain(week);
    } finally {
      await w.db.school(w.A.id, (tx) => tx.holiday.delete({ where: { id: holiday.id } }));
    }
  });

  it("refuses a section or subject they don't teach, and families", async () => {
    const base = { name: "Unit test 1", date: addDays(today(), 3), maxMarks: 20 };
    expect((await set({ ...base, sectionId: sections["6 B"], subjectId: subjects.Science })).status).toBe(403);
    expect((await set({ ...base, sectionId: sections["6 A"], subjectId: subjects.Mathematics }, teacherB)).status).toBe(403);
    expect((await set({ ...base, sectionId: sections["6 A"], subjectId: subjects.Mathematics }, parent)).status).toBe(403);
  });

  it("checks the day, the marks and the name", async () => {
    const base = { sectionId: sections["6 A"], subjectId: subjects.English, name: "Spelling test", maxMarks: 10 };
    expect((await set({ ...base, date: addDays(today(), 500) })).status).toBe(422);
    expect((await set({ ...base, date: today(), passMarks: 12 })).status).toBe(422);
    expect((await set({ ...base, date: today(), maxMarks: 0 })).status).toBe(422);
    expect((await set({ ...base, date: today(), name: "" })).status).toBe(422);
    const ok = await set({ ...base, date: addDays(today(), 2) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const again = await set({ ...base, date: addDays(today(), 4), name: "spelling TEST" });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toContain("already has a test called");
  });
});

describe("a test coming up", () => {
  let id: string;
  let sheetId: string;
  it("is set with what it covers; the section's families hear of it", async () => {
    const r = await set({
      sectionId: sections["6 A"],
      subjectId: subjects.Mathematics,
      name: "Unit test 1",
      date: addDays(today(), 3),
      maxMarks: 20,
      passMarks: 7,
      syllabus: "Fractions",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      name: "Unit test 1",
      maxMarks: 20,
      passMarks: 7,
      syllabus: "Fractions",
      section: { label: "6 A" },
      subject: { name: "Mathematics" },
      setBy: "Teacher A",
    });
    expect(r.body.sheet).toMatchObject({ status: "open", entered: 0, strength: 2 });
    expect(r.body.can).toEqual({ edit: true, remove: true });
    id = r.body.id;
    sheetId = r.body.sheet.id;
    const told = (await inbox(ishaanParent)).filter((n) => (n.data as { testId?: string }).testId === id);
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toMatch(/^Mathematics test on /);
    expect(told[0]!.body).toBe("Unit test 1, out of 20: Fractions");
    // 6 B's families don't
    expect(
      (await inbox(w.people.parent.phone!))
        .filter((n) => (n.data as { testId?: string; studentId?: string }).testId === id)
        .map((n) => (n.data as { studentId: string }).studentId),
    ).toEqual([students["Aarav Gupta"]]);
    expect((await audits("tests.create")).map((a) => a.subject)).toContain("Unit test 1 · 6 A Mathematics");
  });

  it("shows to the family as coming up, and on the child's calendar", async () => {
    const r = await api.get(`/api/v2/my/exams?studentId=${students["Aarav Gupta"]}`).set(auth(parent));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.tests.find((x: { id: string }) => x.id === id)).toEqual({
      id,
      name: "Unit test 1",
      subject: "Mathematics",
      date: addDays(today(), 3),
      maxMarks: 20,
      syllabus: "Fractions",
      result: null,
    });
    const riya = await api.get(`/api/v2/my/exams?studentId=${students["Riya Gupta"]}`).set(auth(parent));
    expect(riya.body.tests.some((x: { id: string }) => x.id === id)).toBe(false);
    const day = addDays(today(), 3);
    const cal = await api.get(`/api/v2/my/attendance?studentId=${students["Aarav Gupta"]}&month=${day.slice(0, 7)}`).set(auth(parent));
    expect(cal.status, JSON.stringify(cal.body)).toBe(200);
    expect(cal.body.days.find((d: { date: string }) => d.date === day).events).toEqual([{ kind: "test", title: "Mathematics: Unit test 1" }]);
  });

  it("takes marks only from its day", async () => {
    const r = await sheet(sheetId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ kind: "test", release: "teacher", exam: { id, name: "Unit test 1" }, can: { edit: false, submit: false } });
    expect(r.body.lockedBecause).toMatch(/the day of the test\.$/);
    expect((await enter(sheetId, [{ studentId: students["Aarav Gupta"], value: 15 }])).status).toBe(409);
    const mine = await api.get("/api/v2/marks/mine").set(auth(teacher));
    expect(mine.body.upcoming.find((x: { id: string }) => x.id === sheetId)).toMatchObject({ kind: "test", exam: { name: "Unit test 1" } });
  });

  it("moves to another day, and families hear the new day; a teacher of another section can't touch it", async () => {
    expect(
      (
        await api
          .patch(`/api/v2/tests/${id}`)
          .set(auth(teacherB))
          .send({ name: "Unit test 1", date: addDays(today(), 5), maxMarks: 20 })
      ).status,
    ).toBe(404);
    const r = await api
      .patch(`/api/v2/tests/${id}`)
      .set(auth(teacher))
      .send({ name: "Unit test 1", date: addDays(today(), 5), maxMarks: 25, passMarks: 7, syllabus: "Fractions" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ date: addDays(today(), 5), maxMarks: 25 });
    const last = (await inbox(ishaanParent)).at(-1)!;
    expect(last.title).toMatch(/^Mathematics Unit test 1 moved to /);
    const a = (await audits("tests.update")).at(-1)!;
    expect(a.before).toEqual({ date: addDays(today(), 3), maxMarks: 20 });
    expect(a.after).toEqual({ date: addDays(today(), 5), maxMarks: 25 });
  });

  it("is removed while no marks are in", async () => {
    const r = await set({ sectionId: sections["6 A"], subjectId: subjects.Science, name: "Quiz", date: addDays(today(), 1), maxMarks: 10 });
    expect((await api.delete(`/api/v2/tests/${r.body.id}`).set(auth(teacherB))).status).toBe(404);
    expect((await api.delete(`/api/v2/tests/${r.body.id}`).set(auth(teacher))).status).toBe(200);
    expect((await api.get(`/api/v2/tests/${r.body.id}`).set(auth(teacher))).status).toBe(404);
    expect((await audits("tests.remove")).map((x) => x.subject)).toContain("Quiz · 6 A Science");
  });
});

describe("marks for a test", () => {
  let id: string;
  let sheetId: string;
  it("are entered on the day by its teacher, and the teacher's submit sends them to families", async () => {
    const r = await set({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, name: "Unit test 2", date: today(), maxMarks: 20, passMarks: 8 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    id = r.body.id;
    sheetId = r.body.sheet.id;
    // a test on today: nothing to announce, it's being written
    expect((await inbox(ishaanParent)).some((n) => (n.data as { testId?: string }).testId === id)).toBe(false);
    expect((await sheet(sheetId, teacherB)).status).toBe(404);
    const v = await sheet(sheetId);
    expect(v.body.can).toMatchObject({ edit: true, submit: true, publish: false });
    expect((await enter(sheetId, [{ studentId: students["Aarav Gupta"], value: 21 }])).status).toBe(422);
    // every student needs a mark before they go out
    expect((await enter(sheetId, [{ studentId: students["Aarav Gupta"], value: 18 }], true)).status).toBe(422);
    const done = await enter(
      sheetId,
      [
        { studentId: students["Aarav Gupta"], value: 18 },
        { studentId: students["Ishaan Rao"], flag: "absent" },
      ],
      true,
    );
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.status).toBe("published");
    const told = (await inbox(w.people.parent.phone!)).filter((n) => (n.data as { testId?: string }).testId === id);
    expect(told).toEqual([
      { title: "Mathematics Unit test 2: marks are out", body: "Aarav: 18/20 (class average 9)", data: { testId: id, studentId: students["Aarav Gupta"] } },
    ]);
    expect((await inbox(ishaanParent)).at(-1)!.body).toBe("Ishaan: absent (class average 9)");
    expect((await audits("tests.publish")).map((a) => a.subject)).toContain("Unit test 2 · 6 A Mathematics");
  });

  it("show to the family with the class average and highest", async () => {
    const r = await api.get(`/api/v2/my/exams?studentId=${students["Aarav Gupta"]}`).set(auth(parent));
    expect(r.body.tests.find((x: { id: string }) => x.id === id).result).toMatchObject({
      value: 18,
      flag: null,
      percent: 90,
      passed: true,
      classAverage: 9,
      highest: 18,
    });
    const ishaan = await api.get(`/api/v2/my/exams?studentId=${students["Ishaan Rao"]}`).set(auth(otherParent));
    expect(ishaan.body.tests.find((x: { id: string }) => x.id === id).result).toMatchObject({ value: null, flag: "absent", percent: 0, passed: false });
  });

  it("keep the day and marks once out, and the test can't be removed", async () => {
    const moved = await api
      .patch(`/api/v2/tests/${id}`)
      .set(auth(teacher))
      .send({ name: "Unit test 2", date: addDays(today(), -1), maxMarks: 20, passMarks: 8 });
    expect(moved.status).toBe(409);
    const renamed = await api
      .patch(`/api/v2/tests/${id}`)
      .set(auth(teacher))
      .send({ name: "Unit test 2 (fractions)", date: today(), maxMarks: 20, passMarks: 8 });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    expect(renamed.body.sheet).toMatchObject({ status: "published", entered: 2, average: 9, highest: 18 });
    expect((await api.delete(`/api/v2/tests/${id}`).set(auth(teacher))).status).toBe(409);
  });

  it("a test written with marks in can't be made out of less than a mark", async () => {
    const r = await set({ sectionId: sections["6 A"], subjectId: subjects.English, name: "Reading", date: today(), maxMarks: 20 });
    await enter(r.body.sheet.id, [{ studentId: students["Aarav Gupta"], value: 16 }]);
    const lower = await api.patch(`/api/v2/tests/${r.body.id}`).set(auth(teacher)).send({ name: "Reading", date: today(), maxMarks: 15 });
    expect(lower.status).toBe(422);
    expect(lower.body.error.message).toContain("already has 16");
    expect((await api.delete(`/api/v2/tests/${r.body.id}`).set(auth(teacher))).status).toBe(409);
  });
});

describe("who releases the marks", () => {
  it("is the school's choice, made by whoever runs settings or exams", async () => {
    expect((await api.put("/api/v2/tests/settings").set(auth(teacher)).send({ results: "office" })).status).toBe(403);
    const r = await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "office" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await api.get("/api/v2/tests").set(auth(admin))).body).toMatchObject({ results: "office", canSetting: true, canCreate: true });
    expect((await audits("tests.settings")).at(-1)!.after).toEqual({ results: "the office releases a class test's marks after the teacher submits them" });
  });

  it("from the office: the teacher submits, the principal publishes", async () => {
    const t = await set({ sectionId: sections["6 B"], subjectId: subjects.Mathematics, name: "Unit test 3", date: today(), maxMarks: 10 });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const id = t.body.sheet.id;
    const sub = await enter(id, [{ studentId: students["Riya Gupta"], value: 7 }], true);
    expect(sub.body).toMatchObject({ status: "submitted", release: "office", can: { publish: false } });
    expect((await inbox(w.people.parent.phone!)).some((n) => (n.data as { testId?: string }).testId === t.body.id && n.title.includes("marks are out"))).toBe(
      false,
    );
    expect((await api.post(`/api/v2/marks/sheets/${id}/publish`).set(auth(teacher))).status).toBe(403);
    expect((await sheet(id, principal)).body.can.publish).toBe(true);
    const out = await api.post(`/api/v2/marks/sheets/${id}/publish`).set(auth(principal));
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(out.body.status).toBe("published");
    expect((await inbox(w.people.parent.phone!)).at(-1)).toMatchObject({
      title: "Mathematics Unit test 3: marks are out",
      body: "Riya: 7/10 (class average 7)",
    });
    expect((await api.post(`/api/v2/marks/sheets/${id}/publish`).set(auth(principal))).status).toBe(409);
  });

  it("on checking: the class teacher's check sends them out, never their own", async () => {
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "checked" })).status).toBe(200);
    // Teacher A sets and marks a 6 B maths test; Teacher B, 6 B's class teacher, checks it
    const t = await set({ sectionId: sections["6 B"], subjectId: subjects.Mathematics, name: "Unit test 4", date: today(), maxMarks: 10 });
    const id = t.body.sheet.id;
    expect((await enter(id, [{ studentId: students["Riya Gupta"], value: 9 }], true)).body.status).toBe("submitted");
    expect((await api.post(`/api/v2/marks/sheets/${id}/check`).set(auth(teacher))).status).toBe(409);
    const checked = await api.post(`/api/v2/marks/sheets/${id}/check`).set(auth(teacherB));
    expect(checked.status, JSON.stringify(checked.body)).toBe(201);
    expect(checked.body.status).toBe("published");
    expect((await inbox(w.people.parent.phone!)).at(-1)!.title).toBe("Mathematics Unit test 4: marks are out");
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "teacher" })).status).toBe(200);
  });
});

describe("a change of rule", () => {
  it("doesn't strand marks already submitted: whoever publishes results sends them", async () => {
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "office" })).status).toBe(200);
    const t = await set({ sectionId: sections["6 B"], subjectId: subjects.Mathematics, name: "Unit test 5", date: today(), maxMarks: 10 });
    const id = t.body.sheet.id;
    expect((await enter(id, [{ studentId: students["Riya Gupta"], value: 6 }], true)).body.status).toBe("submitted");
    // the school goes back to the teacher sending marks: this sheet would be out already
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "teacher" })).status).toBe(200);
    expect((await sheet(id, principal)).body.can.publish).toBe(true);
    const out = await api.post(`/api/v2/marks/sheets/${id}/publish`).set(auth(principal));
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(out.body.status).toBe("published");
  });

  it("waits for the check when the school checks first", async () => {
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "checked" })).status).toBe(200);
    const t = await set({ sectionId: sections["6 A"], subjectId: subjects.Science, name: "Quiz 2", date: today(), maxMarks: 10 });
    const id = t.body.sheet.id;
    await enter(
      id,
      [
        { studentId: students["Aarav Gupta"], value: 8 },
        { studentId: students["Ishaan Rao"], value: 5 },
      ],
      true,
    );
    expect((await sheet(id, principal)).body.can).toMatchObject({ check: true, publish: false });
    const early = await api.post(`/api/v2/marks/sheets/${id}/publish`).set(auth(principal));
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("NOT_CHECKED");
    expect((await api.post(`/api/v2/marks/sheets/${id}/check`).set(auth(principal))).body.status).toBe("published");
    expect((await api.put("/api/v2/tests/settings").set(auth(admin)).send({ results: "teacher" })).status).toBe(200);
  });
});

describe("the list", () => {
  it("shows each person the tests of the sections and subjects they teach, the office everything", async () => {
    const p = await set({ sectionId: sections["6 B"], subjectId: subjects.English, name: "Grammar", date: addDays(today(), 6), maxMarks: 15 }, principal);
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const names = async (token: string, q = "") =>
      ((await api.get(`/api/v2/tests${q}`).set(auth(token))).body.items as { name: string; section: { label: string } }[])
        .map((x) => `${x.section.label} ${x.name}`)
        .sort();
    // Teacher A: all of 6 A, and 6 B's maths only
    expect(await names(teacher)).toEqual([
      "6 A Quiz 2",
      "6 A Reading",
      "6 A Spelling test",
      "6 A Unit test 1",
      "6 A Unit test 2 (fractions)",
      "6 B Unit test 3",
      "6 B Unit test 4",
      "6 B Unit test 5",
    ]);
    // Teacher B, 6 B's class teacher: every 6 B test
    expect(await names(teacherB)).toEqual(["6 B Grammar", "6 B Unit test 3", "6 B Unit test 4", "6 B Unit test 5"]);
    expect((await names(admin)).length).toBe(9);
    expect(await names(admin, `?sectionId=${sections["6 B"]}&status=upcoming`)).toEqual(["6 B Grammar"]);
    expect(await names(admin, "?q=unit&status=published")).toEqual(["6 A Unit test 2 (fractions)", "6 B Unit test 3", "6 B Unit test 4", "6 B Unit test 5"]);
    const all = await api.get("/api/v2/tests").set(auth(admin));
    expect(all.body.counts).toEqual({ upcoming: 3, marks: 1, published: 5 });
    // Teacher A can't change the principal's 6 B English test, and doesn't see it
    expect((await api.get(`/api/v2/tests/${p.body.id}`).set(auth(teacher))).status).toBe(404);
    expect((await api.get("/api/v2/tests").set(auth(parent))).status).toBe(403);
  });

  it("pages", async () => {
    const one = await api.get("/api/v2/tests?limit=2").set(auth(admin));
    expect(one.body.items).toHaveLength(2);
    expect(one.body.nextCursor).toBe("2");
    const two = await api.get(`/api/v2/tests?limit=7&cursor=${one.body.nextCursor}`).set(auth(admin));
    expect(two.body.items).toHaveLength(7);
    expect(two.body.nextCursor).toBeNull();
  });
});
