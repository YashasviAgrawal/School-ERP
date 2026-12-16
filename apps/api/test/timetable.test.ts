import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { STANDARD_BELLS, todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let student: string;
let parent: string;
let adminB: string;
const cls: Record<string, string> = {};
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
let senior: string;
let junior: string;
let aarav: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const year = () => {
  const t = todayIn();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31`, y };
};

/** The junior wing: Monday to Friday, 40-minute periods from 8:00 with no assembly. */
const JUNIOR = [
  { kind: "period", starts: "08:00", ends: "08:40" },
  { kind: "period", starts: "08:40", ends: "09:20" },
  { kind: "period", starts: "09:20", ends: "10:00" },
  { kind: "break", label: "Break", starts: "10:00", ends: "10:20" },
  { kind: "period", starts: "10:20", ends: "11:00" },
  { kind: "period", starts: "11:00", ends: "11:40" },
];

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: "Test@1234", client: "app" })).body.tokens
    ?.accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 1", "Class 6"], sections: ["A", "B"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) {
    cls[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  for (const sub of s.body.subjects) subjects[sub.name] = sub.id;

  // Aarav (6 A), the world's parent's child and the world's student sign-in
  const a = await api
    .post("/api/v2/students")
    .set(auth(admin))
    .send({
      name: "Aarav Gupta",
      admissionNo: w.admissionNo,
      sectionId: sections["6 A"],
      guardians: [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }],
    });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  aarav = a.body.id;
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.body.admissionNo } }),
  );
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const phone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("wings and bell timings", () => {
  it("are made with their periods, days and classes, and refuse rows that overlap", async () => {
    const empty = await api.get("/api/v2/timetable/bells").set(auth(admin));
    expect(empty.status).toBe(200);
    expect(empty.body.schedules).toEqual([]);
    expect(empty.body.unassigned.map((k: { name: string }) => k.name)).toEqual(["Class 1", "Class 6"]);

    const overlap = await api
      .post("/api/v2/timetable/bells")
      .set(auth(admin))
      .send({
        name: "Senior",
        days: [1, 2, 3, 4, 5, 6],
        rows: [
          { kind: "period", starts: "08:00", ends: "08:45" },
          { kind: "period", starts: "08:40", ends: "09:20" },
        ],
      });
    expect(overlap.status).toBe(422);

    const made = await api
      .post("/api/v2/timetable/bells")
      .set(auth(admin))
      .send({ name: "Senior", days: [6, 1, 2, 3, 4, 5], rows: STANDARD_BELLS, classIds: [cls["Class 6"]] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const s = made.body.schedules[0];
    senior = s.id;
    expect(s).toMatchObject({ name: "Senior", days: [1, 2, 3, 4, 5, 6], periods: 8, classes: [{ name: "Class 6" }] });
    expect(s.rows[0]).toEqual({ kind: "assembly", periodNo: null, label: "Assembly", starts: "07:50", ends: "08:10" });
    expect(s.rows[1]).toEqual({ kind: "period", periodNo: 1, label: null, starts: "08:10", ends: "08:50" });
    expect(made.body.unassigned.map((k: { name: string }) => k.name)).toEqual(["Class 1"]);

    const j = await api
      .post("/api/v2/timetable/bells")
      .set(auth(admin))
      .send({ name: "Junior", days: [1, 2, 3, 4, 5], rows: JUNIOR, classIds: [cls["Class 1"]] });
    expect(j.status).toBe(201);
    junior = j.body.schedules.find((x: { name: string }) => x.name === "Junior").id;
    expect(j.body.unassigned).toEqual([]);

    expect(
      (
        await api
          .post("/api/v2/timetable/bells")
          .set(auth(admin))
          .send({ name: "senior", days: [1], rows: JUNIOR })
      ).status,
    ).toBe(409);
    // teachers read the timings; only the timetable builders change them
    expect((await api.get("/api/v2/timetable/bells").set(auth(teacher))).status).toBe(200);
    expect(
      (
        await api
          .post("/api/v2/timetable/bells")
          .set(auth(teacher))
          .send({ name: "Mine", days: [1], rows: JUNIOR })
      ).status,
    ).toBe(403);
    // School B's plan has no timetable
    expect((await api.get("/api/v2/timetable/bells").set(auth(adminB))).body.error.code).toBe("MODULE_DISABLED");
  });
});

describe("a section's week", () => {
  it("is set cell by cell; a teacher can't be in two places at the same clock time, even across wings", async () => {
    const cell = (section: string, body: object, who = admin) => api.put(`/api/v2/timetable/sections/${sections[section]}/slots`).set(auth(who)).send(body);
    const maths = await cell("6 A", { day: 1, periodNo: 1, subjectId: subjects.Mathematics, membershipId: w.m.teacherA.id });
    expect(maths.status, JSON.stringify(maths.body)).toBe(200);
    expect(maths.body.section).toMatchObject({ label: "6 A" });
    expect(maths.body.schedule.name).toBe("Senior");
    expect(maths.body.slots).toEqual([
      {
        day: 1,
        periodNo: 1,
        subject: { id: subjects.Mathematics, name: "Mathematics" },
        teacher: { membershipId: w.m.teacherA.id, name: "Teacher A" },
        label: null,
      },
    ]);
    expect(maths.body.subjects.find((x: { name: string }) => x.name === "Mathematics")).toMatchObject({ placed: 1 });

    // 6 A period 1 is 8:10–8:50; 1 A period 2 is 8:40–9:20: the same teacher can't take both
    const busy = await cell("1 A", { day: 1, periodNo: 2, subjectId: subjects.English, membershipId: w.m.teacherA.id });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe("TEACHER_BUSY");
    expect(busy.body.error.message).toBe("Teacher A is teaching 6 A then (period 1, 8:10 am–8:50 am on Monday).");
    // 1 A period 3 (9:20–10:00) is free
    expect((await cell("1 A", { day: 1, periodNo: 3, subjectId: subjects.English, membershipId: w.m.teacherA.id })).status).toBe(200);
    // a period with a label and no subject
    expect((await cell("6 A", { day: 1, periodNo: 8, label: "Library" })).body.slots).toHaveLength(2);

    expect((await cell("1 A", { day: 6, periodNo: 1, label: "Games" })).body.error.message).toBe("Saturday is not a school day for 1 A.");
    expect((await cell("1 A", { day: 1, periodNo: 6, label: "Games" })).body.error.message).toBe("Junior has no period 6.");
    expect((await cell("6 A", { day: 1, periodNo: 2, label: "Games" }, teacher)).status).toBe(403);

    // emptying a cell
    const cleared = await cell("6 A", { day: 1, periodNo: 8 });
    expect(cleared.body.slots).toHaveLength(1);
    await cell("6 A", { day: 1, periodNo: 8, label: "Library" });

    const audit = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: { startsWith: "timetable." } }, orderBy: { createdAt: "asc" } }),
    );
    expect(audit.map((a) => [a.action, a.subject])).toContainEqual(["timetable.set", "6 A, Monday period 1"]);
    expect(audit.map((a) => a.action)).toContain("timetable.clear");
  });

  it("copies a day to the rest of the week, skipping what would clash", async () => {
    // Teacher A takes 6 B period 1 on Tuesday, so copying 6 A's Monday to Tuesday can't give them 6 A then
    await api
      .put(`/api/v2/timetable/sections/${sections["6 B"]}/slots`)
      .set(auth(admin))
      .send({ day: 2, periodNo: 1, subjectId: subjects.Mathematics, membershipId: w.m.teacherA.id });
    const copy = await api
      .post(`/api/v2/timetable/sections/${sections["6 A"]}/copy-day`)
      .set(auth(admin))
      .send({ from: 1, to: [2, 3, 4, 5, 6] });
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    expect(copy.body.copied).toBe(9);
    expect(copy.body.skipped).toEqual(["Tuesday period 1: Teacher A is teaching 6 B then (period 1, 8:10 am–8:50 am on Tuesday)."]);
    expect(copy.body.timetable.slots).toHaveLength(11);
  });

  it("keeps a wing's changes from leaving timetable periods behind", async () => {
    const shorter = STANDARD_BELLS.slice(0, 8); // assembly and six periods
    const cut = await api
      .put(`/api/v2/timetable/bells/${senior}`)
      .set(auth(admin))
      .send({ name: "Senior", days: [1, 2, 3, 4, 5, 6], rows: shorter, classIds: [cls["Class 6"]] });
    expect(cut.status).toBe(409);
    expect(cut.body.error.message).toContain("6 A (6)");
    const noSaturday = await api
      .put(`/api/v2/timetable/bells/${senior}`)
      .set(auth(admin))
      .send({ name: "Senior", days: [1, 2, 3, 4, 5], rows: STANDARD_BELLS, classIds: [cls["Class 6"]] });
    expect(noSaturday.status).toBe(409);

    // the junior wing starting earlier: its period 3 now overlaps 6 A's period 1 for Teacher A
    const earlier = [
      { kind: "period", starts: "07:30", ends: "07:50" },
      { kind: "period", starts: "07:50", ends: "08:10" },
      { kind: "period", starts: "08:10", ends: "08:50" },
      { kind: "period", starts: "08:50", ends: "09:30" },
      { kind: "period", starts: "09:30", ends: "10:10" },
    ];
    const moved = await api
      .put(`/api/v2/timetable/bells/${junior}`)
      .set(auth(admin))
      .send({ name: "Junior", days: [1, 2, 3, 4, 5], rows: earlier, classIds: [cls["Class 1"]] });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const clashes = await api.get("/api/v2/timetable/clashes").set(auth(admin));
    expect(clashes.body).toEqual([
      {
        teacher: "Teacher A",
        day: 1,
        message: expect.stringContaining("Teacher A has 1 A period 3 (8:10 am–8:50 am) and 6 A period 1 (8:10 am–8:50 am) on Monday"),
      },
    ]);
    // put it back
    await api
      .put(`/api/v2/timetable/bells/${junior}`)
      .set(auth(admin))
      .send({ name: "Junior", days: [1, 2, 3, 4, 5], rows: JUNIOR, classIds: [cls["Class 1"]] });
    expect((await api.get("/api/v2/timetable/clashes").set(auth(admin))).body).toEqual([]);

    // removing a wing whose classes have a timetable that won't fit the other one
    const del = await api.delete(`/api/v2/timetable/bells/${senior}`).set(auth(admin));
    expect(del.status).toBe(409);
  });
});

describe("weeks for people", () => {
  it("shows a teacher's load and week with clock times, and the app's timetable for a teacher, a student and a parent", async () => {
    const load = await api.get("/api/v2/timetable/teachers").set(auth(admin));
    expect(load.body.find((t: { name: string }) => t.name === "Teacher A")).toMatchObject({ periods: 7, sections: 3 });

    const week = await api.get(`/api/v2/timetable/teachers/${w.m.teacherA.id}`).set(auth(teacher));
    expect(week.body.periods).toBe(7);
    expect(week.body.entries[0]).toMatchObject({ day: 1, periodNo: 1, starts: "08:10", ends: "08:50", section: { label: "6 A" }, subject: "Mathematics" });
    expect(
      week.body.entries
        .filter((e: { day: number }) => e.day === 1)
        .map((e: { section: { label: string }; starts: string }) => `${e.section.label} ${e.starts}`),
    ).toEqual(["6 A 08:10", "1 A 09:20"]);

    const mine = await api.get("/api/v2/my/timetable").set(auth(teacher));
    expect(mine.body).toMatchObject({ kind: "teacher", title: "Teacher A", rows: [] });
    expect(mine.body.entries).toHaveLength(7);

    const kid = await api.get("/api/v2/my/timetable").set(auth(student));
    expect(kid.status, JSON.stringify(kid.body)).toBe(200);
    expect(kid.body).toMatchObject({ kind: "section", title: "6 A", days: [1, 2, 3, 4, 5, 6] });
    expect(kid.body.rows).toHaveLength(11);
    expect(kid.body.entries.find((e: { day: number; periodNo: number }) => e.day === 1 && e.periodNo === 8)).toMatchObject({
      label: "Library",
      starts: "13:35",
    });

    const dad = await api.get(`/api/v2/my/timetable?studentId=${aarav}`).set(auth(parent));
    expect(dad.body.title).toBe("6 A");
    expect((await api.get("/api/v2/my/timetable").set(auth(parent))).body.title).toBe("6 A");
    // a child who isn't theirs
    const other = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name: "Not Theirs", sectionId: sections["6 B"], guardians: [{ name: "Other Parent", phone: "9876500777", relation: "mother" }] });
    expect((await api.get(`/api/v2/my/timetable?studentId=${other.body.id}`).set(auth(parent))).status).toBe(404);
    await w.db.platform((tx) => tx.user.deleteMany({ where: { phone: "+919876500777" } }));
    // School B's plan has no timetable
    expect((await api.get("/api/v2/my/timetable").set(auth(adminB))).body.error.code).toBe("MODULE_DISABLED");
  });
});

describe("holidays", () => {
  it("are kept within the year, for the whole school or some classes, and audited", async () => {
    const { from, to, y } = year();
    const add = (body: object, who = admin) => api.post("/api/v2/calendar/holidays").set(auth(who)).send(body);
    expect((await add({ title: "Too early", startsOn: `${y}-03-30`, endsOn: `${y}-04-02` })).status).toBe(422);
    expect((await add({ title: "Backwards", startsOn: `${y}-12-10`, endsOn: `${y}-12-09` })).status).toBe(422);
    expect((await add({ title: "Diwali", startsOn: `${y}-11-08`, endsOn: `${y}-11-08` }, teacher)).status).toBe(403);

    const winter = await add({ title: "Winter break", startsOn: `${y}-12-25`, endsOn: `${y + 1}-01-01` });
    expect(winter.status, JSON.stringify(winter.body)).toBe(201);
    expect(winter.body).toMatchObject({ startsOn: from, endsOn: to });
    expect(winter.body.items[0]).toMatchObject({ title: "Winter break", days: 8, classIds: [], appliesTo: "Whole school" });

    const trip = await add({ title: "Class 6 trip", startsOn: `${y}-11-20`, endsOn: `${y}-11-20`, classIds: [cls["Class 6"]] });
    const t = trip.body.items.find((h: { title: string }) => h.title === "Class 6 trip");
    expect(t).toMatchObject({ appliesTo: "Class 6", days: 1 });
    expect(trip.body.items.map((h: { title: string }) => h.title)).toEqual(["Class 6 trip", "Winter break"]);

    const moved = await api
      .patch(`/api/v2/calendar/holidays/${t.id}`)
      .set(auth(admin))
      .send({ title: "Class 6 trip", startsOn: `${y}-11-21`, endsOn: `${y}-11-21`, classIds: [cls["Class 6"], cls["Class 1"]] });
    expect(moved.body.items.find((h: { id: string }) => h.id === t.id)).toMatchObject({ startsOn: `${y}-11-21`, appliesTo: "Class 1, Class 6" });

    // everyone in the school can read them
    expect((await api.get("/api/v2/calendar/holidays").set(auth(parent))).body.items).toHaveLength(2);
    const gone = await api.delete(`/api/v2/calendar/holidays/${t.id}`).set(auth(admin));
    expect(gone.body.items).toHaveLength(1);

    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findMany({ where: { schoolId: w.A.id, entity: "holiday" }, orderBy: { createdAt: "asc" } }));
    expect(audit.map((a) => a.action)).toEqual(["holiday.create", "holiday.create", "holiday.update", "holiday.delete"]);
  });
});
