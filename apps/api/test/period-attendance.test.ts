import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { dayOfWeek, todayIn } from "@erp/contracts";
import { createDb, hashPassword } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PeriodsService } from "../src/attendance/periods.service";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { PASSWORD, client, signIn, world, type World } from "./world";

// Attendance every period, for the classes the school chooses: the roll
// starts from the morning register, each period's teacher (or the colleague
// covering it) takes it, a child there in the morning but not in a period is
// "missed" and the parents hear of it once, and past days are corrections.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacherA: string;
let parent: string;
const tok: Record<string, string> = {};
const ids: Record<string, string> = {};
const users: string[] = [];
const sections: Record<string, string> = {};
const classes: Record<string, string> = {};
const subjects: Record<string, string> = {};
const kids: Record<string, string> = {};

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const yesterday = () => addDays(today(), -1);
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return `${y}-04-01`;
};
const base = (section: string, date: string) => `/api/v2/attendance/sections/${sections[section]}/${date}`;
const grid = (section: string, date = today(), who = admin) => api.get(`${base(section, date)}/periods`).set(auth(who));
const roll = (section: string, no: number | string, date = today(), who = admin) => api.get(`${base(section, date)}/periods/${no}`).set(auth(who));
const take = (section: string, no: number, marks: object[], who = admin, date = today()) =>
  api
    .put(`${base(section, date)}/periods/${no}`)
    .set(auth(who))
    .send({ marks });
type Student = { name: string; morning: string | null; status: string | null; start: string; alerted: boolean };
const kid = (body: { students: Student[] }, name: string) => body.students.find((s) => s.name === name)!;
const inbox = async () => (await api.get("/api/v2/notifications").set(auth(parent))).body.items as { title: string; body: string; data: object }[];
const settle = (minutes: number) =>
  w.db.school(w.A.id, (tx) =>
    tx.periodMark.updateMany({
      where: { schoolId: w.A.id, date: new Date(`${today()}T00:00:00Z`) },
      data: { markedAt: new Date(Date.now() - minutes * 60_000) },
    }),
  );
const alerts = () => app.get(PeriodsService).alertSchool(w.A.id);

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacherA = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  ids["Teacher A"] = w.m.teacherA.id;

  const hash = await hashPassword(PASSWORD);
  for (const [i, name] of ["Teacher B", "Teacher C"].entries()) {
    const phone = `+9176${String((Date.now() + i) % 100_000_000).padStart(8, "0")}`;
    const u = await w.db.platform((tx) => tx.user.create({ data: { name, phone, passwordHash: hash } }));
    users.push(u.id);
    ids[name] = (await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.teacher } }))).id;
    tok[name] = (await signIn(app, phone)).accessToken;
  }

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 9", "Class 10"], sections: ["A"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  for (const x of s.body.subjects) subjects[x.name] = x.id;
  const rows = [
    { kind: "period", starts: "08:00", ends: "08:40" },
    { kind: "period", starts: "08:40", ends: "09:20" },
    { kind: "period", starts: "09:20", ends: "10:00" },
  ];
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Senior", days: [1, 2, 3, 4, 5, 6, 7], rows, classIds: [classes["Class 9"], classes["Class 10"]] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);
  const put = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await put(`/api/v2/academics/sections/${sections["10 A"]}/class-teacher`, { membershipId: ids["Teacher A"] })).status).toBe(200);
  // today and yesterday alike: 10 A has maths with B (1) and English with C (2); period 3 is empty
  for (const d of [today(), yesterday()]) {
    for (const [section, periodNo, subject, who] of [
      ["10 A", 1, "Mathematics", "Teacher B"],
      ["10 A", 2, "English", "Teacher C"],
      ["9 A", 1, "English", "Teacher C"],
    ] as const) {
      const r = await put(`/api/v2/timetable/sections/${sections[section]}/slots`, {
        day: dayOfWeek(d),
        periodNo,
        subjectId: subjects[subject],
        membershipId: ids[who],
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
  }

  const family = [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }];
  const admit = async (name: string, section: string, guardians: object[] = []) => {
    const r = await api.post("/api/v2/students").set(auth(admin)).send({ name, sectionId: sections[section], admissionDate: year(), guardians });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    kids[name.split(" ")[0]!] = r.body.id;
  };
  await admit("Aarav Gupta", "10 A", family);
  await admit("Riya Gupta", "10 A", family);
  const other = (n: number) => [{ name: `Guardian ${n}`, phone: `75${String((Date.now() + n) % 100_000_000).padStart(8, "0")}`, relation: "guardian" }];
  await admit("Kabir Singh", "10 A", other(1));
  await admit("Ishaan Rao", "9 A", other(2));

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const phone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) =>
    tx.user.deleteMany({ where: { OR: [{ id: { in: users } }, { name: { in: ["Guardian 1", "Guardian 2"] }, phone: { startsWith: "+9175" } }] } }),
  );
  await db.disconnect();
  await app?.close();
});

describe("the class setting", () => {
  it("is off until the school turns it on for a class; turning it on is audited", async () => {
    const off = await grid("10 A");
    expect(off.status).toBe(409);
    expect(off.body.error).toMatchObject({ code: "PERIODS_OFF" });
    expect(off.body.error.message).toBe("10 A takes attendance once a day. Turn on attendance every period for Class 10 in Classes & sections first.");

    expect((await api.patch(`/api/v2/academics/classes/${classes["Class 10"]}`).set(auth(teacherA)).send({ periodAttendance: true })).status).toBe(403);
    const on = await api.patch(`/api/v2/academics/classes/${classes["Class 10"]}`).set(auth(admin)).send({ periodAttendance: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    const s = await api.get("/api/v2/academics/structure").set(auth(admin));
    const k = (name: string) => s.body.classes.find((x: { name: string }) => x.name === name);
    expect(k("Class 10").periodAttendance).toBe(true);
    expect(k("Class 9").periodAttendance).toBe(false);
    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "class.update", entityId: classes["Class 10"] } }),
    );
    expect(log).toMatchObject({ before: { periodAttendance: false }, after: { periodAttendance: true } });
    // the register says so
    expect((await api.get(base("10 A", today())).set(auth(admin))).body.section).toMatchObject({ periodAttendance: true });
    expect((await api.get(base("9 A", today())).set(auth(admin))).body.section).toMatchObject({ periodAttendance: false });
  });
});

describe("the day's periods", () => {
  it("come from the timetable, with their times and teachers, no rolls yet", async () => {
    const r = await grid("10 A");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ section: { label: "10 A" }, date: today(), state: "open" });
    expect(r.body.periods).toEqual([
      expect.objectContaining({
        periodNo: 1,
        starts: "08:00",
        ends: "08:40",
        subject: "Mathematics",
        teacher: "Teacher B",
        cover: null,
        taken: null,
        canTake: true,
      }),
      expect.objectContaining({
        periodNo: 2,
        starts: "08:40",
        ends: "09:20",
        subject: "English",
        teacher: "Teacher C",
        cover: null,
        taken: null,
        canTake: true,
      }),
    ]);
    expect(r.body.students.map((x: { name: string; periods: unknown[] }) => [x.name, x.periods])).toEqual([
      ["Aarav Gupta", [null, null]],
      ["Riya Gupta", [null, null]],
      ["Kabir Singh", [null, null]],
    ]);
  });

  it("start from the morning register: absent and on leave stay so, everyone else is there", async () => {
    const morning = await api
      .put(base("10 A", today()))
      .set(auth(teacherA))
      .send({
        marks: [
          { studentId: kids.Kabir, status: "absent" },
          { studentId: kids.Riya, status: "leave" },
        ],
      });
    expect(morning.status, JSON.stringify(morning.body)).toBe(200);
    const r = await roll("10 A", 1, today(), tok["Teacher B"]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ registerMarked: true, correcting: false, period: { periodNo: 1, subject: "Mathematics", canTake: true, taken: null } });
    expect(kid(r.body, "Aarav Gupta")).toMatchObject({ morning: "present", status: null, start: "present" });
    expect(kid(r.body, "Kabir Singh")).toMatchObject({ morning: "absent", status: null, start: "absent" });
    expect(kid(r.body, "Riya Gupta")).toMatchObject({ morning: "leave", status: null, start: "leave" });
    expect(r.body.period.counts).toEqual({ present: 1, absent: 1, late: 0, leave: 1, total: 3 });
  });

  it("are read by the period's teacher and the class teacher, taken only by the period's teacher", async () => {
    // the class teacher reads every period but takes none of them
    const a = await roll("10 A", 1, today(), teacherA);
    expect(a.status).toBe(200);
    expect(a.body.period.canTake).toBe(false);
    expect((await take("10 A", 1, [], teacherA)).status).toBe(403);
    // C takes period 2, not period 1
    expect((await roll("10 A", 2, today(), tok["Teacher C"])).body.period.canTake).toBe(true);
    expect((await roll("10 A", 1, today(), tok["Teacher C"])).status).toBe(404);
    expect((await take("10 A", 1, [], tok["Teacher C"])).status).toBe(404);
    expect((await grid("10 A", today(), tok["Teacher C"])).status).toBe(404);
    // the class teacher's grid: nothing to take
    expect((await grid("10 A", today(), teacherA)).body.periods.map((p: { canTake: boolean }) => p.canTake)).toEqual([false, false]);
  });

  it("are checked", async () => {
    expect((await roll("10 A", 3)).status).toBe(404); // no lesson then
    expect((await roll("10 A", 9)).status).toBe(404);
    expect((await roll("10 A", "abc")).status).toBe(404);
    expect((await roll("10 A", 0)).status).toBe(404);
    expect((await roll("10 A", 1, "2026-02-30")).status).toBe(422);
    const twice = await take("10 A", 1, [
      { studentId: kids.Aarav, status: "absent" },
      { studentId: kids.Aarav, status: "late" },
    ]);
    expect(twice.status).toBe(422);
    expect(twice.body.error.message).toBe("Mark each student once.");
    const stranger = await take("10 A", 1, [{ studentId: kids.Ishaan, status: "absent" }]);
    expect(stranger.status).toBe(422);
    expect(stranger.body.error.message).toBe("A student marked isn't on 10 A's roll for this day.");
    expect((await take("10 A", 1, [{ studentId: kids.Aarav, status: "present" }])).status).toBe(422);
    // a class that takes attendance once a day
    expect((await roll("9 A", 1)).status).toBe(409);
    // (another school: the isolation suite)
  });
});

describe("taking a roll", () => {
  it("saves who wasn't there; a child there this morning but not now has missed the period", async () => {
    const r = await take(
      "10 A",
      1,
      [
        { studentId: kids.Aarav, status: "absent" },
        { studentId: kids.Kabir, status: "absent" },
        { studentId: kids.Riya, status: "leave" },
      ],
      tok["Teacher B"],
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.period).toMatchObject({ taken: { by: "Teacher B", changedAt: null }, counts: { present: 0, absent: 2, late: 0, leave: 1, total: 3 } });
    expect(kid(r.body, "Aarav Gupta")).toMatchObject({ status: "absent", alerted: false });

    const g = await grid("10 A");
    expect(g.body.students.map((x: { name: string; periods: unknown[]; missed: number }) => [x.name, x.periods, x.missed])).toEqual([
      ["Aarav Gupta", ["absent", null], 1],
      ["Riya Gupta", ["leave", null], 0],
      ["Kabir Singh", ["absent", null], 0],
    ]);
    // the school's day: Aarav missed a period; Kabir was never there
    const day = await api.get("/api/v2/attendance/today").set(auth(admin));
    expect(day.body.missed).toEqual([
      {
        studentId: kids.Aarav,
        name: "Aarav Gupta",
        section: "10 A",
        sectionId: sections["10 A"],
        periods: [{ periodNo: 1, subject: "Mathematics" }],
        alerted: false,
      },
    ]);
    const row = day.body.sections.find((x: { section: { label: string } }) => x.section.label === "10 A");
    expect(row.periods).toEqual({ taken: 1, total: 2 });
    expect(day.body.sections.find((x: { section: { label: string } }) => x.section.label === "9 A").periods).toBeNull();
  });

  it("tells the parents once the mark has settled for five minutes, once", async () => {
    expect(await alerts()).toBe(0);
    await settle(6);
    expect(await alerts()).toBe(1);
    const items = await inbox();
    expect(items[0]).toMatchObject({ title: "Aarav missed a period today", data: { studentId: kids.Aarav, date: today(), kind: "period" } });
    expect(items[0]!.body).toMatch(
      /^Aarav Gupta \(10 A\) was at school this morning but wasn't in period 1 \(Mathematics at 8:00 am\) today, \w+, \d+ \w+\. If you didn't know, please call the school\.$/,
    );
    expect(await alerts()).toBe(0);
    expect(kid((await roll("10 A", 1)).body, "Aarav Gupta").alerted).toBe(true);
    expect((await api.get("/api/v2/attendance/today").set(auth(admin))).body.missed[0].alerted).toBe(true);
    // the minute's sweep finds the school too, and has nothing left to send
    expect(await app.get(PeriodsService).sendAlerts()).toBe(0);
  });

  it("is changed the same day by the teacher; a missed period taken back is taken back with the parents", async () => {
    const r = await take(
      "10 A",
      1,
      [
        { studentId: kids.Kabir, status: "absent" },
        { studentId: kids.Riya, status: "leave" },
      ],
      tok["Teacher B"],
    );
    expect(r.status).toBe(200);
    expect(r.body.period.taken.changedAt).not.toBeNull();
    expect(kid(r.body, "Aarav Gupta")).toMatchObject({ status: "present", alerted: false });
    const items = await inbox();
    expect(items[0]).toMatchObject({ title: "Aarav was in period 1 (Mathematics) after all", data: { studentId: kids.Aarav, kind: "period_withdrawn" } });
    expect(items[0]!.body).toBe("Aarav Gupta (10 A) is now marked present for period 1 (Mathematics) today. Please ignore the earlier message.");
    expect((await api.get("/api/v2/attendance/today").set(auth(admin))).body.missed).toEqual([]);
  });
});

describe("cover", () => {
  it("moves the roll to the colleague covering the period", async () => {
    const away = await api.post("/api/v2/cover/absences").set(auth(admin)).send({ date: today(), membershipId: ids["Teacher B"], reason: "Unwell" });
    expect(away.status, JSON.stringify(away.body)).toBe(201);
    const saved = await api
      .put(`/api/v2/cover/absences/${away.body.away.id}`)
      .set(auth(admin))
      .send({ reason: "Unwell", tell: false, covers: [{ sectionId: sections["10 A"], periodNo: 1, coverId: ids["Teacher A"] }] });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const r = await roll("10 A", 1, today(), teacherA);
    expect(r.body.period).toMatchObject({ teacher: "Teacher B", cover: "Teacher A", canTake: true });
    expect((await roll("10 A", 1, today(), tok["Teacher B"])).body.period?.canTake ?? false).toBe(false);
    // B no longer takes it, so it isn't B's to see
    expect((await take("10 A", 1, [], tok["Teacher B"])).status).toBe(404);
    const t = await take("10 A", 1, [{ studentId: kids.Kabir, status: "absent" }], teacherA);
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(t.body.period.taken.by).toBe("Teacher B"); // the first to take it
  });
});

describe("the teacher's day and the family's month", () => {
  it("list the teacher's rolls today, taken or not", async () => {
    const c = await api.get("/api/v2/my/timetable").set(auth(tok["Teacher C"]!));
    expect(c.body.rolls).toEqual([{ sectionId: sections["10 A"], periodNo: 2, taken: false, missing: 0 }]);
    expect((await take("10 A", 2, [{ studentId: kids.Aarav, status: "absent" }], tok["Teacher C"])).status).toBe(200);
    const again = await api.get("/api/v2/my/timetable").set(auth(tok["Teacher C"]!));
    expect(again.body.rolls).toEqual([{ sectionId: sections["10 A"], periodNo: 2, taken: true, missing: 1 }]);
    // a second missed period is a second message
    await settle(6);
    expect(await alerts()).toBe(1);
    expect((await inbox())[0]!.body).toContain("wasn't in period 2 (English at 8:40 am) today");
    // the class teacher covering period 1 has that roll; B, away, has none
    expect((await api.get("/api/v2/my/timetable").set(auth(teacherA))).body.rolls).toEqual([
      { sectionId: sections["10 A"], periodNo: 1, taken: true, missing: 1 },
    ]);
    expect((await api.get("/api/v2/my/timetable").set(auth(tok["Teacher B"]!))).body.rolls).toEqual([]);
  });

  it("show the parents the periods missed on the calendar", async () => {
    const r = await api.get("/api/v2/my/attendance").query({ studentId: kids.Aarav }).set(auth(parent));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const d = r.body.days.find((x: { date: string }) => x.date === today());
    expect(d).toMatchObject({ status: "present", missed: [{ periodNo: 2, subject: "English" }] });
    const riya = await api.get("/api/v2/my/attendance").query({ studentId: kids.Riya }).set(auth(parent));
    expect(riya.body.days.find((x: { date: string }) => x.date === today()).missed).toEqual([]);
  });
});

describe("a past day", () => {
  it("is corrected only with Correct past days, and the correction is audited", async () => {
    const y = yesterday();
    expect((await take("10 A", 1, [], tok["Teacher B"], y)).status).toBe(404);
    expect((await take("10 A", 1, [], teacherA, y)).status).toBe(403);
    const view = await roll("10 A", 1, y, teacherA);
    expect(view.body.period.canTake).toBe(false);
    const r = await take("10 A", 1, [{ studentId: kids.Kabir, status: "late" }], admin, y);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ correcting: true, registerMarked: false });
    const again = await take("10 A", 1, [{ studentId: kids.Kabir, status: "absent" }], admin, y);
    expect(again.status).toBe(200);
    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "attendance.period_correct" }, orderBy: { createdAt: "asc" } }),
    );
    expect(log.map((l) => l.subject)).toEqual([expect.stringMatching(/^10 A, period 1, /), expect.stringMatching(/^10 A, period 1, /)]);
    expect(log[0]).toMatchObject({ before: { roll: "Not taken" }, after: { present: 2, absent: 0, late: 1, leave: 0 } });
    expect(Object.values(log[1]!.before as object)).toEqual(["Late"]);
    expect(Object.values(log[1]!.after as object)).toEqual(["Absent"]);
    // a correction never alerts anyone
    await w.db.school(w.A.id, (tx) =>
      tx.periodMark.updateMany({ where: { schoolId: w.A.id, date: new Date(`${y}T00:00:00Z`) }, data: { markedAt: new Date(Date.now() - 600_000) } }),
    );
    expect(await alerts()).toBe(0);
  });
});
