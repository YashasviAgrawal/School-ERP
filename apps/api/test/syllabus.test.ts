import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { dayOfWeek, todayIn } from "@erp/contracts";
import { createDb, hashPassword } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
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
let teacherBId = "";
let teacherBUser = "";
const classes: Record<string, string> = {};
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const templates: Record<string, string> = {};
/** the 6 A maths syllabus's topic ids by title */
const topic: Record<string, string> = {};
/** a phone for the guardian of the child in 6 B (deleted afterwards) */
const otherGuardian = `+9179${String(Date.now() % 100_000_000).padStart(8, "0")}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const yesterday = () => addDays(today(), -1);
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
/** Two weeks before today, when the year is that old: the 6 A maths syllabus starts then */
const start = () => (addDays(today(), -14) < year().from ? year().from : addDays(today(), -14));
/** Whether two full weeks have passed since the start (not so in the year's first fortnight) */
const twoWeeks = () => start() === addDays(today(), -14);
/** "Fri, 18 Dec", as the homework message gives the due day */
const shortDay = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

const maths = () => `/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.Mathematics}`;
type Chapter = { id: string; title: string; weeks: number; topics: { id: string; title: string; finishedIn: string[]; taught: boolean }[] };
type Pace = {
  section: { label: string };
  pace: { status: string; doneWeeks: number; expectedWeeks: number; topicsDone: number; topicsTotal: number; current: { title: string } | null };
  lastTaught: string | null;
};
const paceIn = (body: { sections: Pace[] }, label: string) => body.sections.find((s) => s.section.label === label)!;
const lesson = (body: object, who = teacher) => api.post("/api/v2/daily-log").set(auth(who)).send(body);
const inbox = (userId: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, userId, category: "homework" },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true, data: true },
    }),
  );

beforeAll(async () => {
  app = await startApp();
  w = await world();
  // families hear of homework as soon as it is set here (diary.test.ts covers the daily digest)
  await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { diaryDigestAt: null } }));
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" })).body.tokens
    ?.accessToken;

  // a second teacher, for English in 6 A
  const phone = `+9178${String(Date.now() % 100_000_000).padStart(8, "0")}`;
  const hash = await hashPassword(PASSWORD);
  const u = await w.db.platform((tx) => tx.user.create({ data: { name: "Teacher B", phone, passwordHash: hash } }));
  teacherBUser = u.id;
  teacherBId = (await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.teacher } }))).id;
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

  // both classes meet every day (so today is always a school day here), two periods
  const rows = [
    { kind: "period", starts: "08:00", ends: "08:40" },
    { kind: "period", starts: "08:40", ends: "09:20" },
  ];
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Everyone", days: [1, 2, 3, 4, 5, 6, 7], rows, classIds: [classes["Class 6"], classes["Class 7"]] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);

  // Teacher A teaches maths in 6 A (period 1 today); Teacher B English in 6 A (period 2); 6 B's maths has no teacher yet
  const set = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await set(`/api/v2/academics/sections/${sections["6 A"]}/subjects/${subjects.Mathematics}/teacher`, { membershipId: w.m.teacherA.id })).status).toBe(
    200,
  );
  expect((await set(`/api/v2/academics/sections/${sections["6 A"]}/subjects/${subjects.English}/teacher`, { membershipId: teacherBId })).status).toBe(200);
  const day = dayOfWeek(today());
  const slot = (section: string, body: object) => set(`/api/v2/timetable/sections/${sections[section]}/slots`, { day, ...body });
  expect((await slot("6 A", { periodNo: 1, subjectId: subjects.Mathematics, membershipId: w.m.teacherA.id })).status).toBe(200);
  expect((await slot("6 A", { periodNo: 2, subjectId: subjects.English, membershipId: teacherBId })).status).toBe(200);
  expect((await slot("6 B", { periodNo: 1, subjectId: subjects.Mathematics })).status).toBe(200);

  // the shared templates (global: removed afterwards)
  const tpl = (subject: string, title: string, chapters: { title: string; weeks: number; topics: string[] }[]) =>
    w.db.platform((tx) =>
      tx.syllabusTemplate.create({
        data: {
          board: "CBSE",
          className: "Class 6",
          subject,
          title,
          chapters: {
            create: chapters.map((ch, i) => ({
              position: i,
              title: ch.title,
              weeks: ch.weeks,
              unit: i < 2 ? "Numbers" : null,
              topics: { create: ch.topics.map((t, j) => ({ position: j, title: t })) },
            })),
          },
        },
      }),
    );
  templates.maths = (
    await tpl("Mathematics", `Maths ${w.tag}`, [
      { title: "Knowing our numbers", weeks: 2, topics: ["Comparing numbers", "Large numbers"] },
      { title: "Whole numbers", weeks: 2, topics: ["Predecessor and successor", "The number line"] },
      { title: "Playing with numbers", weeks: 1.5, topics: ["Factors and multiples"] },
    ])
  ).id;
  templates.science = (await tpl("Science", `Science ${w.tag}`, [{ title: "Food: where does it come from?", weeks: 2, topics: ["Plant parts we eat"] }])).id;

  // Aarav (who has the student login) and his parent in 6 A; Ishaan in 6 B
  const admit = async (name: string, section: string, extra: object) => {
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
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.admissionNo } }),
  );
  await admit("Ishaan Rao", "6 B", { guardians: [{ name: "Guardian of Ishaan", phone: otherGuardian.replace("+91", ""), relation: "guardian" }] });

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const pphone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${pphone}`, `erp:auth:otp:hour:${pphone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone: pphone });
  const code = /(\d{6})/.exec(sms.lastTo(pphone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone: pphone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  // after the schools: teacher B's membership goes with school A first
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform(async (tx) => {
    await tx.user.deleteMany({ where: { OR: [{ id: teacherBUser || undefined }, { phone: otherGuardian }] } });
    await tx.syllabusTemplate.deleteMany({ where: { id: { in: Object.values(templates) } } });
  });
  await db.disconnect();
  await app?.close();
});

describe("templates", () => {
  it("lists the ones for the class and subject first; only the syllabus planner sees them", async () => {
    const r = await api.get("/api/v2/syllabus/templates").query({ classId: classes["Class 6"], subjectId: subjects.Mathematics }).set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const mine = r.body.filter((t: { title: string }) => t.title.endsWith(w.tag));
    // the matching ones (others may be in the shared table too) come before the rest
    const firstOther = r.body.findIndex((t: { match: boolean }) => !t.match);
    const matching = firstOther === -1 ? r.body : r.body.slice(0, firstOther);
    expect(matching.map((t: { id: string }) => t.id)).toContain(templates.maths);
    expect(r.body.slice(matching.length).every((t: { match: boolean }) => !t.match)).toBe(true);
    expect(mine.find((t: { id: string }) => t.id === templates.maths)).toEqual({
      id: templates.maths,
      board: "CBSE",
      className: "Class 6",
      subject: "Mathematics",
      title: `Maths ${w.tag}`,
      notes: null,
      chapterCount: 3,
      topicCount: 5,
      weeks: 5.5,
      match: true,
    });
    expect(mine.find((t: { id: string }) => t.id === templates.science).match).toBe(false);

    const found = await api
      .get("/api/v2/syllabus/templates")
      .query({ q: `science ${w.tag}` })
      .set(auth(admin));
    expect(found.body.map((t: { id: string }) => t.id)).toEqual([templates.science]);

    const one = await api.get(`/api/v2/syllabus/templates/${templates.maths}`).set(auth(admin));
    expect(one.body.chapters[0]).toEqual({ unit: "Numbers", title: "Knowing our numbers", weeks: 2, topics: ["Comparing numbers", "Large numbers"] });
    expect((await api.get(`/api/v2/syllabus/templates/${w.A.id}`).set(auth(admin))).status).toBe(404);

    expect((await api.get("/api/v2/syllabus/templates").set(auth(teacher))).status).toBe(403);
    expect((await api.get("/api/v2/syllabus").set(auth(adminB))).body.error.code).toBe("MODULE_DISABLED");
  });
});

describe("a class's syllabus", () => {
  it("is copied from a template; every section starts on it", async () => {
    const r = await api.post(`${maths()}/adopt`).set(auth(admin)).send({ templateId: templates.maths });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      class: { name: "Class 6" },
      subject: { name: "Mathematics" },
      template: { id: templates.maths, title: `Maths ${w.tag}`, board: "CBSE" },
      startsOn: year().from,
      startsOnSet: false,
      yearEndsOn: year().to,
      canEdit: true,
    });
    expect(r.body.chapters.map((c: Chapter) => [c.title, c.weeks, c.topics.length])).toEqual([
      ["Knowing our numbers", 2, 2],
      ["Whole numbers", 2, 2],
      ["Playing with numbers", 1.5, 1],
    ]);
    // each chapter's "finished by" follows the one before it: 2 weeks of a seven-day class is 14 school days
    expect(r.body.chapters[0].plannedBy).toBe(addDays(year().from, 13));
    expect(r.body.sections.map((s: Pace) => s.section.label)).toEqual(["6 A", "6 B"]);
    expect(paceIn(r.body, "6 A").pace).toMatchObject({ topicsDone: 0, topicsTotal: 5, current: { title: "Knowing our numbers" } });
    for (const ch of r.body.chapters as Chapter[]) for (const t of ch.topics) topic[t.title] = t.id;

    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "syllabus.adopt" } }));
    expect(audit).toMatchObject({ subject: "Class 6 Mathematics", after: { template: `CBSE Maths ${w.tag}`, chapters: 3, topics: 5, weeks: 5.5 } });
  });

  it("is edited as written: chapters and topics keep their ids", async () => {
    const now = (await api.get(maths()).set(auth(admin))).body as { chapters: Chapter[] };
    const [one, two, three] = now.chapters;
    const body = {
      startsOn: start(),
      chapters: [
        { id: one!.id, title: one!.title, weeks: 2, unit: "Numbers", topics: one!.topics.map((t) => ({ id: t.id, title: t.title })) },
        {
          id: two!.id,
          title: "Whole numbers",
          weeks: 2,
          unit: "Numbers",
          topics: [
            { id: two!.topics[0]!.id, title: "Predecessor and successor" },
            { id: two!.topics[1]!.id, title: "Whole numbers on the number line" },
          ],
        },
        { id: three!.id, title: three!.title, weeks: 1.5, topics: [...three!.topics.map((t) => ({ id: t.id, title: t.title })), { title: "Prime numbers" }] },
      ],
    };
    const r = await api.put(maths()).set(auth(admin)).send(body);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ startsOn: start(), startsOnSet: true });
    expect(r.body.chapters[1].topics[1]).toMatchObject({ id: topic["The number line"], title: "Whole numbers on the number line" });
    expect(r.body.chapters[2].topics.map((t: { title: string }) => t.title)).toEqual(["Factors and multiples", "Prime numbers"]);
    for (const ch of r.body.chapters as Chapter[]) for (const t of ch.topics) topic[t.title] = t.id;
    // two weeks in and nothing logged yet: not started (rather than behind)
    if (twoWeeks()) expect(paceIn(r.body, "6 A").pace).toMatchObject({ status: "not_started", expectedWeeks: 2, doneWeeks: 0 });

    const bad = async (b: object) => (await api.put(maths()).set(auth(admin)).send(b)).body.error?.message;
    expect(await bad({ ...body, startsOn: addDays(year().to, 1) })).toBe(
      `Start within ${year().from.slice(0, 4)}-${year().to.slice(2, 4)} (${year().from} to ${year().to}).`,
    );
    expect(await bad({ chapters: [{ title: "Half", weeks: 0.7, topics: [] }] })).toMatch(/half weeks/);
    expect(
      (
        await api
          .put(maths())
          .set(auth(admin))
          .send({ chapters: [{ title: "X", weeks: 1, topics: [{ id: w.A.id, title: "Y" }] }] })
      ).status,
    ).toBe(404);
    expect(await bad({ chapters: [] })).toBe("chapters: Add a chapter.");

    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "syllabus.update" } }));
    // the audit keeps what changed: a topic more and the start
    expect(audit).toMatchObject({ before: { topics: 5 }, after: { topics: 6, starts: start() } });
  });

  it("is made from scratch on first save, and removed while nothing has been taught from it", async () => {
    const science = `/api/v2/syllabus/classes/${classes["Class 7"]}/subjects/${subjects.Science}`;
    expect((await api.get(science).set(auth(admin))).status).toBe(404);
    const made = await api
      .put(science)
      .set(auth(admin))
      .send({ chapters: [{ title: "Nutrition in plants", weeks: 2.5, topics: [{ title: "Photosynthesis" }] }] });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    expect(made.body).toMatchObject({ template: null, startsOnSet: false, chapters: [{ title: "Nutrition in plants", weeks: 2.5 }] });
    expect((await api.delete(science).set(auth(admin))).status).toBe(200);
    expect((await api.get(science).set(auth(admin))).status).toBe(404);
    const actions = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: { in: ["syllabus.create", "syllabus.delete"] } }, select: { action: true, subject: true } }),
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        { action: "syllabus.create", subject: "Class 7 Science" },
        { action: "syllabus.delete", subject: "Class 7 Science" },
      ]),
    );
  });
});

describe("the pacing board", () => {
  it("shows the principal every class and subject; a teacher only what they teach", async () => {
    const all = await api.get("/api/v2/syllabus").set(auth(admin));
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.canEdit).toBe(true);
    expect(all.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 6", "Class 7"]);
    const six = all.body.classes[0].subjects.find((x: { subject: { name: string } }) => x.subject.name === "Mathematics");
    expect(six).toMatchObject({ template: `Maths ${w.tag}`, chapters: 3, topics: 6, weeks: 5.5 });
    expect(six.sections).toHaveLength(2);
    // three subjects in two sections of two classes; one class subject has a syllabus
    expect(all.body.totals.no_plan).toBe(10);

    const mine = await api.get("/api/v2/syllabus").set(auth(teacher));
    expect(mine.body.canEdit).toBe(false);
    expect(
      mine.body.classes.map((k: { name: string; subjects: { subject: { name: string }; sections: Pace[] }[] }) => [
        k.name,
        k.subjects.map((x) => [x.subject.name, x.sections.map((s) => s.section.label)]),
      ]),
    ).toEqual([["Class 6", [["Mathematics", ["6 A"]]]]]);
    expect((await api.get(maths()).set(auth(teacher))).body.sections.map((s: Pace) => s.section.label)).toEqual(["6 A"]);
    expect((await api.get(`/api/v2/syllabus/classes/${classes["Class 6"]}/subjects/${subjects.Science}`).set(auth(teacher))).status).toBe(404);
    expect(
      (
        await api
          .put(maths())
          .set(auth(teacher))
          .send({ chapters: [{ title: "Mine", weeks: 1, topics: [] }] })
      ).status,
    ).toBe(403);
  });
});

describe("the daily log", () => {
  it("shows a teacher today's periods to log, and suggests the next topics", async () => {
    const day = await api.get("/api/v2/daily-log/mine").set(auth(teacher));
    expect(day.status, JSON.stringify(day.body)).toBe(200);
    expect(day.body).toMatchObject({ date: today(), closed: null, logged: 0, toLog: 1, extra: [] });
    expect(day.body.periods).toEqual([
      expect.objectContaining({
        section: { id: sections["6 A"], label: "6 A" },
        subject: { id: subjects.Mathematics, name: "Mathematics" },
        periodNo: 1,
        starts: "08:00",
        log: null,
        canLog: true,
      }),
    ]);
    // what they teach this year, for homework set on its own
    expect(day.body.teaches).toEqual([{ section: { id: sections["6 A"], label: "6 A" }, subject: { id: subjects.Mathematics, name: "Mathematics" } }]);

    const form = await api.get("/api/v2/daily-log/form").query({ sectionId: sections["6 A"], date: today(), periodNo: 1 }).set(auth(teacher));
    expect(form.status, JSON.stringify(form.body)).toBe(200);
    expect(form.body).toMatchObject({ subject: { name: "Mathematics" }, periodNo: 1, log: null, canLog: true });
    expect(form.body.next).toEqual([topic["Comparing numbers"], topic["Large numbers"]]);
    // English isn't theirs to log
    const english = await api.get("/api/v2/daily-log/form").query({ sectionId: sections["6 A"], date: today(), periodNo: 2 }).set(auth(teacher));
    expect(english.status).toBe(404);
    expect((await api.get("/api/v2/daily-log/mine").set(auth(student))).status).toBe(403);
  });

  it("moves the section's pace as topics are finished", async () => {
    // yesterday: started the first chapter, finished its first topic
    const first = await lesson({
      sectionId: sections["6 A"],
      subjectId: subjects.Mathematics,
      date: yesterday(),
      periodNo: 1,
      topics: [{ topicId: topic["Comparing numbers"], finished: true }, { topicId: topic["Large numbers"] }],
      notes: "Most of the class could compare 6-digit numbers.",
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({
      section: { label: "6 A" },
      subject: { name: "Mathematics" },
      date: yesterday(),
      periodNo: 1,
      teacher: "Teacher A",
      notes: "Most of the class could compare 6-digit numbers.",
      homework: null,
      mine: true,
      topics: [
        { title: "Comparing numbers", chapter: "Knowing our numbers", finished: true },
        { title: "Large numbers", chapter: "Knowing our numbers", finished: false },
      ],
    });
    let pace = paceIn((await api.get(maths()).set(auth(admin))).body, "6 A");
    expect(pace).toMatchObject({ lastTaught: yesterday(), pace: { topicsDone: 1, doneWeeks: 1, current: { title: "Knowing our numbers" } } });
    if (twoWeeks()) expect(pace.pace.status).toBe("behind");

    // today: the chapter is finished, with homework
    const due = addDays(today(), 2);
    const second = await lesson({
      sectionId: sections["6 A"],
      subjectId: subjects.Mathematics,
      date: today(),
      periodNo: 1,
      topics: [{ topicId: topic["Large numbers"], finished: true }],
      homework: { title: "Exercise 1.2, questions 1 to 5", dueOn: due },
    });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.homework).toMatchObject({
      title: "Exercise 1.2, questions 1 to 5",
      setOn: today(),
      dueOn: due,
      fromLog: true,
      setBy: "Teacher A",
      files: [],
    });
    const detail = (await api.get(maths()).set(auth(admin))).body;
    pace = paceIn(detail, "6 A");
    expect(pace.pace).toMatchObject({ topicsDone: 2, doneWeeks: 2, current: { title: "Whole numbers" } });
    if (twoWeeks()) expect(pace.pace.status).toBe("on_track");
    expect(paceIn(detail, "6 B").pace.topicsDone).toBe(0);
    expect(detail.chapters[0].topics).toEqual([
      { id: topic["Comparing numbers"], title: "Comparing numbers", finishedIn: ["6 A"], taught: true },
      { id: topic["Large numbers"], title: "Large numbers", finishedIn: ["6 A"], taught: true },
    ]);

    // the day is logged; the form now suggests the next chapter
    const day = await api.get("/api/v2/daily-log/mine").set(auth(teacher));
    expect(day.body).toMatchObject({ logged: 1, toLog: 0 });
    expect(day.body.periods[0].log).toMatchObject({ topics: 1, finished: 1, homework: true, teacher: "Teacher A" });
    const form = await api.get("/api/v2/daily-log/form").query({ sectionId: sections["6 A"], date: today(), periodNo: 1 }).set(auth(teacher));
    // editing today's log, the topics stand as they were before it
    expect(form.body.log).toMatchObject({ id: second.body.id });
    expect(form.body.chapters[0].topics.map((t: object) => t)).toEqual([
      { id: topic["Comparing numbers"], title: "Comparing numbers", finishedOn: yesterday(), taughtOn: yesterday() },
      { id: topic["Large numbers"], title: "Large numbers", finishedOn: null, taughtOn: yesterday() },
    ]);
    const extra = await api
      .get("/api/v2/daily-log/form")
      .query({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, date: today() })
      .set(auth(teacher));
    expect(extra.body).toMatchObject({ periodNo: null, log: null, canLog: true });
    expect(extra.body.next).toEqual([topic["Predecessor and successor"], topic["Whole numbers on the number line"]]);
  });

  it("sends the lesson's homework to the section's parents and students, once", async () => {
    const due = addDays(today(), 2);
    const message = { title: "Mathematics homework for 6 A", body: `Exercise 1.2, questions 1 to 5. Due ${shortDay(due)}.` };
    const toParent = await inbox(w.people.parent.id);
    expect(toParent).toEqual([expect.objectContaining(message)]);
    expect(await inbox(w.people.student.id)).toEqual([expect.objectContaining(message)]);
    const other = await w.db.platform((tx) => tx.user.findFirst({ where: { phone: otherGuardian }, select: { id: true } }));
    expect(await inbox(other!.id)).toEqual([]);

    // logging the period again changes it, without telling anyone twice
    const again = await lesson({
      sectionId: sections["6 A"],
      subjectId: subjects.Mathematics,
      date: today(),
      periodNo: 1,
      topics: [{ topicId: topic["Large numbers"], finished: true }],
      notes: "Revised place value first.",
      homework: { title: "Exercise 1.2, questions 1 to 6", dueOn: due },
    });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ notes: "Revised place value first.", homework: { title: "Exercise 1.2, questions 1 to 6" } });
    expect(await inbox(w.people.parent.id)).toHaveLength(1);

    const inApp = await api.get("/api/v2/notifications").set(auth(parent));
    expect(inApp.body.items[0]).toMatchObject({ category: "homework", ...message });
  });

  it("lets families see their child's homework and what was taught", async () => {
    for (const who of [parent, student]) {
      const r = await api.get("/api/v2/my/homework").set(auth(who));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.student).toMatchObject({ name: "Aarav Gupta", section: "6 A" });
      expect(r.body.items).toEqual([
        expect.objectContaining({ title: "Exercise 1.2, questions 1 to 6", subject: { id: subjects.Mathematics, name: "Mathematics" }, mine: false }),
      ]);
      expect(r.body.taught).toEqual([
        { date: today(), lessons: [{ subject: "Mathematics", topics: ["Large numbers"] }] },
        { date: yesterday(), lessons: [{ subject: "Mathematics", topics: ["Comparing numbers", "Large numbers"] }] },
      ]);
    }
    expect((await api.get("/api/v2/my/homework").set(auth(teacher))).status).toBe(404);
  });

  it("keeps each period to the teacher who logged it, and checks the day and the topics", async () => {
    // Teacher B teaches English in 6 A, not maths
    const base = { sectionId: sections["6 A"], date: today(), periodNo: 1, topics: [] };
    expect((await lesson({ ...base, subjectId: subjects.Mathematics }, teacherB)).status).toBe(404);
    const taken = await lesson({ ...base, subjectId: subjects.English }, teacherB);
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatchObject({ code: "LOGGED_BY_ANOTHER", message: "Teacher A has already logged this period." });
    expect((await lesson({ ...base, periodNo: 2, subjectId: subjects.English }, teacherB)).status).toBe(201);

    const maths6A = { sectionId: sections["6 A"], subjectId: subjects.Mathematics, periodNo: 1, topics: [] };
    expect((await lesson({ ...maths6A, date: addDays(today(), 1) })).body.error.message).toBe("Lessons are logged on the day or after, not before.");
    expect((await lesson({ ...maths6A, date: addDays(year().from, -1) })).body.error.message).toMatch(/^6 A has no lessons on .*: Outside the /);
    // a topic from another syllabus, or none
    expect((await lesson({ ...maths6A, date: yesterday(), topics: [{ topicId: w.A.id }] })).status).toBe(404);
    expect((await lesson({ ...maths6A, subjectId: null, date: yesterday(), topics: [{ topicId: topic["Prime numbers"] }] }, admin)).body.error.message).toBe(
      "Pick the subject the topics belong to.",
    );
    // 6 B isn't theirs
    expect((await lesson({ ...maths6A, sectionId: sections["6 B"], date: today() })).status).toBe(404);
  });

  it("shows the principal every period of the day, logged or not", async () => {
    const r = await api.get("/api/v2/daily-log/review").set(auth(admin));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.totals).toEqual({ periods: 3, logged: 2, missing: 1, homework: 1 });
    expect(
      r.body.teachers.map((t: { name: string; periods: number; logged: number; missing: unknown[] }) => [t.name, t.periods, t.logged, t.missing.length]),
    ).toEqual([
      ["No teacher set", 1, 0, 1],
      ["Teacher A", 1, 1, 0],
      ["Teacher B", 1, 1, 0],
    ]);
    expect(r.body.teachers[0].missing[0]).toMatchObject({ section: { label: "6 B" }, subject: { name: "Mathematics" }, periodNo: 1 });
    expect(r.body.logs.map((l: { section: { label: string }; periodNo: number; teacher: string }) => [l.section.label, l.periodNo, l.teacher])).toEqual([
      ["6 A", 1, "Teacher A"],
      ["6 A", 2, "Teacher B"],
    ]);
    const one = await api.get("/api/v2/daily-log/review").query({ sectionId: sections["6 B"] }).set(auth(admin));
    expect(one.body.totals).toEqual({ periods: 1, logged: 0, missing: 1, homework: 0 });
    expect((await api.get("/api/v2/daily-log/review").set(auth(teacher))).status).toBe(403);
  });
});

describe("homework on its own", () => {
  it("is set, changed and removed by the teacher who set it", async () => {
    const due = addDays(today(), 3);
    const made = await api
      .post("/api/v2/homework")
      .set(auth(teacher))
      .send({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, title: "Learn the 13 times table", details: "Say it aloud at home.", dueOn: due });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body).toMatchObject({
      title: "Learn the 13 times table",
      details: "Say it aloud at home.",
      setOn: today(),
      dueOn: due,
      fromLog: false,
      mine: true,
    });
    expect(await inbox(w.people.parent.id)).toHaveLength(2);

    const id = made.body.id as string;
    const body = { sectionId: sections["6 A"], subjectId: subjects.Mathematics, title: "Learn the 13 and 14 times tables", dueOn: due };
    expect((await api.patch(`/api/v2/homework/${id}`).set(auth(teacherB)).send(body)).status).toBe(403);
    const changed = await api.patch(`/api/v2/homework/${id}`).set(auth(teacher)).send(body);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body).toMatchObject({ title: "Learn the 13 and 14 times tables", details: null });
    expect(await inbox(w.people.parent.id)).toHaveLength(2);

    const bad = async (b: object) =>
      (
        await api
          .post("/api/v2/homework")
          .set(auth(teacher))
          .send({ sectionId: sections["6 A"], subjectId: subjects.Mathematics, title: "X", ...b })
      ).body.error;
    expect((await bad({ dueOn: yesterday() })).message).toBe("The due date can't be before the day it is set.");
    expect((await bad({ attachments: [{ fileId: w.A.id }] })).code).toBe("NOT_FOUND");
    expect((await bad({ sectionId: sections["6 B"] })).code).toBe("NOT_FOUND");
    expect((await bad({ subjectId: w.A.id })).message).toBe("6 A doesn't study that subject this year.");

    // the teacher's list is their own sections'; the principal sees every section's
    const theirs = await api.get("/api/v2/homework").set(auth(teacherB));
    expect(theirs.body.items.map((h: { title: string; mine: boolean }) => [h.title, h.mine])).toEqual([
      ["Learn the 13 and 14 times tables", false],
      ["Exercise 1.2, questions 1 to 6", false],
    ]);
    expect((await api.get("/api/v2/homework").query({ sectionId: sections["6 B"] }).set(auth(teacher))).status).toBe(404);
    expect((await api.get("/api/v2/homework").query({ sectionId: sections["6 B"] }).set(auth(admin))).body.items).toEqual([]);

    expect((await api.delete(`/api/v2/homework/${id}`).set(auth(teacherB))).status).toBe(403);
    expect((await api.delete(`/api/v2/homework/${id}`).set(auth(teacher))).status).toBe(200);
    const audit = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({
        where: { schoolId: w.A.id, action: { startsWith: "homework." } },
        orderBy: { createdAt: "asc" },
        select: { action: true, subject: true },
      }),
    );
    expect(audit).toEqual([
      { action: "homework.create", subject: "6 A: Learn the 13 times table" },
      { action: "homework.delete", subject: "6 A: Learn the 13 and 14 times tables" },
    ]);
  });

  it("carries a photo or a PDF, posted by the office, to the families", async () => {
    const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
    const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;
    const upload = async (who: string, contentType: string, bytes: Buffer, name: string) => {
      const t = await api.post("/api/v2/uploads").set(auth(who)).send({ purpose: "homework-attachment", contentType, size: bytes.length, name });
      expect(t.status, JSON.stringify(t.body)).toBe(201);
      expect((await api.put(pathOf(t.body.url)).set("content-type", contentType).send(bytes)).status).toBe(201);
      return { key: t.body.key as string, contentType, size: bytes.length, name };
    };
    const files = [await upload(admin, "application/pdf", PDF, "Picnic consent form.pdf"), await upload(admin, "image/png", PNG, "Route map.png")];
    const made = await api
      .post("/api/v2/homework")
      .set(auth(admin))
      .send({ kind: "note", sectionId: sections["6 A"], subjectId: null, title: "Picnic on Friday", attachments: files });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.files.map((f: { name: string; contentType: string }) => [f.name, f.contentType])).toEqual([
      ["Picnic consent form.pdf", "application/pdf"],
      ["Route map.png", "image/png"],
    ]);

    // the family sees the note with both files, and can open them
    const mine = await api.get("/api/v2/my/homework").set(auth(parent));
    const note = mine.body.items.find((h: { title: string }) => h.title === "Picnic on Friday");
    expect(note).toMatchObject({ kind: "note", subject: null, setBy: expect.any(String) });
    expect(note.files).toHaveLength(2);
    const got = await api.get(pathOf(note.files[0].url));
    expect(got.status).toBe(200);
    expect(Buffer.from(got.body).subarray(0, 5).toString()).toBe("%PDF-");

    // a file from another school's folder isn't taken
    const foreign = { key: `schools/${w.B.id}/homework-attachment/x.pdf`, contentType: "application/pdf", size: PDF.length, name: "x.pdf" };
    const refused = await api
      .post("/api/v2/homework")
      .set(auth(admin))
      .send({ kind: "note", sectionId: sections["6 A"], subjectId: null, title: "Not this", attachments: [foreign] });
    expect(refused.status).toBe(403);

    expect((await api.delete(`/api/v2/homework/${made.body.id}`).set(auth(admin))).status).toBe(200);
  });

  it("is an add-on: a school without the homework module gets neither homework nor the daily log", async () => {
    for (const path of ["/api/v2/homework", "/api/v2/daily-log/review", "/api/v2/daily-log/mine"]) {
      expect((await api.get(path).set(auth(adminB))).body.error?.code, path).toBe("MODULE_DISABLED");
    }
  });
});

describe("what has been taught", () => {
  it("can be renamed or moved, but not removed or replaced", async () => {
    const now = (await api.get(maths()).set(auth(admin))).body as { startsOn: string; chapters: Chapter[] };
    const asInput = (chs: Chapter[]) =>
      chs.map((ch) => ({ id: ch.id, title: ch.title, weeks: ch.weeks, topics: ch.topics.map((t) => ({ id: t.id, title: t.title })) }));
    const [one, ...rest] = now.chapters;

    // dropping a taught topic
    const dropped = await api
      .put(maths())
      .set(auth(admin))
      .send({
        startsOn: now.startsOn,
        chapters: [{ ...asInput([one!])[0], topics: [{ id: topic["Large numbers"], title: "Large numbers" }] }, ...asInput(rest)],
      });
    expect(dropped.status).toBe(409);
    expect(dropped.body.error).toMatchObject({
      code: "TOPIC_TAUGHT",
      message: '"Comparing numbers" has been taught in 6 A, so it can\'t be removed. Rename it or move it to another chapter instead.',
    });

    // moving both taught topics into a renamed first chapter of a new layout, and removing the old chapter
    const moved = await api
      .put(maths())
      .set(auth(admin))
      .send({
        startsOn: now.startsOn,
        chapters: [{ title: "Numbers all around us", weeks: 2, topics: one!.topics.map((t) => ({ id: t.id, title: t.title })) }, ...asInput(rest)],
      });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.chapters[0]).toMatchObject({
      title: "Numbers all around us",
      topics: [{ id: topic["Comparing numbers"], finishedIn: ["6 A"] }, { id: topic["Large numbers"] }],
    });
    expect(moved.body.chapters[0].id).not.toBe(one!.id);
    expect(moved.body.chapters).toHaveLength(3);
    expect(paceIn(moved.body, "6 A").pace.topicsDone).toBe(2);

    const replaced = await api.post(`${maths()}/adopt`).set(auth(admin)).send({ templateId: templates.maths });
    expect(replaced.status).toBe(409);
    expect(replaced.body.error.code).toBe("SYLLABUS_TAUGHT");
    expect((await api.delete(maths()).set(auth(admin))).body.error.code).toBe("SYLLABUS_TAUGHT");
  });

  it("goes when its lesson is removed; the lesson's homework stays", async () => {
    const day = (await api.get("/api/v2/daily-log/review").set(auth(admin))).body;
    const mine = day.logs.find((l: { teacher: string }) => l.teacher === "Teacher A");
    expect((await api.delete(`/api/v2/daily-log/${mine.id}`).set(auth(teacherB))).status).toBe(403);
    expect((await api.delete(`/api/v2/daily-log/${mine.id}`).set(auth(teacher))).status).toBe(200);
    expect((await api.delete(`/api/v2/daily-log/${mine.id}`).set(auth(teacher))).status).toBe(404);

    const after = (await api.get(maths()).set(auth(admin))).body;
    // "Large numbers" was finished today only
    expect(paceIn(after, "6 A").pace.topicsDone).toBe(1);
    const homework = (await api.get("/api/v2/homework").set(auth(teacher))).body.items;
    expect(homework).toEqual([expect.objectContaining({ title: "Exercise 1.2, questions 1 to 6", fromLog: false })]);
    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "lesson.delete" } }));
    expect(audit).toMatchObject({ subject: "6 A Mathematics", before: { date: today(), period: 1, teacher: "Teacher A" } });
  });
});
