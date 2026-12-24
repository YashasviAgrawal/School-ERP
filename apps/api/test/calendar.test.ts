import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { dayRange, todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * The academic calendar (the design's "One calendar per school per session:
 * holidays, events, PTMs, exam papers (from published date sheets) and tests
 * (per section). The admin manages it; teachers and parents view it"): the
 * admin adds events and parent-teacher meetings and can tell the people
 * they are for; staff read the whole school, a teacher their own classes,
 * and a family their child's class.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let office: string;
let parent: string;
let otherParent: string;
const classes: Record<string, string> = {};
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const students: Record<string, string> = {};
const made: string[] = [];
const stamp = String(Date.now() % 100_000_000).padStart(8, "0");
const ishaanParent = `+9168${stamp}`;
const officePhone = `+9167${stamp}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const day = (n: number) => addDays(today(), n);
const add = (body: object, token = admin) => api.post("/api/v2/calendar/events").set(auth(token)).send(body);
const calendar = (token: string, query: object = {}) =>
  api
    .get("/api/v2/calendar")
    .query({ from: day(-3), to: day(20), ...query })
    .set(auth(token));
const mine = (token: string, query: object = {}) =>
  api
    .get("/api/v2/my/calendar")
    .query({ from: day(-3), to: day(20), ...query })
    .set(auth(token));
const titles = (r: { body: { items: { title: string }[] } }) => r.body.items.map((i) => i.title);
const inbox = async (phone: string) =>
  (
    await w.db.school(w.A.id, (tx) =>
      tx.notification.findMany({
        where: { schoolId: w.A.id, category: "notice", user: { phone } },
        orderBy: { createdAt: "asc" },
        select: { title: true, body: true, data: true },
      }),
    )
  ).filter((m) => (m.data as Record<string, string> | null)?.eventId);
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

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    for (const x of k.sections) sections[`${k.name.replace("Class ", "")} ${x.name}`] = x.id;
  }
  for (const x of s.body.subjects) subjects[x.name] = x.id;

  // the teacher is class teacher of 6 A only; the front office sees the calendar but adds nothing
  const put = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: w.m.teacherA.id })).status).toBe(200);
  const { hashPassword } = await import("@erp/db");
  const u = await w.db.platform(async (tx) =>
    tx.user.create({ data: { name: "Front Desk", phone: officePhone, passwordHash: await hashPassword("Test@1234") } }),
  );
  made.push(u.id);
  await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.front_office } }));
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  office = (await signIn(app, officePhone)).accessToken;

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
  await admit("Aarav Gupta", "6 A", "Aarav's father", w.people.parent.phone!);
  await admit("Ishaan Rao", "7 A", "Ishaan's father", ishaanParent);
  parent = await otp(w.people.parent.phone!);
  otherParent = await otp(ishaanParent);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: ishaanParent }] } }));
  await w?.cleanup();
  await app?.close();
});

const sports = {
  kind: "event",
  title: "Annual sports day",
  startsOn: day(10),
  endsOn: day(10),
  startsAt: "09:00",
  endsAt: "13:00",
  place: "the sports ground",
};

describe("adding events and meetings", () => {
  it("only those who manage the calendar add to it", async () => {
    expect((await add(sports, teacher)).status).toBe(403);
    expect((await add(sports, office)).status).toBe(403);
    expect((await add(sports, parent)).status).toBe(403);
    expect((await calendar(office)).status).toBe(200);
    expect((await calendar(parent)).status).toBe(403);
  });

  it("checks the days, the times and who it is for", async () => {
    expect((await add({ ...sports, endsOn: day(9) })).status).toBe(422);
    expect((await add({ ...sports, endsOn: day(45) })).status).toBe(422);
    expect((await add({ ...sports, startsAt: null })).status).toBe(422);
    expect((await add({ ...sports, endsAt: "08:00" })).status).toBe(422);
    expect((await add({ ...sports, startsOn: day(500), endsOn: day(500) })).status).toBe(422);
    expect((await add({ ...sports, audience: "classes" })).status).toBe(422);
    expect((await add({ ...sports, title: "" })).status).toBe(422);
    const staffPtm = await add({ ...sports, kind: "ptm", audience: "staff" });
    expect(staffPtm.status).toBe(422);
    expect(staffPtm.body.error.message).toMatch(/for families/);
    // a class from another school
    const other = await w.db.school(w.B.id, async (tx) => {
      const session = await tx.academicSession.findFirst({ where: { schoolId: w.B.id } });
      return session ? tx.schoolClass.findFirst({ where: { schoolId: w.B.id }, select: { id: true } }) : null;
    });
    const foreign = other?.id ?? "0193e0a0-0000-7000-8000-000000000000";
    expect((await add({ ...sports, audience: "classes", classIds: [foreign] })).status).toBe(404);
  });

  it("a whole-school event: every family and the staff are told, not whoever added it", async () => {
    const r = await add({ ...sports, details: "Wear your house T-shirt.", notify: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.item).toMatchObject({
      kind: "event",
      title: "Annual sports day",
      appliesTo: "Whole school",
      startsAt: "09:00",
      endsAt: "13:00",
      editable: true,
    });
    expect(r.body.told).toBe(4); // two families, the teacher, the front office
    const [m] = await inbox(w.people.parent.phone!);
    expect(m).toMatchObject({
      title: `Annual sports day on ${dayRange(day(10), day(10))}`,
      body: "9:00 am to 1:00 pm, at the sports ground. Wear your house T-shirt.",
      data: { eventId: r.body.item.id, on: day(10), studentId: students["Aarav Gupta"] },
    });
    expect((await inbox(w.people.teacherA.phone!)).length).toBe(1);
    expect((await inbox(w.people.adminA.phone!)).length).toBe(0);
  });

  it("a meeting for some classes reaches only their families and teachers", async () => {
    const r = await add({
      kind: "ptm",
      title: "Parent-teacher meeting",
      startsOn: day(12),
      endsOn: day(12),
      startsAt: "10:00",
      audience: "classes",
      classIds: [classes["Class 6"]],
      details: "Meet the class teacher.",
      notify: true,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.item).toMatchObject({ appliesTo: "Class 6", endsAt: null });
    expect(r.body.told).toBe(2); // Aarav's father and his class teacher
    expect((await inbox(w.people.parent.phone!)).at(-1)).toMatchObject({ body: "From 10:00 am. Meet the class teacher." });
    expect((await inbox(ishaanParent)).length).toBe(1); // the sports day only
    expect((await inbox(officePhone)).length).toBe(1);
  });

  it("a staff meeting stays off families' calendars", async () => {
    const r = await add({
      kind: "event",
      title: "Staff meeting",
      startsOn: day(5),
      endsOn: day(5),
      startsAt: "14:30",
      endsAt: "15:30",
      audience: "staff",
      notify: true,
    });
    expect(r.status).toBe(201);
    expect(r.body.item.appliesTo).toBe("Staff only");
    expect(r.body.told).toBe(2); // the teacher and the front office
    expect((await inbox(w.people.parent.phone!)).map((m) => m.title)).not.toContain(expect.stringContaining("Staff meeting"));
  });

  it("nobody is told about a day that has passed, or when the box isn't ticked", async () => {
    const past = await add({ kind: "event", title: "Book week", startsOn: day(-2), endsOn: day(-2), notify: true });
    expect(past.status).toBe(201);
    expect(past.body.told).toBe(0);
    const quiet = await add({
      kind: "event",
      title: "Inter-house quiz",
      startsOn: day(6),
      endsOn: day(6),
      audience: "classes",
      classIds: [classes["Class 7"]],
    });
    expect(quiet.body.told).toBe(0);
  });
});

describe("one calendar", () => {
  beforeAll(async () => {
    // a holiday for Class 7 alone, a class test for 6 A, and a published date sheet for both classes
    expect(
      (
        await api
          .post("/api/v2/calendar/holidays")
          .set(auth(admin))
          .send({ title: "Class 7 trip", startsOn: day(3), endsOn: day(4), classIds: [classes["Class 7"]] })
      ).status,
    ).toBe(201);
    const t = await api
      .post("/api/v2/tests")
      .set(auth(teacher))
      .send({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, name: "Unit test 3", date: day(7), maxMarks: 25, syllabus: "Fractions" });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const exam = (await api.post("/api/v2/exams").set(auth(admin)).send({ name: "Half-yearly", weight: 30 })).body.id;
    for (const [k, subject] of [
      ["Class 6", "English"],
      ["Class 7", "Mathematics"],
    ] as const) {
      const p = await api
        .put(`/api/v2/exams/${exam}/classes/${classes[k]}/papers`)
        .set(auth(admin))
        .send({ papers: [{ subjectId: subjects[subject], date: day(8), startsAt: "09:00", endsAt: "12:00", maxMarks: 80 }] });
      expect(p.status, JSON.stringify(p.body)).toBe(200);
    }
    expect((await api.post(`/api/v2/exams/${exam}/datesheet/send`).set(auth(admin))).status).toBe(201);
  });

  it("the admin sees everything in day order, with what each is for", async () => {
    const r = await calendar(admin);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ scope: "all", can: { events: true, holidays: true } });
    expect(r.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 6", "Class 7"]);
    const rows = r.body.items.map((i: { kind: string; title: string; appliesTo: string }) => [i.kind, i.title, i.appliesTo]);
    expect(rows).toEqual([
      ["event", "Book week", "Whole school"],
      ["holiday", "Class 7 trip", "Class 7"],
      ["event", "Staff meeting", "Staff only"],
      ["event", "Inter-house quiz", "Class 7"],
      ["test", "Mathematics: Unit test 3", "6 A"],
      ["exam", "Half-yearly", "Class 6, Class 7"],
      ["event", "Annual sports day", "Whole school"],
      ["ptm", "Parent-teacher meeting", "Class 6"],
    ]);
    const exam = r.body.items.find((i: { kind: string }) => i.kind === "exam");
    expect(exam).toMatchObject({ startsAt: "09:00", endsAt: "12:00", details: "Class 6: English\nClass 7: Mathematics", editable: false });
    expect(r.body.items.find((i: { kind: string }) => i.kind === "holiday").editable).toBe(true);
  });

  it("one class's calendar is what its families see: no staff meeting, no other class's days", async () => {
    const six = await calendar(admin, { classId: classes["Class 6"] });
    expect(titles(six)).toEqual(["Book week", "Mathematics: Unit test 3", "Half-yearly: English", "Annual sports day", "Parent-teacher meeting"]);
    const seven = await calendar(admin, { classId: classes["Class 7"] });
    expect(titles(seven)).toEqual(["Book week", "Class 7 trip", "Inter-house quiz", "Half-yearly: Mathematics", "Annual sports day"]);
  });

  it("a teacher sees their own classes and the school's events, and changes nothing", async () => {
    const r = await calendar(teacher);
    expect(r.body).toMatchObject({ scope: "mine", can: { events: false, holidays: false } });
    expect(r.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 6"]);
    expect(titles(r)).toEqual([
      "Book week",
      "Staff meeting",
      "Mathematics: Unit test 3",
      "Half-yearly: English",
      "Annual sports day",
      "Parent-teacher meeting",
    ]);
    expect(r.body.items.every((i: { editable: boolean }) => !i.editable)).toBe(true);
    expect((await calendar(teacher, { classId: classes["Class 7"] })).status).toBe(404);
  });

  it("the front office reads the whole school but changes nothing", async () => {
    const r = await calendar(office);
    expect(r.body.scope).toBe("all");
    expect(r.body.items.length).toBe(8);
    expect(r.body.items.every((i: { editable: boolean }) => !i.editable)).toBe(true);
  });

  it("a family sees their own child's class", async () => {
    const a = await mine(parent);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.student).toMatchObject({ name: "Aarav Gupta", section: "6 A" });
    expect(titles(a)).toEqual(["Book week", "Mathematics: Unit test 3", "Half-yearly: English", "Annual sports day", "Parent-teacher meeting"]);
    expect(a.body.items.find((i: { kind: string }) => i.kind === "test")).toMatchObject({ details: "Fractions", by: expect.any(String) });
    const b = await mine(otherParent);
    expect(titles(b)).toEqual(["Book week", "Class 7 trip", "Inter-house quiz", "Half-yearly: Mathematics", "Annual sports day"]);
    expect((await mine(otherParent, { studentId: students["Aarav Gupta"] })).status).toBe(404);
    expect((await mine(teacher)).status).toBe(404);
  });

  it("asks for at most three months", async () => {
    expect((await calendar(admin, { from: day(0), to: day(120) })).status).toBe(422);
    expect((await calendar(admin, { from: day(5), to: day(1) })).status).toBe(422);
  });
});

describe("changing and calling off", () => {
  it("moving an event tells its people it moved; new details say so; an unticked box tells nobody", async () => {
    const list = await calendar(admin);
    const ev = list.body.items.find((i: { title: string }) => i.title === "Annual sports day");
    const body = {
      kind: "event",
      title: ev.title,
      startsOn: day(11),
      endsOn: day(11),
      startsAt: "09:00",
      endsAt: "13:00",
      place: ev.place,
      audience: "school",
    };
    const moved = await api
      .patch(`/api/v2/calendar/events/${ev.id}`)
      .set(auth(admin))
      .send({ ...body, notify: true });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.told).toBe(4);
    expect((await inbox(w.people.parent.phone!)).at(-1)!.title).toBe(`Annual sports day moved to ${dayRange(day(11), day(11))}`);
    const details = await api
      .patch(`/api/v2/calendar/events/${ev.id}`)
      .set(auth(admin))
      .send({ ...body, details: "Lunch is served.", notify: true });
    expect((await inbox(w.people.parent.phone!)).at(-1)!.title).toBe(`Annual sports day on ${dayRange(day(11), day(11))}: details changed`);
    expect(details.body.item.details).toBe("Lunch is served.");
    // only the time changes: "new time", with the new time in the message
    await api
      .patch(`/api/v2/calendar/events/${ev.id}`)
      .set(auth(admin))
      .send({ ...body, details: "Lunch is served.", startsAt: "10:00", notify: true });
    const retimed = (await inbox(w.people.parent.phone!)).at(-1)!;
    expect(retimed.title).toBe(`Annual sports day on ${dayRange(day(11), day(11))}: new time`);
    expect(retimed.body).toMatch(/^10:00 am to 1:00 pm, at the sports ground\./);
    const before = (await inbox(w.people.parent.phone!)).length;
    const quiet = await api
      .patch(`/api/v2/calendar/events/${ev.id}`)
      .set(auth(admin))
      .send({ ...body, title: "Sports day" });
    expect(quiet.body).toMatchObject({ told: 0, item: { title: "Sports day" } });
    expect((await inbox(w.people.parent.phone!)).length).toBe(before);
    expect((await api.patch(`/api/v2/calendar/events/${ev.id}`).set(auth(teacher)).send(body)).status).toBe(403);
  });

  it("calling one off tells its families; it is gone after", async () => {
    const list = await calendar(admin);
    const ptm = list.body.items.find((i: { kind: string }) => i.kind === "ptm");
    const r = await api.delete(`/api/v2/calendar/events/${ptm.id}`).query({ notify: "true" }).set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ id: ptm.id, told: 2 });
    expect((await inbox(w.people.parent.phone!)).at(-1)).toMatchObject({
      title: `Parent-teacher meeting on ${dayRange(day(12), day(12))} is called off`,
      body: "The school has called it off.",
    });
    expect((await api.delete(`/api/v2/calendar/events/${ptm.id}`).set(auth(admin))).status).toBe(404);
    expect((await api.delete(`/api/v2/calendar/events/not-an-id`).set(auth(admin))).status).toBe(404);
    expect(titles(await mine(parent))).not.toContain("Parent-teacher meeting");
  });

  it("the audit log keeps who added, changed and called off what", async () => {
    const created = await audits("calendar.event.create");
    expect(created.find((a) => a.subject === "Annual sports day")!.after).toMatchObject({
      kind: "event",
      from: day(10),
      time: "9:00 am to 1:00 pm",
      place: "the sports ground",
      for: "Whole school",
      told: 4,
    });
    const updated = await audits("calendar.event.update");
    expect(updated[0]).toMatchObject({ before: { from: day(10), to: day(10) }, after: { from: day(11), to: day(11), told: 4 } });
    expect(updated.at(-1)).toMatchObject({ subject: "Sports day", before: { title: "Annual sports day" }, after: { title: "Sports day", told: 0 } });
    const removed = await audits("calendar.event.remove");
    expect(removed).toEqual([
      expect.objectContaining({ subject: "Parent-teacher meeting", before: expect.objectContaining({ kind: "ptm", for: "Class 6" }), after: { told: 2 } }),
    ]);
  });
});
