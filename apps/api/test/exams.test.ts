import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import request from "supertest";
import { academicYearOf, todayIn } from "@erp/contracts";
import { createDb, hashPassword } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ReportCardsService } from "../src/exams/report-cards.service";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { PASSWORD, client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let teacherB: string;
let student: string;
let parent: string;
let adminB: string;
let teacherBUser = "";
let aarav = "";
let kavya = "";
let ishaan = "";
const classes: Record<string, string> = {};
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const exams: Record<string, string> = {};
const otherGuardian = `+9177${String(Date.now() % 100_000_000).padStart(8, "0")}`;
const kavyaGuardian = `+9175${String(Date.now() % 100_000_000).padStart(8, "0")}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
/** a day this many days from today, kept inside the school year */
const day = (n: number) => {
  const d = addDays(today(), n);
  return d < year().from ? year().from : d > year().to ? year().to : d;
};

type Sheet = {
  id: string;
  status: string;
  rows: { student: { id: string; name: string }; value: number | null; flag: string | null }[];
  can: Record<string, boolean>;
};
type Detail = {
  classes: {
    name: string;
    papers: { id: string; subject: { name: string } }[];
    sections: { label: string; sheets: Record<string, { id: string; status: string }> }[];
  }[];
};
/** the sheet of a section for a subject's paper in an exam */
const sheetOf = async (examId: string, section: string, subject: string) => {
  const d = (await api.get(`/api/v2/exams/${examId}`).set(auth(admin))).body as Detail;
  const k = d.classes.find((c) => c.name === `Class ${section.split(" ")[0]}`)!;
  const p = k.papers.find((x) => x.subject.name === subject)!;
  return k.sections.find((s) => s.label === section)!.sheets[p.id]!.id;
};
const save = (who: string, id: string, marks: object[], submit = false) => api.put(`/api/v2/marks/sheets/${id}`).set(auth(who)).send({ marks, submit });
const inbox = (userId: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, userId, category: "exams" },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true, data: true },
    }),
  );

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" })).body.tokens
    ?.accessToken;

  // Teacher B: English in 6 A and 6 B, and 6 A's class teacher
  const phone = `+9176${String(Date.now() % 100_000_000).padStart(8, "0")}`;
  const hash = await hashPassword(PASSWORD);
  const u = await w.db.platform((tx) => tx.user.create({ data: { name: "Teacher B", phone, passwordHash: hash } }));
  teacherBUser = u.id;
  const teacherBId = (await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.teacher } }))).id;
  teacherB = (await signIn(app, phone)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A", "B"], subjects: ["English", "Mathematics", "Science"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  }
  for (const x of s.body.subjects) subjects[x.name] = x.id;

  const set = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  for (const [sec, subject, m] of [
    ["6 A", "Mathematics", w.m.teacherA.id],
    ["6 B", "Mathematics", w.m.teacherA.id],
    ["6 A", "English", teacherBId],
    ["6 B", "English", teacherBId],
  ] as const)
    expect((await set(`/api/v2/academics/sections/${sections[sec]}/subjects/${subjects[subject]}/teacher`, { membershipId: m })).status).toBe(200);
  expect((await set(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: teacherBId })).status).toBe(200);

  const admit = async (name: string, section: string, extra: object = {}) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[section], admissionDate: year().from, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body;
  };
  const a = await admit("Aarav Gupta", "6 A", {
    admissionNo: w.admissionNo,
    guardians: [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }],
  });
  aarav = a.id;
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.admissionNo } }),
  );
  kavya = (await admit("Kavya Singh", "6 A", { guardians: [{ name: "Mother of Kavya", phone: kavyaGuardian.replace("+91", ""), relation: "mother" }] })).id;
  ishaan = (await admit("Ishaan Rao", "6 B", { guardians: [{ name: "Guardian of Ishaan", phone: otherGuardian.replace("+91", ""), relation: "guardian" }] }))
    .id;

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const pphone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${pphone}`, `erp:auth:otp:hour:${pphone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone: pphone });
  const code = /(\d{6})/.exec(sms.lastTo(pphone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone: pphone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: teacherBUser || undefined }, { phone: { in: [otherGuardian, kavyaGuardian] } }] } }));
  await db.disconnect();
  await app?.close();
});

describe("the grading scale", () => {
  it("is CBSE's until the school sets its own; a scale with a gap is refused", async () => {
    const first = await api.get("/api/v2/grading").set(auth(teacher));
    expect(first.body).toMatchObject({ name: "CBSE 8-point scale", custom: false });
    expect(first.body.bands[0]).toEqual({ min: 91, grade: "A1", remark: "Outstanding" });

    const bad = await api
      .put("/api/v2/grading")
      .set(auth(admin))
      .send({ name: "Ours", bands: [{ min: 50, grade: "Pass" }] });
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toMatch(/lowest grade must start at 0%/);
    expect(
      (
        await api
          .put("/api/v2/grading")
          .set(auth(teacher))
          .send({ name: "Ours", bands: [{ min: 0, grade: "A" }] })
      ).status,
    ).toBe(403);

    const ok = await api
      .put("/api/v2/grading")
      .set(auth(admin))
      .send({
        name: "St. Test scale",
        bands: [
          { min: 0, grade: "C", remark: "Keep going" },
          { min: 75, grade: "A", remark: "Very good" },
          { min: 50, grade: "B" },
        ],
      });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.bands.map((b: { grade: string }) => b.grade)).toEqual(["A", "B", "C"]);
    expect((await api.get("/api/v2/grading").set(auth(admin))).body.custom).toBe(true);
  });
});

describe("exams and the date sheet", () => {
  it("are set up by the exam office, one class at a time, with checks", async () => {
    expect((await api.post("/api/v2/exams").set(auth(teacher)).send({ name: "Unit test 1" })).status).toBe(403);
    const ut = await api.post("/api/v2/exams").set(auth(admin)).send({ name: "Unit test 1", weight: 10 });
    expect(ut.status, JSON.stringify(ut.body)).toBe(201);
    exams.ut = ut.body.id;
    exams.hy = (await api.post("/api/v2/exams").set(auth(admin)).send({ name: "Half-yearly", weight: 30 })).body.id;
    exams.ut2 = (await api.post("/api/v2/exams").set(auth(admin)).send({ name: "Unit test 2", weight: 10 })).body.id;
    expect((await api.post("/api/v2/exams").set(auth(admin)).send({ name: "half-YEARLY" })).body.error.code).toBe("EXAM_EXISTS");

    const sheet = (examId: string, classId: string, papers: object[]) =>
      api.put(`/api/v2/exams/${examId}/classes/${classId}/papers`).set(auth(admin)).send({ papers });
    // checks: a subject the class doesn't have, a day outside the year, a pass mark above the paper's
    await api
      .put(`/api/v2/academics/classes/${classes["Class 7"]}/subjects`)
      .set(auth(admin))
      .send({ subjects: [{ subjectId: subjects.English }] });
    const notTaught = await sheet(exams.hy, classes["Class 7"], [{ subjectId: subjects.Science, date: day(0), maxMarks: 80 }]);
    expect(notTaught.status).toBe(422);
    expect(notTaught.body.error.message).toMatch(/isn't taught in Class 7/);
    expect(
      (await sheet(exams.hy, classes["Class 6"], [{ subjectId: subjects.English, date: addDays(year().to, 1), maxMarks: 80 }])).body.error.message,
    ).toMatch(/Papers must be within/);
    expect((await sheet(exams.hy, classes["Class 6"], [{ subjectId: subjects.English, date: day(0), maxMarks: 80, passMarks: 81 }])).status).toBe(422);

    expect((await sheet(exams.ut, classes["Class 6"], [{ subjectId: subjects.Mathematics, date: day(-1), maxMarks: 25, passMarks: 8 }])).status).toBe(200);
    const hy = await sheet(exams.hy, classes["Class 6"], [
      { subjectId: subjects.Mathematics, date: day(0), startsAt: "09:00", endsAt: "12:00", maxMarks: 80, passMarks: 26, syllabus: "Chapters 1 to 6" },
      { subjectId: subjects.English, date: day(0), startsAt: "09:00", endsAt: "12:00", maxMarks: 80, passMarks: 26 },
      { subjectId: subjects.Science, date: day(0), maxMarks: 80 },
    ]);
    expect(hy.status, JSON.stringify(hy.body)).toBe(200);
    // a paper is removed by leaving it out
    const again = await sheet(
      exams.hy,
      classes["Class 6"],
      hy.body.classes[0].papers
        .filter((p: { subject: { name: string } }) => p.subject.name !== "Science")
        .map(
          (p: {
            subject: { id: string };
            date: string;
            startsAt: string | null;
            endsAt: string | null;
            maxMarks: number;
            passMarks: number | null;
            syllabus: string | null;
          }) => ({
            subjectId: p.subject.id,
            date: p.date,
            startsAt: p.startsAt,
            endsAt: p.endsAt,
            maxMarks: p.maxMarks,
            passMarks: p.passMarks,
            syllabus: p.syllabus,
          }),
        ),
    );
    const six = again.body.classes.find((c: { name: string }) => c.name === "Class 6");
    expect(six.papers.map((p: { subject: { name: string } }) => p.subject.name)).toEqual(["English", "Mathematics"]);
    // a sheet for each section with students (6 A and 6 B), none for Class 7's empty sections
    expect(six.sections.map((s: { label: string; sheets: object }) => [s.label, Object.keys(s.sheets).length])).toEqual([
      ["6 A", 2],
      ["6 B", 2],
    ]);
    expect(six.sections[0].classTeacher).toBe("Teacher B");
    expect(
      Object.values(six.sections[0].sheets)
        .map((x) => (x as { teacher: string }).teacher)
        .sort(),
    ).toEqual(["Teacher A", "Teacher B"]);
    expect((await sheet(exams.ut2, classes["Class 6"], [{ subjectId: subjects.Mathematics, date: day(1), maxMarks: 25 }])).status).toBe(200);

    const list = (await api.get("/api/v2/exams").set(auth(admin))).body;
    const hySum = list.find((e: { name: string }) => e.name === "Half-yearly");
    expect(hySum).toMatchObject({ weight: 30, papers: 2, classes: 1, from: day(0), to: day(0), counts: { total: 4, open: 4 }, datesheetSentAt: null });
  });

  it("goes to families once sent; a change after that shows, and sending again says so", async () => {
    const sent = await api.post(`/api/v2/exams/${exams.hy}/datesheet/send`).set(auth(admin));
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(sent.body).toEqual({ sent: 4, classes: 1 }); // Aarav's parent and Aarav, Kavya's mother, Ishaan's guardian
    const msgs = await inbox(w.people.parent.id);
    expect(msgs.at(-1)).toMatchObject({ title: "Half-yearly date sheet", data: { examId: exams.hy, studentId: aarav } });
    expect(msgs.at(-1)!.body).toMatch(/^Starts .+ with English; 2 papers till /);

    const before = (await api.get(`/api/v2/exams/${exams.hy}`).set(auth(admin))).body;
    expect(before.datesheetChanged).toBe(false);
    const papers = before.classes[0].papers.map((p: { subject: { id: string }; date: string; maxMarks: number; passMarks: number | null }) => ({
      subjectId: p.subject.id,
      date: p.date,
      maxMarks: p.maxMarks,
      passMarks: p.passMarks,
      startsAt: "09:00",
      endsAt: p.subject.id === subjects.English ? "11:00" : "12:00",
    }));
    const changed = (await api.put(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/papers`).set(auth(admin)).send({ papers })).body;
    expect(changed.datesheetChanged).toBe(true);
    expect(changed.classes[0].papers.find((p: { subject: { name: string } }) => p.subject.name === "English").changed).toBe(true);
    await api.post(`/api/v2/exams/${exams.hy}/datesheet/send`).set(auth(admin));
    expect((await inbox(w.people.parent.id)).at(-1)!.title).toBe("Half-yearly date sheet changed");
  });
});

describe("mark sheets", () => {
  it("are entered by the subject teacher from the day of the paper, and checked before they are submitted", async () => {
    const mine = (await api.get("/api/v2/marks/mine").set(auth(teacher))).body;
    expect(mine.toEnter.map((s: { exam: { name: string }; section: { label: string } }) => `${s.exam.name} ${s.section.label}`)).toEqual(
      day(-1) === day(0)
        ? ["Half-yearly 6 A", "Unit test 1 6 A", "Half-yearly 6 B", "Unit test 1 6 B"]
        : ["Unit test 1 6 A", "Unit test 1 6 B", "Half-yearly 6 A", "Half-yearly 6 B"],
    );
    expect(mine.upcoming.map((s: { exam: { name: string } }) => s.exam.name)).toEqual(day(1) === day(0) ? [] : ["Unit test 2", "Unit test 2"]);

    const hyA = await sheetOf(exams.hy, "6 A", "Mathematics");
    const view = (await api.get(`/api/v2/marks/sheets/${hyA}`).set(auth(teacher))).body as Sheet;
    expect(view.rows.map((r) => r.student.name)).toEqual(["Aarav Gupta", "Kavya Singh"]);
    expect(view.can).toEqual({ edit: true, submit: true, check: false, reopen: false, publish: false });
    // Teacher A doesn't teach English: they can't see its sheet; Teacher B sees maths as 6 A's class teacher but can't change it
    expect((await api.get(`/api/v2/marks/sheets/${await sheetOf(exams.hy, "6 A", "English")}`).set(auth(teacher))).status).toBe(404);
    const asB = (await api.get(`/api/v2/marks/sheets/${hyA}`).set(auth(teacherB))).body as Sheet & { lockedBecause: string };
    expect(asB.can.edit).toBe(false);
    expect(asB.lockedBecause).toBe("Only Mathematics's teacher for 6 A enters these marks.");
    expect((await save(teacherB, hyA, [{ studentId: aarav, value: 50 }])).body.error.code).toBe("SHEET_LOCKED");

    const tooMany = await save(teacher, hyA, [{ studentId: aarav, value: 85 }]);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.message).toBe("Aarav Gupta's 85 is more than the paper's 80.");
    expect((await save(teacher, hyA, [{ studentId: aarav, value: 50, flag: "absent" }])).body.error.message).toBe("Enter marks or AB/EX, not both.");
    expect((await save(teacher, hyA, [{ studentId: ishaan, value: 50 }])).body.error.message).toBe("A student on the list isn't in this section.");

    const half = await save(teacher, hyA, [{ studentId: aarav, value: 72.5 }], true);
    expect(half.status).toBe(422);
    expect(half.body.error.message).toBe("1 student has no mark yet: Kavya Singh. Enter marks, or AB (absent) or EX (exempt).");
    // the first mark was not kept: the whole save is one change
    expect(((await api.get(`/api/v2/marks/sheets/${hyA}`).set(auth(teacher))).body as Sheet).rows[0]!.value).toBeNull();

    const done = await save(
      teacher,
      hyA,
      [
        { studentId: aarav, value: 72.5 },
        { studentId: kavya, flag: "absent" },
      ],
      true,
    );
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({
      status: "submitted",
      submitted: { by: "Teacher A" },
      stats: { entered: 2, strength: 2, average: 36.3, highest: 72.5, passed: 1 },
    });
    expect(done.body.can.edit).toBe(false);
    expect((await save(teacher, hyA, [{ studentId: aarav, value: 70 }])).body.error.message).toMatch(/^Submitted for checking/);
  });

  it("go back to the teacher with a note, or are checked by someone else", async () => {
    const hyA = await sheetOf(exams.hy, "6 A", "Mathematics");
    // Teacher B, 6 A's class teacher, has it to check
    const toCheck = (await api.get("/api/v2/marks/mine").set(auth(teacherB))).body.toCheck;
    expect(toCheck.map((s: { section: { label: string }; subject: { name: string } }) => `${s.section.label} ${s.subject.name}`)).toEqual(["6 A Mathematics"]);
    expect((await api.post(`/api/v2/marks/sheets/${hyA}/check`).set(auth(teacher))).body.error.code).toBe("OWN_SHEET");
    expect((await api.post(`/api/v2/marks/sheets/${hyA}/return`).set(auth(teacherB)).send({ note: "" })).status).toBe(422);
    const back = await api
      .post(`/api/v2/marks/sheets/${hyA}/return`)
      .set(auth(teacherB))
      .send({ note: "Kavya wrote the paper on the 2nd day; please add her marks." });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(back.body).toMatchObject({ status: "open", returnNote: "Kavya wrote the paper on the 2nd day; please add her marks." });
    expect((await inbox(w.people.teacherA.id)).at(-1)).toMatchObject({
      title: "6 A Mathematics marks sent back",
      body: "Kavya wrote the paper on the 2nd day; please add her marks.",
    });
    const mine = (await api.get("/api/v2/marks/mine").set(auth(teacher))).body;
    expect(mine.toEnter.find((s: { id: string }) => s.id === hyA).returnNote).toMatch(/^Kavya wrote/);

    await save(teacher, hyA, [{ studentId: kavya, value: 61 }], true);
    const checked = await api.post(`/api/v2/marks/sheets/${hyA}/check`).set(auth(teacherB));
    expect(checked.status, JSON.stringify(checked.body)).toBe(201);
    expect(checked.body).toMatchObject({ status: "checked", checked: { by: "Teacher B" }, returnNote: null });

    // Teacher B's own English sheet: they submit it, so the office checks it
    const enA = await sheetOf(exams.hy, "6 A", "English");
    await save(
      teacherB,
      enA,
      [
        { studentId: aarav, value: 56 },
        { studentId: kavya, value: 20 },
      ],
      true,
    );
    const own = await api.post(`/api/v2/marks/sheets/${enA}/check`).set(auth(teacherB));
    expect(own.body.error).toMatchObject({ code: "OWN_SHEET" });
    expect((await api.post(`/api/v2/marks/sheets/${enA}/check`).set(auth(admin))).body.status).toBe("checked");
  });
});

describe("results", () => {
  it("wait for every sheet to be checked, then go to the class's families", async () => {
    const early = await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/publish`).set(auth(admin));
    expect(early.body.error.code).toBe("SHEETS_NOT_CHECKED");
    expect(early.body.error.message).toBe("2 mark sheets aren't checked yet: 6 B English and 6 B Mathematics. Results go out when every sheet is checked.");
    expect((await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/publish`).set(auth(teacherB))).status).toBe(403);

    await save(teacher, await sheetOf(exams.hy, "6 B", "Mathematics"), [{ studentId: ishaan, value: 40 }], true);
    await save(teacherB, await sheetOf(exams.hy, "6 B", "English"), [{ studentId: ishaan, flag: "exempt" }], true);
    for (const sub of ["Mathematics", "English"]) await api.post(`/api/v2/marks/sheets/${await sheetOf(exams.hy, "6 B", sub)}/check`).set(auth(admin));

    const preview = (await api.get(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/results`).set(auth(admin))).body;
    expect(preview.waiting).toEqual([]);
    expect(preview.released).toBeNull();

    const out = await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/publish`).set(auth(admin));
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(out.body.released.by).toBe("Admin A");
    expect(out.body.scale).toBe("St. Test scale");
    const row = (name: string) => out.body.students.find((s: { student: { name: string } }) => s.student.name === name);
    // English then Mathematics (the order of the date sheet); exempt counts for nothing, absent would count as 0
    expect(row("Aarav Gupta")).toMatchObject({ total: 128.5, max: 160, percent: 80.3, grade: "A", passed: true });
    expect(row("Aarav Gupta").subjects.map((x: { subject: { name: string }; value: number; grade: string }) => [x.subject.name, x.value, x.grade])).toEqual([
      ["English", 56, "B"],
      ["Mathematics", 72.5, "A"],
    ]);
    expect(row("Kavya Singh")).toMatchObject({ total: 81, max: 160, percent: 50.6, grade: "B", passed: false });
    expect(row("Ishaan Rao")).toMatchObject({ total: 40, max: 80, percent: 50, grade: "B", passed: true });
    expect(out.body.papers.map((p: { subject: { name: string }; average: number; highest: number }) => [p.subject.name, p.average, p.highest])).toEqual([
      ["English", 38, 56],
      ["Mathematics", 57.8, 72.5],
    ]);

    // the same results as an Excel sheet
    const x = await api
      .get(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/results/export`)
      .set(auth(admin))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(x.status).toBe(200);
    expect(x.headers["content-disposition"]).toContain("Half-yearly results Class 6");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as never);
    const ws = wb.worksheets[0]!;
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => ws.getRow(1).getCell(n).text)).toEqual([
      "Roll no.",
      "Admission no.",
      "Name",
      "Section",
      "English (80)",
      "Mathematics (80)",
      "Total",
      "Out of",
      "%",
      "Grade",
      "Result",
    ]);
    const aaravRow = [2, 3, 4].map((n) => ws.getRow(n)).find((r) => r.getCell(3).text === "Aarav Gupta")!;
    expect([5, 6, 7, 9, 10, 11].map((n) => aaravRow.getCell(n).text)).toEqual(["56", "72.5", "128.5", "80.3", "A", "Passed"]);
    const ishaanRow = [2, 3, 4].map((n) => ws.getRow(n)).find((r) => r.getCell(3).text === "Ishaan Rao")!;
    expect(ishaanRow.getCell(5).text).toBe("EX");

    expect((await inbox(w.people.parent.id)).at(-1)).toMatchObject({ title: "Half-yearly results are out", body: "Aarav's marks are in the app." });
    expect((await inbox(w.people.student.id)).at(-1)!.title).toBe("Half-yearly results are out");
    const again = await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/publish`).set(auth(admin));
    expect(again.body.error.code).toBe("RESULTS_OUT");
    // the papers' marks can't change once results are out
    const d = (await api.get(`/api/v2/exams/${exams.hy}`).set(auth(admin))).body;
    const papers = d.classes[0].papers.map((p: { subject: { id: string }; date: string; maxMarks: number }) => ({
      subjectId: p.subject.id,
      date: p.date,
      maxMarks: p.maxMarks + 20,
    }));
    expect((await api.put(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/papers`).set(auth(admin)).send({ papers })).body.error.code).toBe(
      "RESULTS_OUT",
    );
  });

  it("can be corrected after publishing only with that permission, and every change is audited", async () => {
    const hyA = await sheetOf(exams.hy, "6 A", "Mathematics");
    const asTeacher = (await api.get(`/api/v2/marks/sheets/${hyA}`).set(auth(teacher))).body;
    expect(asTeacher.can.edit).toBe(false);
    expect(asTeacher.lockedBecause).toMatch(/^The results are out/);
    // a teacher's role doesn't have it, but the PUT route lets "Change marks after publishing" in, so the service decides
    expect((await save(teacher, hyA, [{ studentId: aarav, value: 74.5 }])).body.error.code).toBe("SHEET_LOCKED");

    expect((await save(admin, hyA, [{ studentId: aarav, value: null }])).body.error.message).toMatch(/can be changed but not cleared/);
    const fixed = await save(admin, hyA, [{ studentId: aarav, value: 74.5 }]);
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    expect(fixed.body.status).toBe("published");
    const audit = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "marks.change" }, select: { subject: true, before: true, after: true } }),
    );
    expect(audit).toEqual([{ subject: "Half-yearly · 6 A Mathematics · Aarav Gupta", before: { mark: "72.5" }, after: { mark: "74.5" } }]);
  });

  it("reach the family's app with class averages and the year so far", async () => {
    // Unit test 1 (yesterday): marks, check, publish
    for (const [sec, marks] of [
      [
        "6 A",
        [
          { studentId: aarav, value: 20 },
          { studentId: kavya, value: 12 },
        ],
      ],
      ["6 B", [{ studentId: ishaan, value: 15 }]],
    ] as const) {
      const id = await sheetOf(exams.ut, sec, "Mathematics");
      await save(teacher, id, [...marks], true);
      await api.post(`/api/v2/marks/sheets/${id}/check`).set(auth(admin));
    }
    expect((await api.post(`/api/v2/exams/${exams.ut}/classes/${classes["Class 6"]}/publish`).set(auth(admin))).status).toBe(201);

    const mine = await api.get("/api/v2/my/exams").set(auth(parent));
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.student).toMatchObject({ id: aarav, section: "6 A" });
    const hy = mine.body.exams.find((e: { name: string }) => e.name === "Half-yearly");
    expect(hy.datesheet.map((p: { subject: string; startsAt: string; endsAt: string }) => [p.subject, p.startsAt, p.endsAt])).toEqual([
      ["English", "09:00", "11:00"],
      ["Mathematics", "09:00", "12:00"],
    ]);
    expect(hy.result).toMatchObject({ total: 130.5, max: 160, percent: 81.6, grade: "A", remark: "Very good", passed: true });
    expect(hy.result.subjects[1]).toMatchObject({ value: 74.5, classAverage: 58.5, highest: 74.5 });
    // its report card is waiting for the worker
    expect(hy.reportCard).toMatchObject({ status: "queued" });
    // Unit test 2's date sheet hasn't been sent: no papers shown yet, no result
    expect(mine.body.exams.find((e: { name: string }) => e.name === "Unit test 2")).toMatchObject({ datesheet: [], result: null });
    // the year so far: (10 × 80 + 30 × 81.6) ÷ 40
    expect(mine.body.year).toMatchObject({ percent: 81.2, grade: "A" });

    const own = await api.get("/api/v2/my/exams").set(auth(student));
    expect(own.body.student.id).toBe(aarav);
    expect((await api.get("/api/v2/my/exams").query({ studentId: ishaan }).set(auth(parent))).status).toBe(404);
    expect((await api.get("/api/v2/my/exams").set(auth(teacher))).status).toBe(404);
  });
});

describe("report cards", () => {
  const cardsOf = (who: string, examId = exams.hy) => api.get(`/api/v2/exams/${examId}/classes/${classes["Class 6"]}/report-cards`).set(auth(who));
  const render = (ids: string[]) => app.get(ReportCardsService).render(w.A.id, exams.hy, classes["Class 6"], ids);
  const pathOf = (url: string) => new URL(url).pathname;
  const pdf = async (url: string) => {
    const file = await request(app.getHttpServer()).get(pathOf(url)).buffer(true);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    return PDFDocument.load(file.body as Buffer);
  };
  type Card = { id: string; status: string; student: { id: string; name: string } };

  it("are made by the worker for every student once a class's results are out", async () => {
    const list = await cardsOf(admin);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body).toMatchObject({ enabled: true, released: true, canRemake: true, counts: { total: 3, queued: 3, ready: 0 } });
    expect(list.body.cards.map((c: Card) => c.student.name)).toEqual(["Aarav Gupta", "Kavya Singh", "Ishaan Rao"]);
    // the results of Unit test 2 aren't out: nothing to make
    expect((await api.post(`/api/v2/exams/${exams.ut2}/classes/${classes["Class 6"]}/report-cards`).set(auth(admin))).body.error.code).toBe("RESULTS_NOT_OUT");
    const early = await api.get(`/api/v2/report-cards/${list.body.cards[0].id}/file`).set(auth(admin));
    expect(early.body.error.code).toBe("REPORT_CARD_NOT_READY");

    // attendance up to the exam: present, late, absent and a day on leave (left out)
    await w.db.school(w.A.id, async (tx) => {
      for (const [n, status] of [
        [-4, "present"],
        [-3, "late"],
        [-2, "absent"],
        [-1, "leave"],
      ] as const) {
        const d = await tx.attendanceDay.create({ data: { schoolId: w.A.id, sectionId: sections["6 A"], date: new Date(day(n)) } });
        await tx.attendanceRecord.create({
          data: { schoolId: w.A.id, dayId: d.id, sectionId: sections["6 A"], studentId: aarav, date: new Date(day(n)), status },
        });
      }
    });
    expect(await render(list.body.cards.map((c: Card) => c.id))).toEqual({ ready: 3, failed: 0 });

    const data = await app.get(ReportCardsService).cardData(w.A.id, exams.hy, classes["Class 6"], aarav);
    expect(data).toMatchObject({
      exam: { name: "Half-yearly", session: academicYearOf(today()).name, publishedOn: today() },
      student: { name: "Aarav Gupta", section: "6 A", father: "Parent of two", mother: null },
      total: { value: 130.5, max: 160, percent: 81.6, grade: "A", remark: "Very good", passed: true },
      attendance: { attended: 2, days: 3, percent: 66.7 },
      classTeacher: "Teacher B",
      scale: { name: "St. Test scale" },
      madeOn: today(),
    });
    expect(data!.subjects.map((x) => [x.name, x.value, x.grade, x.classAverage, x.highest])).toEqual([
      ["English", 56, "B", 38, 56],
      ["Mathematics", 74.5, "A", 58.5, 74.5],
    ]);
    // the year so far, from both weighted exams out
    expect(data!.year).toEqual({
      exams: [
        { name: "Unit test 1", weight: 10, percent: 80 },
        { name: "Half-yearly", weight: 30, percent: 81.6 },
      ],
      percent: 81.2,
      grade: "A",
    });
    const kavyaCard = await app.get(ReportCardsService).cardData(w.A.id, exams.hy, classes["Class 6"], kavya);
    expect(kavyaCard).toMatchObject({ total: { passed: false }, attendance: null, student: { father: null, mother: "Mother of Kavya" } });

    const ready = (await cardsOf(admin)).body;
    expect(ready.counts).toEqual({ total: 3, ready: 3, queued: 0, failed: 0 });
    const mine = ready.cards.find((c: Card) => c.student.id === aarav);
    const link = await api.get(`/api/v2/report-cards/${mine.id}/file`).set(auth(admin));
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    const doc = await pdf(link.body.url);
    expect(doc.getTitle()).toBe(`Report card - Aarav Gupta - Half-yearly ${academicYearOf(today()).name}`);
    expect(doc.getPageCount()).toBe(1);
  });

  it("show the class teacher their section's and each family only their own child's", async () => {
    const all = (await cardsOf(admin)).body.cards as Card[];
    const id = (name: string) => all.find((c) => c.student.name === name)!.id;
    // Teacher B is 6 A's class teacher; Teacher A teaches 6 A and 6 B but isn't a class teacher
    const theirs = await cardsOf(teacherB);
    expect(theirs.body.cards.map((c: Card) => c.student.name)).toEqual(["Aarav Gupta", "Kavya Singh"]);
    expect(theirs.body.canRemake).toBe(false);
    expect((await api.get(`/api/v2/report-cards/${id("Ishaan Rao")}/file`).set(auth(teacherB))).status).toBe(404);
    expect((await api.get(`/api/v2/report-cards/${id("Kavya Singh")}/file`).set(auth(teacherB))).status).toBe(200);
    expect((await cardsOf(teacher)).status).toBe(404);
    expect((await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/report-cards`).set(auth(teacherB))).status).toBe(403);

    const mine = (await api.get("/api/v2/my/exams").set(auth(parent))).body.exams.find((e: { name: string }) => e.name === "Half-yearly");
    expect(mine.reportCard).toEqual({ id: id("Aarav Gupta"), status: "ready" });
    const link = await api.get(`/api/v2/my/report-cards/${mine.reportCard.id}`).set(auth(parent));
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    expect((await pdf(link.body.url)).getPageCount()).toBe(1);
    expect((await api.get(`/api/v2/my/report-cards/${mine.reportCard.id}`).set(auth(student))).status).toBe(200);
    for (const other of ["Kavya Singh", "Ishaan Rao"]) expect((await api.get(`/api/v2/my/report-cards/${id(other)}`).set(auth(parent))).status).toBe(404);
    expect((await api.get(`/api/v2/my/report-cards/${id("Aarav Gupta")}`).set(auth(admin))).status).toBe(404);
  });

  it("are made again when a published mark changes (the class average is on every card), or when asked", async () => {
    const before = await w.db.school(w.A.id, (tx) =>
      tx.reportCard.findMany({ where: { schoolId: w.A.id, examId: exams.hy }, select: { id: true, fileId: true } }),
    );
    const fixed = await save(admin, await sheetOf(exams.hy, "6 B", "Mathematics"), [{ studentId: ishaan, value: 41 }]);
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    expect((await cardsOf(admin)).body.counts).toMatchObject({ total: 3, queued: 3 });
    expect(await render(before.map((c) => c.id))).toEqual({ ready: 3, failed: 0 });
    const after = await w.db.school(w.A.id, (tx) =>
      tx.reportCard.findMany({ where: { schoolId: w.A.id, examId: exams.hy }, select: { id: true, fileId: true, file: { select: { replacesId: true } } } }),
    );
    for (const c of after) {
      const old = before.find((b) => b.id === c.id)!;
      expect(c.fileId).not.toBe(old.fileId);
      expect(c.file?.replacesId).toBe(old.fileId);
    }
    const gone = await w.db.school(w.A.id, (tx) => tx.file.count({ where: { schoolId: w.A.id, id: { in: before.map((b) => b.fileId!) }, deletedAt: null } }));
    expect(gone).toBe(0);
    expect((await app.get(ReportCardsService).cardData(w.A.id, exams.hy, classes["Class 6"], aarav))!.subjects[1]).toMatchObject({ classAverage: 58.8 });

    const remade = await api.post(`/api/v2/exams/${exams.hy}/classes/${classes["Class 6"]}/report-cards`).set(auth(admin));
    expect(remade.status, JSON.stringify(remade.body)).toBe(201);
    expect(remade.body.counts).toMatchObject({ total: 3, queued: 3 });
  });
});

describe("removing an exam", () => {
  it("is refused once marks are in; an exam without marks goes", async () => {
    expect((await api.delete(`/api/v2/exams/${exams.hy}`).set(auth(admin))).body.error.code).toBe("EXAM_HAS_MARKS");
    expect((await api.delete(`/api/v2/exams/${exams.ut2}`).set(auth(admin))).status).toBe(200);
    expect((await api.get(`/api/v2/exams/${exams.ut2}`).set(auth(admin))).status).toBe(404);
    const audit = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({
        where: {
          schoolId: w.A.id,
          action: { in: ["exam.create", "exam.datesheet", "exam.datesheet_send", "results.publish", "exam.delete", "marks.return", "grading.update"] },
        },
        select: { action: true },
      }),
    );
    const n = (a: string) => audit.filter((x) => x.action === a).length;
    expect([n("exam.create"), n("exam.datesheet_send"), n("results.publish"), n("exam.delete"), n("marks.return"), n("grading.update")]).toEqual([
      3, 2, 2, 1, 1, 1,
    ]);
  });

  it("is an add-on: a school without the exams module gets none of it", async () => {
    for (const path of ["/api/v2/exams", "/api/v2/marks/mine", "/api/v2/grading"])
      expect((await api.get(path).set(auth(adminB))).body.error?.code, path).toBe("MODULE_DISABLED");
  });
});

describe("exams by class", () => {
  it("shows every class to the exam office, with each exam's papers, sheets and results", async () => {
    const r = await api.get("/api/v2/exams/classes").set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.canManage).toBe(true);
    expect(r.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 6", "Class 7"]);
    expect(r.body.exams.map((e: { id: string }) => e.id).sort()).toEqual([exams.ut, exams.hy].sort());
    const six = r.body.classes[0];
    expect(six.students).toBe(3);
    expect(six.sections.map((s: { label: string }) => s.label)).toEqual(["6 A", "6 B"]);
    expect(six.sections[0].classTeacher).toMatchObject({ name: "Teacher B" });
    expect(six.sections[1].classTeacher).toBeNull();
    const hy = six.exams.find((e: { id: string }) => e.id === exams.hy);
    expect(hy.released).toBe(true);
    expect(hy.papers).toBeGreaterThan(0);
    expect(hy.from <= hy.to).toBe(true);
    expect(hy.counts.total).toBeGreaterThan(0);
  });

  it("shows a teacher only the sections they teach; families and other schools get none of it", async () => {
    const r = await api.get("/api/v2/exams/classes").set(auth(teacherB));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.canManage).toBe(false);
    expect(r.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 6"]);
    expect(r.body.classes[0].sections.map((s: { label: string }) => s.label)).toEqual(["6 A", "6 B"]);
    expect((await api.get("/api/v2/exams/classes").set(auth(parent))).status).toBe(403);
    expect((await api.get("/api/v2/exams/classes").set(auth(student))).status).toBe(403);
    expect((await api.get("/api/v2/exams/classes").set(auth(adminB))).body.error?.code).toBe("MODULE_DISABLED");
    expect((await api.get("/api/v2/exams/classes")).status).toBe(401);
  });
});
