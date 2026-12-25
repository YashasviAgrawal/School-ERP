import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academicYearOf, todayIn } from "@erp/contracts";
import type { Redis } from "ioredis";
import { aYearOn } from "../src/academics/rollover.service";
import { REDIS } from "../src/common/redis.module";
import { addDays } from "../src/people/leavers";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const THIS_YEAR = academicYearOf(todayIn());
const NEXT_YEAR = academicYearOf(`${Number(THIS_YEAR.startsOn.slice(0, 4)) + 1}-06-01`).name;

let n = 0;
const made: string[] = [];
const mobile = () => {
  const m = `6${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};

const sections: Record<string, string> = {};
const kids: Record<string, string> = {};
const parents: Record<string, string> = {};
const classIds: Record<string, string> = {};
let shared = "";
const START = Number(THIS_YEAR.startsOn.slice(0, 4));
type Plan = {
  from: { id: string; name: string };
  to: { id: string; name: string; classes: number } | null;
  nextSections: { sectionId: string; label: string }[];
  sections: {
    label: string;
    promoteTo: { label: string } | null;
    detainTo: { label: string } | null;
    students: { name: string; decision: string | null; to: { label: string } | null }[];
  }[];
  counts: { students: number; promote: number; detain: number; leave: number; pending: number };
};
const where = (p: Plan, name: string) => p.sections.flatMap((s) => s.students).find((s) => s.name === name)!;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 9", "Class 10"], sections: ["A", "B"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const x of k.sections) sections[`${k.name.replace("Class ", "")} ${x.name}`] = x.id;
  for (const k of s.body.classes) classIds[k.name] = k.id;
  // Class 10 takes attendance every period; next year's Class 10 should too
  await api.patch(`/api/v2/academics/classes/${classIds["Class 10"]}`).set(auth(admin)).send({ periodAttendance: true }).expect(200);

  // Class 9's fees this year, with a fee that is archived before the year ends
  const head = async (name: string) =>
    (await api.post("/api/v2/fees/heads").set(auth(admin)).send({ name }).expect(201)).body.find((h: { name: string }) => h.name === name).id as string;
  const tuition = await head("Tuition");
  const lab = await head("Lab");
  await api
    .put(`/api/v2/fees/plans/${classIds["Class 9"]}`)
    .set(auth(admin))
    .send({
      note: "As agreed with the PTA",
      instalments: [
        { name: "Term 1", dueOn: `${START}-04-10`, amounts: { [tuition]: 12000, [lab]: 1500 } },
        { name: "Term 2", dueOn: `${START}-10-10`, amounts: { [tuition]: 12000 } },
      ],
    })
    .expect(200);
  await api.post(`/api/v2/fees/plans/${classIds["Class 9"]}/publish`).set(auth(admin)).expect(201);
  await api.delete(`/api/v2/fees/heads/${lab}`).set(auth(admin)).expect(200);

  // Class 9's maths syllabus, question bank and a blueprint drawing on its first chapter
  const mathsId = s.body.subjects.find((x: { name: string }) => x.name === "Mathematics").id as string;
  await w.db.school(w.A.id, async (tx) => {
    const schoolId = w.A.id;
    const syl = await tx.syllabus.create({
      data: { schoolId, classId: classIds["Class 9"]!, subjectId: mathsId, startsOn: new Date(`${START}-04-15T00:00:00Z`) },
    });
    const numbers = await tx.syllabusChapter.create({
      data: { schoolId, syllabusId: syl.id, position: 0, unit: "Unit 1", title: "Number Systems", weeks: 2.5 },
    });
    await tx.syllabusTopic.createMany({
      data: [
        { schoolId, chapterId: numbers.id, position: 0, title: "Irrational numbers" },
        { schoolId, chapterId: numbers.id, position: 1, title: "Laws of exponents" },
      ],
    });
    await tx.syllabusChapter.create({ data: { schoolId, syllabusId: syl.id, position: 1, unit: "Unit 1", title: "Polynomials", weeks: 3 } });
    await tx.question.createMany({
      data: [
        {
          schoolId,
          classId: classIds["Class 9"]!,
          subjectId: mathsId,
          chapterId: numbers.id,
          type: "short",
          marks: 2,
          difficulty: "easy",
          text: "Is the square root of 2 rational?",
          answer: "No",
          createdByName: "Teacher A",
        },
        {
          schoolId,
          classId: classIds["Class 9"]!,
          subjectId: mathsId,
          type: "mcq",
          marks: 1,
          difficulty: "medium",
          text: "Pick the prime",
          options: ["4", "6", "7"],
          answer: "7",
        },
      ],
    });
    await tx.paperBlueprint.create({
      data: {
        schoolId,
        classId: classIds["Class 9"]!,
        subjectId: mathsId,
        name: "Unit test",
        minutes: 40,
        sections: [{ title: "A", type: "short", count: 1, marks: 2 }],
        chapterIds: [numbers.id],
        mix: { easy: 50, medium: 50, hard: 0 },
      },
    });
  });
  const maths = s.body.subjects.find((x: { name: string }) => x.name === "Mathematics").id;
  await api.put(`/api/v2/academics/sections/${sections["9 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id }).expect(200);
  await api.put(`/api/v2/academics/sections/${sections["9 A"]}/subjects/${maths}/teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id }).expect(200);

  shared = mobile();
  const admit = async (name: string, section: string, phone = mobile()) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[section], guardians: [{ name: `${name} Parent`, phone, relation: "father" }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    kids[name] = r.body.id;
    parents[name] = r.body.guardians[0].userId;
  };
  await admit("Asha Rao", "9 A", shared);
  await admit("Bala Iyer", "9 A");
  await admit("Chetan Das", "9 A");
  await admit("Dev Sen", "9 B");
  await admit("Esha Roy", "10 A");
  // Asha's brother: leaving, but the father keeps his access through Asha
  await admit("Farhan Rao", "10 A", shared);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await w?.cleanup();
  await app?.close();
});

describe("a year on, for next year's fee dates", () => {
  const year = { startsOn: new Date("2027-04-01T00:00:00Z"), endsOn: new Date("2028-03-31T00:00:00Z") };
  const on = (d: string) =>
    aYearOn(new Date(`${d}T00:00:00Z`), year)
      .toISOString()
      .slice(0, 10);
  it("keeps the day, moves 29 February to 1 March, and stays inside next year", () => {
    expect(on("2026-04-10")).toBe("2027-04-10");
    expect(on("2027-02-28")).toBe("2028-02-28");
    expect(
      aYearOn(new Date("2028-02-29T00:00:00Z"), { startsOn: new Date("2028-04-01T00:00:00Z"), endsOn: new Date("2029-03-31T00:00:00Z") })
        .toISOString()
        .slice(0, 10),
    ).toBe("2029-03-01");
    expect(on("2026-03-15")).toBe("2027-04-01");
    expect(on("2027-06-01")).toBe("2028-03-31");
  });
});

describe("year rollover", () => {
  let plan: Plan;

  it("shows every student to decide for, before next year is set up", async () => {
    expect((await api.get("/api/v2/academics/rollover").set(auth(teacher))).status).toBe(403);
    const res = await api.get("/api/v2/academics/rollover").set(auth(admin));
    expect(res.status).toBe(200);
    plan = res.body;
    expect(plan).toMatchObject({ from: { name: THIS_YEAR.name }, to: null, counts: { students: 6, pending: 6 } });
    expect(plan.sections.map((s) => [s.label, s.students.length])).toEqual([
      ["9 A", 3],
      ["9 B", 1],
      ["10 A", 2],
      ["10 B", 0],
    ]);
    const early = await api
      .post("/api/v2/academics/rollover/decisions")
      .set(auth(admin))
      .send({ moves: [{ studentId: kids["Asha Rao"], action: "promote" }] });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("NEXT_YEAR_MISSING");
  });

  it("sets up next year from this one: classes, sections, subjects and teachers, once", async () => {
    const res = await api.post("/api/v2/academics/rollover/prepare").set(auth(admin)).send({ copyTeachers: true });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    plan = res.body;
    expect(plan.to).toMatchObject({ name: NEXT_YEAR, classes: 2 });
    expect(plan.nextSections.map((s) => s.label)).toEqual(["9 A", "9 B", "10 A", "10 B"]);
    const nine = plan.sections.find((s) => s.label === "9 A")!;
    expect([nine.promoteTo?.label, nine.detainTo?.label]).toEqual(["10 A", "9 A"]);
    expect(plan.sections.find((s) => s.label === "10 A")!.promoteTo).toBeNull();

    const next = await api.get(`/api/v2/academics/structure?sessionId=${plan.to!.id}`).set(auth(admin));
    const nineA = next.body.classes[0].sections[0];
    expect(nineA.classTeacher.name).toBe("Teacher A");
    expect(Object.keys(nineA.subjectTeachers)).toHaveLength(1);
    expect(next.body.classes[0].subjects.map((s: { name: string }) => s.name)).toEqual(["English", "Mathematics"]);
    expect(next.body.classes.map((k: { name: string; periodAttendance: boolean }) => [k.name, k.periodAttendance])).toEqual([
      ["Class 9", false],
      ["Class 10", true],
    ]);

    // Class 9's fee plan comes along as a draft, a year on, without the archived fee; Class 10 had none
    const plans = await w.db.school(w.A.id, (tx) =>
      tx.feePlan.findMany({
        where: { schoolId: w.A.id, class: { sessionId: plan.to!.id } },
        include: { class: { select: { name: true } }, instalments: { orderBy: { position: "asc" }, include: { amounts: { include: { head: true } } } } },
      }),
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ status: "draft", note: "As agreed with the PTA", publishedAt: null, class: { name: "Class 9" } });
    expect(plans[0]!.instalments.map((i) => [i.name, i.dueOn.toISOString().slice(0, 10), i.amounts.map((a) => [a.head.name, a.amount])])).toEqual([
      ["Term 1", `${START + 1}-04-10`, [["Tuition", 12000]]],
      ["Term 2", `${START + 1}-10-10`, [["Tuition", 12000]]],
    ]);
    const log = await api.get("/api/v2/audit?action=session.prepare").set(auth(admin));
    expect(log.body.items[0].after).toMatchObject({ classes: 2, feePlans: 1, syllabi: 1, questions: 2, blueprints: 1 });

    // the syllabus, its questions and the blueprint, pointing at next year's chapters
    const nextNine = await w.db.school(w.A.id, (tx) =>
      tx.schoolClass.findFirstOrThrow({
        where: { schoolId: w.A.id, sessionId: plan.to!.id, name: "Class 9" },
        include: {
          syllabi: { include: { chapters: { orderBy: { position: "asc" }, include: { topics: { orderBy: { position: "asc" } } } } } },
          questions: { orderBy: { text: "asc" }, include: { chapter: true } },
          blueprints: true,
        },
      }),
    );
    expect(nextNine.syllabi).toHaveLength(1);
    expect(nextNine.syllabi[0]!.startsOn?.toISOString().slice(0, 10)).toBe(`${START + 1}-04-15`);
    expect(nextNine.syllabi[0]!.chapters.map((c) => [c.unit, c.title, c.weeks, c.topics.map((t) => t.title)])).toEqual([
      ["Unit 1", "Number Systems", 2.5, ["Irrational numbers", "Laws of exponents"]],
      ["Unit 1", "Polynomials", 3, []],
    ]);
    const numbersNext = nextNine.syllabi[0]!.chapters[0]!.id;
    expect(nextNine.questions.map((q) => [q.text, q.chapter?.id ?? null, q.options, q.answer])).toEqual([
      ["Is the square root of 2 rational?", numbersNext, [], "No"],
      ["Pick the prime", null, ["4", "6", "7"], "7"],
    ]);
    expect(nextNine.blueprints).toMatchObject([{ name: "Unit test", minutes: 40, chapterIds: [numbersNext], mix: { easy: 50, medium: 50, hard: 0 } }]);

    const again = await api.post("/api/v2/academics/rollover/prepare").set(auth(admin)).send({ copyTeachers: true });
    expect(again.body.nextSections).toHaveLength(4);
    expect(await w.db.school(w.A.id, (tx) => tx.feePlan.count({ where: { schoolId: w.A.id, class: { sessionId: plan.to!.id } } }))).toBe(1);
    const counts = await w.db.school(w.A.id, async (tx) => ({
      syllabi: await tx.syllabus.count({ where: { schoolId: w.A.id, class: { sessionId: plan.to!.id } } }),
      questions: await tx.question.count({ where: { schoolId: w.A.id, class: { sessionId: plan.to!.id } } }),
      blueprints: await tx.paperBlueprint.count({ where: { schoolId: w.A.id, class: { sessionId: plan.to!.id } } }),
    }));
    expect(counts).toEqual({ syllabi: 1, questions: 2, blueprints: 1 });
    const twice = await api.get(`/api/v2/academics/structure?sessionId=${plan.to!.id}`).set(auth(admin));
    expect(twice.body.classes[0].sections[0].subjectTeachers).toEqual(nineA.subjectTeachers);
  });

  it("won't close the year while students still need a decision", async () => {
    const res = await api.post("/api/v2/academics/rollover/close").set(auth(admin));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "STUDENTS_PENDING", message: expect.stringContaining("6 students still need a decision") });
  });

  it("promotes, keeps back and marks leavers; a decision can be changed or taken back", async () => {
    const lastClass = await api
      .post("/api/v2/academics/rollover/decisions")
      .set(auth(admin))
      .send({ moves: [{ studentId: kids["Esha Roy"], action: "promote" }] });
    expect(lastClass.status).toBe(422);
    expect(lastClass.body.error.message).toContain("last class");

    const res = await api
      .post("/api/v2/academics/rollover/decisions")
      .set(auth(admin))
      .send({
        moves: [
          { studentId: kids["Bala Iyer"], action: "promote" },
          { studentId: kids["Asha Rao"], action: "promote" },
          { studentId: kids["Chetan Das"], action: "detain" },
          { studentId: kids["Dev Sen"], action: "promote", sectionId: plan.nextSections.find((s) => s.label === "10 A")!.sectionId },
          { studentId: kids["Esha Roy"], action: "leave" },
          { studentId: kids["Farhan Rao"], action: "leave" },
        ],
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    plan = res.body;
    expect(plan.counts).toEqual({ students: 6, promote: 3, detain: 1, leave: 2, pending: 0 });
    expect(where(plan, "Chetan Das")).toMatchObject({ decision: "detain", to: { label: "9 A" } });
    expect(where(plan, "Dev Sen").to?.label).toBe("10 A");
    expect(where(plan, "Esha Roy")).toMatchObject({ decision: "leave", to: null });

    // changed: Chetan is promoted after all
    plan = (
      await api
        .post("/api/v2/academics/rollover/decisions")
        .set(auth(admin))
        .send({ moves: [{ studentId: kids["Chetan Das"], action: "promote" }] })
    ).body;
    expect(where(plan, "Chetan Das")).toMatchObject({ decision: "promote", to: { label: "10 A" } });
    // taken back, then decided again
    plan = (
      await api
        .post("/api/v2/academics/rollover/decisions/undo")
        .set(auth(admin))
        .send({ studentIds: [kids["Bala Iyer"]] })
    ).body;
    expect(where(plan, "Bala Iyer")).toMatchObject({ decision: null, to: null });
    expect(plan.counts.pending).toBe(1);
    plan = (
      await api
        .post("/api/v2/academics/rollover/decisions")
        .set(auth(admin))
        .send({ moves: [{ studentId: kids["Bala Iyer"], action: "promote" }] })
    ).body;
    expect(plan.counts).toMatchObject({ promote: 4, detain: 0, leave: 2, pending: 0 });

    // still this year until the close: the lists are unchanged
    const list = await api.get("/api/v2/students").set(auth(admin));
    expect(list.body.total).toBe(6);
  });

  it("admits a student into next year ahead of the close: no class this year, a roll number at the close", async () => {
    const next = (label: string) => plan.nextSections.find((s) => s.label === label)!.sectionId;
    const body = { name: "Aaron Kapur", sectionId: next("10 A"), guardians: [{ name: "Asha Rao Parent", phone: shared, relation: "father" }] };
    const withRoll = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ ...body, rollNo: 7 });
    expect(withRoll.status).toBe(422);
    expect(withRoll.body.error.message).toBe(`Roll numbers for ${NEXT_YEAR} are given when ${THIS_YEAR.name} closes, in name order.`);
    const res = await api.post("/api/v2/students").set(auth(admin)).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ classLabel: null, rollNo: null, joining: { year: NEXT_YEAR, classLabel: "10 A" } });
    expect(res.body.admissionNo).toContain(String(START + 1));
    kids["Aaron Kapur"] = res.body.id;

    // moved between next year's sections; this year's students are placed there only by a decision
    const moved = await api
      .put(`/api/v2/students/${kids["Aaron Kapur"]}/section`)
      .set(auth(admin))
      .send({ sectionId: next("9 B") });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.joining).toEqual({ year: NEXT_YEAR, classLabel: "9 B" });
    await api
      .put(`/api/v2/students/${kids["Aaron Kapur"]}/section`)
      .set(auth(admin))
      .send({ sectionId: next("10 A") })
      .expect(200);
    const asha = await api
      .put(`/api/v2/students/${kids["Asha Rao"]}/section`)
      .set(auth(admin))
      .send({ sectionId: next("9 B") });
    expect(asha.status).toBe(422);
    expect(asha.body.error.message).toBe(`Asha Rao is studying in ${THIS_YEAR.name}. Their class in ${NEXT_YEAR} is decided in Year-end promotion.`);

    // this year's list is as it was; next year's has them, with the decisions
    expect((await api.get("/api/v2/students").set(auth(admin))).body.total).toBe(6);
    const ahead = await api.get(`/api/v2/students?sessionId=${plan.to!.id}&limit=50`).set(auth(admin));
    expect(ahead.body.items.map((s: { name: string; classLabel: string; rollNo: number | null }) => [s.name, s.classLabel, s.rollNo])).toContainEqual([
      "Aaron Kapur",
      "10 A",
      null,
    ]);
    const log = await api.get("/api/v2/audit?action=student.admit").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: "Aaron Kapur", after: { class: "10 A", rollNo: null, year: NEXT_YEAR } });

    // the family sees the child joining next year, beside the one studying now
    const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
    const phone = (await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: parents["Asha Rao"] } }))).phone!;
    await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
    await api.post("/api/v2/auth/otp/request").send({ phone }).expect(200);
    const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
    const parent = (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
    const children = await api.get("/api/v2/my/children").set(auth(parent));
    expect(children.body.map((c: { name: string; classLabel: string | null; joining: unknown }) => [c.name, c.classLabel, c.joining])).toEqual([
      ["Aaron Kapur", null, { year: NEXT_YEAR, classLabel: "10 A" }],
      ["Asha Rao", "9 A", null],
      ["Farhan Rao", "10 A", null],
    ]);
  });

  it("closes the year: next year is current, leavers have left, their parents keep read-only access for the school's window", async () => {
    const res = await api.post("/api/v2/academics/rollover/close").set(auth(admin));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({
      closed: { name: THIS_YEAR.name, status: "closed" },
      current: { name: NEXT_YEAR, status: "current" },
      promoted: 4,
      detained: 0,
      left: 2,
    });

    const list = await api.get("/api/v2/students?limit=50").set(auth(admin));
    // Aaron, admitted ahead, takes his place in name order with those promoted
    expect(list.body.items.map((s: { name: string; classLabel: string; rollNo: number }) => [s.name, s.classLabel, s.rollNo])).toEqual([
      ["Aaron Kapur", "10 A", 1],
      ["Asha Rao", "10 A", 2],
      ["Bala Iyer", "10 A", 3],
      ["Chetan Das", "10 A", 4],
      ["Dev Sen", "10 A", 5],
    ]);
    expect((await api.get(`/api/v2/students/${kids["Aaron Kapur"]}`).set(auth(admin))).body).toMatchObject({ classLabel: "10 A", rollNo: 1, joining: null });
    const esha = await api.get(`/api/v2/students/${kids["Esha Roy"]}`).set(auth(admin));
    expect(esha.body).toMatchObject({
      status: "left",
      leftOn: THIS_YEAR.endsOn,
      leftReason: "Completed Class 10",
      parentsSeeUntil: addDays(THIS_YEAR.endsOn, 90),
    });
    const access = async (name: string) =>
      (await w.db.school(w.A.id, (tx) => tx.membership.findFirst({ where: { schoolId: w.A.id, userId: parents[name] } })))?.status;
    // read-only for 90 days after the year's end (leavers.test.ts covers the window closing)
    expect(await access("Esha Roy")).toBe("active");
    expect(await access("Farhan Rao")).toBe("active");

    // the teacher's classes are next year's copies
    const mine = await api.get("/api/v2/academics/my-classes").set(auth(teacher));
    expect(
      mine.body.map((c: { label: string; kind: string; subject: { name: string } | null; students: number }) => [
        c.label,
        c.kind,
        c.subject?.name ?? null,
        c.students,
      ]),
    ).toEqual([
      ["9 A", "class_teacher", null, 0],
      ["9 A", "subject_teacher", "Mathematics", 0],
    ]);
    expect(mine.body[0].sectionId).not.toBe(sections["9 A"]);
    // the closed year can't be changed, and there's nothing left to roll over until next year is set up
    const old = await api.post("/api/v2/academics/classes").set(auth(admin)).send({ name: "Class 11", sessionId: res.body.closed.id });
    expect(old.status).toBe(409);
    const after = await api.get("/api/v2/academics/rollover").set(auth(admin));
    expect(after.body).toMatchObject({ from: { name: NEXT_YEAR }, to: null, counts: { students: 5, pending: 5 } });

    const log = await api.get("/api/v2/audit?action=session.rollover").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: NEXT_YEAR, after: { current: NEXT_YEAR, promoted: 4, left: 2 } });
  });

  it("starts the new year with last year's fee plans as drafts for the accounts office, and nothing due yet", async () => {
    const list = await api.get("/api/v2/fees/plans").set(auth(admin));
    expect(list.status).toBe(200);
    expect(list.body.session.name).toBe(NEXT_YEAR);
    expect(
      list.body.plans.map((p: { class: { name: string }; status: string; instalments: number; total: number }) => [
        p.class.name,
        p.status,
        p.instalments,
        p.total,
      ]),
    ).toEqual([
      ["Class 9", "draft", 2, 24000],
      ["Class 10", "none", 0, 0],
    ]);
    // its page in Fees: the draft with next year's dates, ready to check and publish
    const nine = list.body.plans.find((p: { class: { name: string } }) => p.class.name === "Class 9").class.id;
    const page = await api.get(`/api/v2/fees/plans/${nine}`).set(auth(admin));
    expect(page.body).toMatchObject({ status: "draft", note: "As agreed with the PTA", publishedAt: null });
    expect(page.body.instalments.map((x: { name: string; dueOn: string }) => [x.name, x.dueOn])).toEqual([
      ["Term 1", `${START + 1}-04-10`],
      ["Term 2", `${START + 1}-10-10`],
    ]);
    expect((await api.post(`/api/v2/fees/plans/${nine}/publish`).set(auth(admin))).status).toBe(201);
  });
});
