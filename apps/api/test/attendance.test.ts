import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import type { Redis } from "ioredis";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AttendanceService } from "../src/attendance/attendance.service";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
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
const sections: Record<string, string> = {};
const kids: Record<string, string> = {};
/** Riya's admission number: audit entries name students by it */
let riyaNo = "";

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
/** Guardians made for this file's other families, deleted afterwards */
const made: string[] = [];
const mobile = () => {
  const m = `7${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + made.length).slice(-3);
  made.push(`+91${m}`);
  return m;
};
const today = () => todayIn("Asia/Kolkata");
const yesterday = () => addDays(today(), -1);
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const register = (section: string, date: string, who = admin) => api.get(`/api/v2/attendance/sections/${sections[section]}/${date}`).set(auth(who));
const save = (section: string, date: string, marks: object[], who = admin) =>
  api.put(`/api/v2/attendance/sections/${sections[section]}/${date}`).set(auth(who)).send({ marks });
type Row = { studentId: string; name: string; status: string | null; note: string | null; alerted: boolean };
const row = (body: { students: Row[] }, name: string) => body.students.find((s) => s.name === name)!;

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
  const cls: Record<string, string> = {};
  for (const k of s.body.classes) {
    cls[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  const english = s.body.subjects.find((x: { name: string }) => x.name === "English").id;
  // Class 6 meets every day of the week (so today is always a school day here); Class 1 Monday to Friday
  const rows = [{ kind: "period", starts: "08:00", ends: "08:40" }];
  expect(
    (
      await api
        .post("/api/v2/timetable/bells")
        .set(auth(admin))
        .send({ name: "Senior", days: [1, 2, 3, 4, 5, 6, 7], rows, classIds: [cls["Class 6"]] })
    ).status,
  ).toBe(201);
  expect(
    (
      await api
        .post("/api/v2/timetable/bells")
        .set(auth(admin))
        .send({ name: "Junior", days: [1, 2, 3, 4, 5], rows, classIds: [cls["Class 1"]] })
    ).status,
  ).toBe(201);
  // Teacher A is class teacher of 6 A and teaches English in 6 B
  expect((await api.put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id })).status).toBe(
    200,
  );
  expect(
    (await api.put(`/api/v2/academics/sections/${sections["6 B"]}/subjects/${english}/teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id }))
      .status,
  ).toBe(200);

  const family = [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }];
  const admit = async (name: string, section: string, extra: object = {}) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[section], admissionDate: year().from, guardians: [], ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    kids[name.split(" ")[0]!] = r.body.id;
    return r.body;
  };
  const a = await admit("Aarav Gupta", "6 A", { admissionNo: w.admissionNo, guardians: family });
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.admissionNo } }),
  );
  riyaNo = (await admit("Riya Gupta", "6 A", { guardians: family })).admissionNo;
  await admit("Kabir Singh", "6 A", { guardians: [{ name: "Guardian of Kabir", phone: mobile(), relation: "guardian" }] });
  await admit("Ishaan Rao", "6 B", { guardians: [{ name: "Guardian of Ishaan", phone: mobile(), relation: "guardian" }] });

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const phone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await w?.cleanup();
  await app?.close();
});

describe("a section's register", () => {
  it("starts unmarked, with everyone on it in roll order", async () => {
    const r = await register("6 A", today(), teacher);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      section: { id: sections["6 A"], label: "6 A", classTeacher: "Teacher A" },
      date: today(),
      today: today(),
      state: "open",
      reason: null,
      canEdit: true,
      correcting: false,
      marked: null,
      counts: { present: 0, absent: 0, late: 0, leave: 0, total: 3 },
    });
    expect(r.body.students.map((s: Row) => [s.name, s.status])).toEqual([
      ["Aarav Gupta", null],
      ["Riya Gupta", null],
      ["Kabir Singh", null],
    ]);
  });

  it("is marked by the class teacher: everyone not listed is present", async () => {
    const r = await save(
      "6 A",
      today(),
      [
        { studentId: kids.Riya, status: "absent" },
        { studentId: kids.Kabir, status: "late", note: " Bus was late " },
      ],
      teacher,
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.counts).toEqual({ present: 1, absent: 1, late: 1, leave: 0, total: 3 });
    expect(r.body.marked).toMatchObject({ by: "Teacher A", changedAt: null });
    expect(r.body.students.map((s: Row) => [s.name, s.status, s.note])).toEqual([
      ["Aarav Gupta", "present", null],
      ["Riya Gupta", "absent", null],
      ["Kabir Singh", "late", "Bus was late"],
    ]);

    // saved again the same day: the marks are replaced and the change is noted on the register, not in the audit log
    const again = await save("6 A", today(), [{ studentId: kids.Riya, status: "absent" }], teacher);
    expect(again.body.counts).toEqual({ present: 2, absent: 1, late: 0, leave: 0, total: 3 });
    expect(again.body.marked.changedAt).not.toBeNull();
    expect(row(again.body, "Kabir Singh")).toMatchObject({ status: "present", note: null });
    expect((await api.get("/api/v2/audit?action=attendance.").set(auth(admin))).body.items).toEqual([]);

    // a student twice, or one who isn't on this register, is refused
    expect(
      (
        await save(
          "6 A",
          today(),
          [
            { studentId: kids.Riya, status: "absent" },
            { studentId: kids.Riya, status: "late" },
          ],
          teacher,
        )
      ).status,
    ).toBe(422);
    expect((await save("6 A", today(), [{ studentId: kids.Ishaan, status: "absent" }], teacher)).status).toBe(422);
  });

  it("is marked only by its class teacher or someone who marks every class; others see only what they teach", async () => {
    const b = await register("6 B", today(), teacher);
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ canEdit: false, section: { classTeacher: null } });
    const refused = await save("6 B", today(), [], teacher);
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toContain("only its class teacher can");
    // 1 A isn't theirs at all
    expect((await register("1 A", today(), teacher)).status).toBe(404);
    // the admin marks any section
    const byAdmin = await save("6 B", today(), [], admin);
    expect(byAdmin.body.counts).toEqual({ present: 1, absent: 0, late: 0, leave: 0, total: 1 });
    // families can't open registers
    expect((await register("6 A", today(), parent)).status).toBe(403);
  });

  it("can't be marked on a holiday, a day off, a day to come or outside the year", async () => {
    const soon = addDays(today(), 2);
    const h = await api.post("/api/v2/calendar/holidays").set(auth(admin)).send({ title: "Founders' Day", startsOn: soon, endsOn: soon, classIds: [] });
    expect(h.status, JSON.stringify(h.body)).toBe(201);
    const holiday = await register("6 A", soon);
    expect(holiday.body).toMatchObject({ state: "holiday", reason: "Founders' Day", canEdit: false });
    const closed = await save("6 A", soon, []);
    expect(closed.status).toBe(409);
    expect(closed.body.error).toMatchObject({ code: "DAY_CLOSED", message: "Attendance can't be marked on this day: Founders' Day." });

    // Class 1 has no Sunday: the next one is a day off (said before "not yet"); on a Friday the holiday above is that Sunday, so the one after
    let sunday = addDays(today(), 1);
    while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0 || sunday === soon) sunday = addDays(sunday, 1);
    expect((await register("1 A", sunday)).body).toMatchObject({ state: "off", reason: "Sunday is not a school day" });

    const tomorrow = addDays(today(), 1);
    if (tomorrow !== soon) expect((await register("6 A", tomorrow)).body).toMatchObject({ state: "future", canEdit: false });
    expect((await save("6 A", tomorrow, [])).status).toBe(409);

    const before = addDays(year().from, -1);
    expect((await register("6 A", before)).body).toMatchObject({ state: "outside", canEdit: false });
    expect((await register("6 A", "2026-1-5")).status).toBe(422);
  });

  it("is corrected on a past day only by someone who may, and every correction is in the audit log", async () => {
    const y = yesterday();
    const teacherView = await register("6 A", y, teacher);
    expect(teacherView.body).toMatchObject({ state: "open", canEdit: false, correcting: false });
    expect((await save("6 A", y, [], teacher)).status).toBe(403);

    const view = await register("6 A", y);
    expect(view.body).toMatchObject({ canEdit: true, correcting: true });
    const first = await save("6 A", y, [{ studentId: kids.Riya, status: "absent", note: "Fever" }]);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.counts).toEqual({ present: 2, absent: 1, late: 0, leave: 0, total: 3 });
    const fix = await save("6 A", y, [{ studentId: kids.Riya, status: "leave", note: "Fever" }]);
    expect(fix.body.counts).toEqual({ present: 2, absent: 0, late: 0, leave: 1, total: 3 });

    const log = (await api.get("/api/v2/audit?action=attendance.").set(auth(admin))).body.items;
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ action: "attendance.correct", entity: "attendance_day", after: { [`Riya Gupta (${riyaNo})`]: "On leave" } });
    expect(log[0].before).toEqual({ [`Riya Gupta (${riyaNo})`]: "Absent" });
    expect(log[1]).toMatchObject({ action: "attendance.correct", before: { register: "Not marked" }, after: { present: 2, absent: 1, late: 0, leave: 0 } });
    // put back as absent, for the streak below
    await save("6 A", y, [{ studentId: kids.Riya, status: "absent", note: "Fever" }]);
  });
});

describe("absence alerts", () => {
  const alerts = () => app.get(AttendanceService).alertSchool(w.A.id);
  const inbox = async () =>
    (await api.get("/api/v2/notifications").set(auth(parent))).body.items as { category: string; title: string; body: string; data: object }[];
  const settle = (minutes: number) =>
    w.db.school(w.A.id, (tx) =>
      tx.attendanceRecord.updateMany({
        where: { schoolId: w.A.id, date: new Date(`${today()}T00:00:00Z`) },
        data: { markedAt: new Date(Date.now() - minutes * 60_000) },
      }),
    );

  it("tell the parents once the register has settled for five minutes, once", async () => {
    expect(await alerts()).toBe(0);
    await settle(3);
    expect(await alerts()).toBe(0);
    await settle(6);
    expect(await alerts()).toBe(1);
    const items = await inbox();
    expect(items[0]).toMatchObject({
      category: "attendance",
      title: "Riya is absent today",
      data: { studentId: kids.Riya, date: today(), kind: "absence" },
    });
    expect(items[0]!.body).toMatch(/^Riya Gupta \(6 A\) was marked absent today, \w+, \d+ \w+\. If you didn't know, please call the school\.$/);
    // told once only, and yesterday's absence is never told late
    expect(await alerts()).toBe(0);
    expect(row((await register("6 A", today())).body, "Riya Gupta").alerted).toBe(true);
    // the sweep finds the school too (and has nothing left to send)
    expect(await app.get(AttendanceService).sendAlerts()).toMatchObject({ sent: 0 });
  });

  it("are taken back the same day if the absence is", async () => {
    const r = await save("6 A", today(), [], teacher);
    expect(row(r.body, "Riya Gupta")).toMatchObject({ status: "present", alerted: false });
    const items = await inbox();
    expect(items[0]).toMatchObject({ category: "attendance", title: "Riya is not absent today", data: { studentId: kids.Riya, kind: "absence_withdrawn" } });
    expect(items[0]!.body).toContain("is now marked present for today");
    // marked absent again: told again once it settles
    await save("6 A", today(), [{ studentId: kids.Riya, status: "absent" }], teacher);
    await settle(6);
    expect(await alerts()).toBe(1);
  });
});

describe("the school's day", () => {
  it("shows every section with its counts, and who is away with their streak", async () => {
    const t = await api.get("/api/v2/attendance/today").set(auth(admin));
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(t.body.sections.map((s: { section: { label: string } }) => s.section.label)).toEqual(["1 A", "1 B", "6 A", "6 B"]);
    const a = t.body.sections.find((s: { section: { label: string } }) => s.section.label === "6 A");
    expect(a).toMatchObject({ classTeacher: "Teacher A", state: "open", marked: true, markedBy: "Teacher A", canMark: true });
    expect(a.counts).toEqual({ present: 2, absent: 1, late: 0, leave: 0, total: 3 });
    expect(t.body.totals).toMatchObject({ sections: 4, marked: 2, present: 3, absent: 1, total: 4 });
    expect(t.body.absentees).toEqual([
      { studentId: kids.Riya, name: "Riya Gupta", section: "6 A", sectionId: sections["6 A"], status: "absent", note: null, streak: 2, alerted: true },
    ]);

    // the teacher sees only the sections they teach, and may mark only their own
    const mine = await api.get("/api/v2/attendance/today").set(auth(teacher));
    expect(mine.body.sections.map((s: { section: { label: string }; canMark: boolean }) => [s.section.label, s.canMark])).toEqual([
      ["6 A", true],
      ["6 B", false],
    ]);
    // School B's plan has no attendance
    expect((await api.get("/api/v2/attendance/today").set(auth(adminB))).body.error.code).toBe("MODULE_DISABLED");
  });
});

describe("months", () => {
  const month = () => today().slice(0, 7);

  it("show a section's marks day by day with each student's totals, and export them", async () => {
    const m = await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/month?month=${month()}`).set(auth(teacher));
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    const day = Number(today().slice(8)) - 1;
    expect(m.body.days[day]).toMatchObject({ date: today(), state: "open", marked: true });
    const riya = m.body.students.find((s: { name: string }) => s.name === "Riya Gupta");
    expect(riya.marks[day]).toBe("A");
    expect(m.body.schoolDays).toBe(
      Number(today().slice(8)) - (m.body.days as { state: string; date: string }[]).filter((d) => d.state === "holiday" && d.date <= today()).length,
    );
    expect(m.body.markedDays).toBe(today().slice(0, 7) === yesterday().slice(0, 7) ? 2 : 1);

    const x = await api
      .get(`/api/v2/attendance/sections/${sections["6 A"]}/month/export?month=${month()}`)
      .set(auth(admin))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(x.status).toBe(200);
    expect(x.headers["content-disposition"]).toContain("Attendance 6 A");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as never);
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(1).getCell(1).text).toBe("Roll no.");
    expect(ws.getRow(1).getCell(3).text).toBe("1");
    const riyaRow = [2, 3, 4].map((n) => ws.getRow(n)).find((r) => r.getCell(2).text === "Riya Gupta")!;
    expect(riyaRow.getCell(2 + Number(today().slice(8))).text).toBe("A");

    expect((await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/month?month=2026-13`).set(auth(admin))).status).toBe(422);
  });

  it("add up to the school's month: each section's registers and percentage, and the students below 75%", async () => {
    const r = await api.get(`/api/v2/attendance/report?month=${month()}`).set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ month: month(), today: today(), shortOf: 75 });
    type Sec = {
      section: { id: string; label: string };
      classTeacher: string | null;
      students: number;
      schoolDays: number;
      markedDays: number;
      percent: number | null;
      short: number;
    };
    const secs = r.body.sections as Sec[];
    expect(secs.map((s) => s.section.label)).toEqual(["1 A", "1 B", "6 A", "6 B"]);
    const sixA = secs.find((s) => s.section.label === "6 A")!;
    // the same figures as the section's own month
    const m = (await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/month?month=${month()}`).set(auth(admin))).body;
    expect(sixA).toMatchObject({ classTeacher: w.people.teacherA.name, students: 3, schoolDays: m.schoolDays, markedDays: m.markedDays, percent: m.percent });
    // Riya was absent today: below the line, with her admission number; Aarav and Kabir were present
    type Short = { name: string; admissionNo: string; section: string; percent: number };
    const short = r.body.short as Short[];
    expect(short.map((x) => x.name)).toContain("Riya Gupta");
    expect(short.find((x) => x.name === "Riya Gupta")).toMatchObject({ admissionNo: riyaNo, section: "6 A" });
    expect(short.every((x) => x.percent < 75)).toBe(true);
    expect(short.map((x) => x.percent)).toEqual([...short.map((x) => x.percent)].sort((a, b) => a - b));
    expect(sixA.short).toBe(short.filter((x) => x.section === "6 A").length);
    expect(r.body.totals.short).toBe(short.length);
    // registers due: school days of every section with students on the roll
    expect(r.body.totals.registers).toBe(secs.filter((s) => s.students > 0 || s.markedDays > 0).reduce((n, s) => n + s.schoolDays, 0));
    expect(r.body.totals.marked).toBe(secs.reduce((n, s) => n + s.markedDays, 0));

    // a teacher sees only the sections they teach; families never
    const t = await api.get(`/api/v2/attendance/report?month=${month()}`).set(auth(teacher));
    expect(t.status).toBe(200);
    expect((t.body.sections as Sec[]).map((s) => s.section.label)).toEqual(["6 A", "6 B"]);
    expect((await api.get(`/api/v2/attendance/report?month=${month()}`).set(auth(parent))).status).toBe(403);
    // School B's plan has no attendance: refused before anything is read
    expect((await api.get(`/api/v2/attendance/report?month=${month()}`).set(auth(adminB))).status).toBe(403);
    expect((await api.get("/api/v2/attendance/report?month=2026-13").set(auth(admin))).status).toBe(422);

    // the spreadsheet: a sheet of sections, a sheet of the students short
    const x = await api
      .get(`/api/v2/attendance/report/export?month=${month()}`)
      .set(auth(admin))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(x.status).toBe(200);
    expect(x.headers["content-disposition"]).toContain("Attendance report");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as never);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([`Sections ${month()}`, "Below 75%"]);
    expect(wb.worksheets[0]!.getRow(4).getCell(1).text).toBe("6 A");
    expect(wb.worksheets[0]!.getRow(4).getCell(2).text).toBe(w.people.teacherA.name);
    const shortRows = [2, 3, 4, 5].map((n) => wb.worksheets[1]!.getRow(n).getCell(2).text);
    expect(shortRows).toContain("Riya Gupta");
  });

  it("show a child's month in the app: a parent's children, a student's own", async () => {
    const first = await api.get("/api/v2/my/attendance").set(auth(parent));
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toMatchObject({
      student: { id: kids.Aarav, name: "Aarav Gupta", section: "6 A" },
      month: month(),
      from: year().from.slice(0, 7),
      to: year().to.slice(0, 7),
    });
    const riya = await api.get(`/api/v2/my/attendance?studentId=${kids.Riya}`).set(auth(parent));
    const d = riya.body.days.find((x: { date: string }) => x.date === today());
    expect(d).toMatchObject({ state: "open", marked: true, status: "absent" });
    expect(riya.body.year).toMatchObject({ absent: 2, present: 0 });
    // the student's own month; another child is "not found" for them, and for staff
    const own = await api.get("/api/v2/my/attendance").set(auth(student));
    expect(own.body.student.id).toBe(kids.Aarav);
    expect((await api.get(`/api/v2/my/attendance?studentId=${kids.Riya}`).set(auth(student))).status).toBe(404);
    expect((await api.get(`/api/v2/my/attendance?studentId=${kids.Kabir}`).set(auth(parent))).status).toBe(404);
    expect((await api.get("/api/v2/my/attendance").set(auth(teacher))).status).toBe(404);
  });
});
