import type { INestApplication } from "@nestjs/common";
import { dayOfWeek, todayIn } from "@erp/contracts";
import { createDb, hashPassword } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { PASSWORD, client, signIn, world, type World } from "./world";

// Cover for an absent teacher: who is away on a day, who takes each of their
// periods and their class's register, what the colleagues are told, and what
// the cover lets them do (log the lesson, mark the register) for that day.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacherA: string;
const tok: Record<string, string> = {};
const ids: Record<string, string> = {};
const users: string[] = [];
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
let absenceA = "";

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const tomorrow = () => addDays(today(), 1);
const shortDay = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const inbox = (userId: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, userId, data: { path: ["coverDate"], not: "null" } },
      orderBy: { createdAt: "desc" },
      select: { title: true, body: true, urgent: true, data: true },
    }),
  );
const userOf = (name: string) => (name === "Teacher A" ? w.people.teacherA.id : users[["Teacher B", "Teacher C", "Teacher D"].indexOf(name)]!);

type Slot = {
  periodNo: number;
  section: { label: string };
  subject: string | null;
  cover: { name: string } | null;
  problem: string | null;
  options: { name: string; why: string | null; load: number }[];
};
type Away = { id: string; teacher: { name: string }; reason: string | null; slots: Slot[]; covered: number; total: number };
const slotOf = (a: Away, label: string, periodNo: number) => a.slots.find((s) => s.section.label === label && s.periodNo === periodNo)!;
const day = (date = today(), who = admin) => api.get("/api/v2/cover").query({ date }).set(auth(who));

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacherA = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  ids["Teacher A"] = w.m.teacherA.id;

  // three more teachers: B teaches 6 A English, C nothing yet, D maths in 7 B
  const hash = await hashPassword(PASSWORD);
  for (const [i, name] of ["Teacher B", "Teacher C", "Teacher D"].entries()) {
    const phone = `+9177${String((Date.now() + i) % 100_000_000).padStart(8, "0")}`;
    const u = await w.db.platform((tx) => tx.user.create({ data: { name, phone, passwordHash: hash } }));
    users.push(u.id);
    ids[name] = (await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.teacher } }))).id;
    tok[name] = (await signIn(app, phone)).accessToken;
  }

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A", "B"], subjects: ["English", "Mathematics", "Science"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const classes: Record<string, string> = {};
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  for (const x of s.body.subjects) subjects[x.name] = x.id;

  // every day is a school day here, with three periods
  const rows = [
    { kind: "period", starts: "08:00", ends: "08:40" },
    { kind: "period", starts: "08:40", ends: "09:20" },
    { kind: "period", starts: "09:20", ends: "10:00" },
  ];
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Everyone", days: [1, 2, 3, 4, 5, 6, 7], rows, classIds: [classes["Class 6"], classes["Class 7"]] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);

  const put = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: ids["Teacher A"] })).status).toBe(200);
  // today and tomorrow alike: A has 6 A maths (1) and 7 A maths (2); B 6 A English (2) and 6 B English (3); D 7 B maths (2)
  for (const d of [today(), tomorrow()]) {
    const slot = (section: string, body: object) => put(`/api/v2/timetable/sections/${sections[section]}/slots`, { day: dayOfWeek(d), ...body });
    for (const [section, periodNo, subject, who] of [
      ["6 A", 1, "Mathematics", "Teacher A"],
      ["7 A", 2, "Mathematics", "Teacher A"],
      ["6 A", 2, "English", "Teacher B"],
      ["6 B", 3, "English", "Teacher B"],
      ["7 B", 2, "Mathematics", "Teacher D"],
    ] as const) {
      const r = await slot(section, { periodNo, subjectId: subjects[subject], membershipId: ids[who] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
  }
});

afterAll(async () => {
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) => tx.user.deleteMany({ where: { id: { in: users } } }));
  await db.disconnect();
  await app?.close();
});

describe("the day", () => {
  it("lists the teachers who can be marked away, with their periods; only the office sees it", async () => {
    const r = await day();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ date: today(), closed: null, canEdit: true, away: [], totals: { away: 0, slots: 0, covered: 0 } });
    expect(r.body.staff).toEqual([
      { membershipId: ids["Teacher A"], name: "Teacher A", periods: 2, classTeacherOf: "6 A" },
      { membershipId: ids["Teacher B"], name: "Teacher B", periods: 2, classTeacherOf: null },
      { membershipId: ids["Teacher C"], name: "Teacher C", periods: 0, classTeacherOf: null },
      { membershipId: ids["Teacher D"], name: "Teacher D", periods: 1, classTeacherOf: null },
    ]);
    expect((await day(today(), teacherA)).status).toBe(403);
    expect((await day("2026-02-30")).status).toBe(422);
  });
});

describe("marking a teacher away", () => {
  it("gives each period and the register to the best free colleague, and tells them", async () => {
    const r = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: ids["Teacher A"], reason: "Unwell" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    absenceA = r.body.away.id;
    const a: Away = r.body.away;
    expect(a).toMatchObject({ teacher: { name: "Teacher A" }, reason: "Unwell", covered: 3, total: 3 });
    // the register first, then the periods in time order
    expect(a.slots.map((s) => [s.periodNo, s.section.label, s.cover?.name])).toEqual([
      [0, "6 A", "Teacher B"],
      [1, "6 A", "Teacher B"],
      [2, "7 A", "Teacher C"],
    ]);
    // who teaches the section, then the subject, then anyone free; the lightest day first
    expect(slotOf(a, "6 A", 1).options.map((o) => [o.name, o.why])).toEqual([
      ["Teacher B", "Teaches 6 A"],
      ["Teacher D", "Teaches Mathematics"],
      ["Teacher C", null],
    ]);
    // at period 2 B has 6 A English and D 7 B maths: only C is free
    expect(slotOf(a, "7 A", 2).options.map((o) => o.name)).toEqual(["Teacher C"]);
    expect(r.body.told).toBe(2);

    const [b] = await inbox(userOf("Teacher B"));
    expect(b).toMatchObject({
      title: "Cover today: the 6 A register and 1 period",
      body: "For Teacher A: the 6 A register; period 1, 8:00 am to 8:40 am, 6 A Mathematics.",
      urgent: true,
      data: { coverDate: today() },
    });
    const [c] = await inbox(userOf("Teacher C"));
    expect(c).toMatchObject({ title: "Cover today: 7 A Mathematics", body: "For Teacher A: period 2, 8:40 am to 9:20 am, 7 A Mathematics." });

    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "timetable.cover.away" }, orderBy: { createdAt: "desc" } }),
    );
    expect(log).toMatchObject({ subject: `Teacher A, ${shortDay(today())}`, after: { reason: "Unwell", covered: "3 of 3", told: 2 } });
  });

  it("refuses twice, a day gone by, a holiday and someone who doesn't teach", async () => {
    const twice = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: ids["Teacher A"] });
    expect(twice.status).toBe(409);
    expect(twice.body.error.message).toBe(`Teacher A is already marked away on ${shortDay(today())}.`);
    const past = await api
      .post("/api/v2/cover/absences")
      .set(auth(admin))
      .send({ date: addDays(today(), -1), membershipId: ids["Teacher C"] });
    expect(past.status).toBe(422);
    expect(past.body.error.message).toBe(`${shortDay(addDays(today(), -1))} has passed: its cover can't be changed now.`);
    const later = addDays(today(), 5);
    const h = await api.post("/api/v2/calendar/holidays").set(auth(admin)).send({ title: "Founders' day", startsOn: later, endsOn: later });
    expect(h.status, JSON.stringify(h.body)).toBe(201);
    const closed = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: later, membershipId: ids["Teacher C"] });
    expect(closed.status).toBe(422);
    expect(closed.body.error.message).toBe(`No cover is needed on ${shortDay(later)}: Founders' day.`);
    expect((await day(later)).body).toMatchObject({ closed: "Founders' day", canEdit: false });
    // the school admin teaches nothing; a made-up id is nobody
    expect((await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: w.m.adminA.id })).status).toBe(404);
    expect((await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: w.m.adminB.id })).status).toBe(404);
    expect((await api.post("/api/v2/cover/absences").set(auth(teacherA)).send({ date: today(), membershipId: ids["Teacher C"] })).status).toBe(403);
    expect(
      (
        await api
          .post("/api/v2/cover/absences")
          .set(auth(admin))
          .send({ date: today(), membershipId: ids["Teacher C"], reason: "x".repeat(81) })
      ).status,
    ).toBe(422);
  });
});

describe("what the cover lets a colleague do", () => {
  it("shows the periods on their Today and lets them log the lesson and mark the register", async () => {
    const b = tok["Teacher B"]!;
    const mine = await api.get("/api/v2/my/timetable").set(auth(b));
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.covers).toEqual([
      { periodNo: 0, starts: null, ends: null, section: { id: sections["6 A"], label: "6 A" }, subject: null, label: null, for: "Teacher A" },
      { periodNo: 1, starts: "08:00", ends: "08:40", section: { id: sections["6 A"], label: "6 A" }, subject: "Mathematics", label: null, for: "Teacher A" },
    ]);
    expect(mine.body.awayToday).toBeNull();

    const log = await api.get("/api/v2/daily-log/mine").set(auth(b));
    const p1 = log.body.periods.find((p: { section: { label: string }; periodNo: number }) => p.section.label === "6 A" && p.periodNo === 1);
    expect(p1).toMatchObject({ teacher: "Teacher A", cover: { teacher: "Teacher B", mine: true }, canLog: true });

    const lesson = (who: string) =>
      api
        .post("/api/v2/daily-log")
        .set(auth(who))
        .send({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, date: today(), periodNo: 1, topics: [], notes: "Revised fractions." });
    // C isn't covering this one
    expect((await lesson(tok["Teacher C"]!)).status).toBe(404);
    const done = await lesson(b);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.teacher).toBe("Teacher B");

    const registers = await api.get("/api/v2/attendance/today").set(auth(b));
    expect(registers.body.sections.find((x: { section: { label: string } }) => x.section.label === "6 A")).toMatchObject({ canMark: true });
    expect((await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/${today()}`).set(auth(b))).body.canEdit).toBe(true);
    // C covers no register
    expect((await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/${today()}`).set(auth(tok["Teacher C"]!))).status).toBe(404);

    // the teacher away sees how their day is covered; the principal's review puts the period with B
    const away = await api.get("/api/v2/my/timetable").set(auth(teacherA));
    expect(away.body.awayToday).toEqual({ reason: "Unwell", covered: 2, periods: 2 });
    const review = await api.get("/api/v2/daily-log/review").set(auth(admin));
    const byB = review.body.teachers.find((t: { name: string }) => t.name === "Teacher B");
    expect(byB).toMatchObject({ membershipId: ids["Teacher B"], logged: 1 });
  });
});

describe("changing the cover", () => {
  it("checks the colleague is free then, and tells who gains and who loses a period", async () => {
    const save = (covers: object[], tell = true) => api.put(`/api/v2/cover/absences/${absenceA}`).set(auth(admin)).send({ reason: "Unwell", covers, tell });
    const busy = await save([{ sectionId: sections["7 A"], periodNo: 2, coverId: ids["Teacher D"] }]);
    expect(busy.status).toBe(422);
    expect(busy.body.error.message).toBe("Period 2 in 7 A: Teacher D teaches 7 B Mathematics then.");
    const self = await save([{ sectionId: sections["6 A"], periodNo: 1, coverId: ids["Teacher A"] }]);
    expect(self.body.error.message).toBe("Period 1 in 6 A: Teacher A is the one away.");
    const notHers = await save([{ sectionId: sections["6 B"], periodNo: 3, coverId: ids["Teacher C"] }]);
    expect(notHers.body.error.message).toBe(`That isn't one of Teacher A's periods on ${shortDay(today())}.`);
    expect((await save([{ sectionId: "0196a8f0-0000-7000-8000-000000000000", periodNo: 1, coverId: ids["Teacher C"] }])).status).toBe(404);
    expect((await save([{ sectionId: sections["6 A"], periodNo: 1, coverId: w.m.adminB.id }])).status).toBe(404);

    // D takes 6 A maths from B; 7 A is left without cover for now
    const r = await save([
      { sectionId: sections["6 A"], periodNo: 0, coverId: ids["Teacher B"] },
      { sectionId: sections["6 A"], periodNo: 1, coverId: ids["Teacher D"] },
      { sectionId: sections["7 A"], periodNo: 2, coverId: null },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.away).toMatchObject({ covered: 2, total: 3 });
    expect(slotOf(r.body.away, "7 A", 2).cover).toBeNull();
    expect(r.body.told).toBe(3);
    const [d] = await inbox(userOf("Teacher D"));
    expect(d).toMatchObject({ title: "Cover today: 6 A Mathematics", body: "For Teacher A: period 1, 8:00 am to 8:40 am, 6 A Mathematics." });
    const [b] = await inbox(userOf("Teacher B"));
    expect(b).toMatchObject({ title: "No cover today: 6 A Mathematics", body: "No longer yours: period 1, 8:00 am to 8:40 am, 6 A Mathematics." });
    const [c] = await inbox(userOf("Teacher C"));
    expect(c).toMatchObject({ title: "No cover today: 7 A Mathematics" });

    // B keeps the register but can no longer log the maths lesson; D can
    const p1 = (await api.get("/api/v2/daily-log/mine").set(auth(tok["Teacher B"]!))).body.periods.find(
      (p: { section: { label: string }; periodNo: number }) => p.section.label === "6 A" && p.periodNo === 1,
    );
    expect(p1).toBeUndefined();
    const forD = (await api.get("/api/v2/daily-log/mine").set(auth(tok["Teacher D"]!))).body.periods.map(
      (p: { section: { label: string }; periodNo: number }) => [p.section.label, p.periodNo],
    );
    expect(forD).toEqual([
      ["6 A", 1],
      ["7 B", 2],
    ]);
  });

  it("drops what a colleague was covering when they are marked away themselves", async () => {
    // C takes 7 A again, then is away too: nobody else is free at period 2, so it goes back to the office
    expect(
      (
        await api
          .put(`/api/v2/cover/absences/${absenceA}`)
          .set(auth(admin))
          .send({
            covers: [
              { sectionId: sections["6 A"], periodNo: 0, coverId: ids["Teacher B"] },
              { sectionId: sections["6 A"], periodNo: 1, coverId: ids["Teacher D"] },
              { sectionId: sections["7 A"], periodNo: 2, coverId: ids["Teacher C"] },
            ],
            tell: false,
          })
      ).status,
    ).toBe(200);
    const r = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: ids["Teacher C"], reason: "Training" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.away).toMatchObject({ teacher: { name: "Teacher C" }, slots: [], total: 0 });
    const v = await day();
    expect(v.body.totals).toEqual({ away: 2, slots: 3, covered: 2 });
    const a = v.body.away.find((x: Away) => x.teacher.name === "Teacher A");
    expect(slotOf(a, "7 A", 2)).toMatchObject({ cover: null, options: [] });
    // the staff to mark away leave out those already away
    expect(v.body.staff.map((s: { name: string }) => s.name)).toEqual(["Teacher B", "Teacher D"]);
    await api.delete(`/api/v2/cover/absences/${r.body.away.id}`).query({ tell: "false" }).set(auth(admin));
  });

  it("calling it off tells the colleagues, and the register goes back to its class teacher", async () => {
    const r = await api.delete(`/api/v2/cover/absences/${absenceA}`).set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ ok: true, told: 2 });
    const [d] = await inbox(userOf("Teacher D"));
    expect(d).toMatchObject({
      title: "No cover today: 6 A Mathematics",
      body: "Teacher A is in after all. No longer yours: period 1, 8:00 am to 8:40 am, 6 A Mathematics.",
    });
    const registers = await api.get("/api/v2/attendance/today").set(auth(tok["Teacher B"]!));
    // B has no class of their own: the 6 A register is no longer among theirs
    expect(registers.body.sections.find((x: { section: { label: string } }) => x.section.label === "6 A")).toBeUndefined();
    expect((await api.get("/api/v2/my/timetable").set(auth(tok["Teacher B"]!))).body.covers).toEqual([]);
    expect((await api.delete(`/api/v2/cover/absences/${absenceA}`).set(auth(admin))).status).toBe(404);
    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "timetable.cover.remove" }, orderBy: { createdAt: "desc" } }),
    );
    expect(log).toMatchObject({ subject: `Teacher A, ${shortDay(today())}`, before: { reason: "Unwell", covered: 2 }, after: { told: 2 } });
  });

  it("arranged a day ahead: nobody is told until the cover is set, and the message says tomorrow", async () => {
    const r = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: tomorrow(), membershipId: ids["Teacher A"], fill: false });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ away: { covered: 0, total: 3 }, told: 0 });
    const s = await api
      .put(`/api/v2/cover/absences/${r.body.away.id}`)
      .set(auth(admin))
      .send({ covers: [{ sectionId: sections["6 A"], periodNo: 1, coverId: ids["Teacher C"] }] });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body.away.reason).toBeNull();
    const [c] = await inbox(userOf("Teacher C"));
    expect(c).toMatchObject({ title: "Cover tomorrow: 6 A Mathematics", urgent: false, data: { coverDate: tomorrow() } });
    // tomorrow's cover gives nothing today
    expect((await api.get("/api/v2/my/timetable").set(auth(tok["Teacher C"]!))).body.covers).toEqual([]);
  });
});
