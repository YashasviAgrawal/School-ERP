import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { LessonsService } from "../src/syllabus/lessons.service";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * The diary: Homework, Classwork and Notes (a note with no subject is the
 * class teacher's, to the whole section); families hear once a day at the
 * school's digest time, or as soon as something is posted; parents may tap
 * Seen when the school asks, and staff see how many have.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let svc: LessonsService;
let admin: string;
let teacher: string;
let parent: string;
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const students: Record<string, string> = {};
const stamp = String(Date.now() % 100_000_000).padStart(8, "0");
const ishaanParent = `+9177${stamp}`;
const riyaParent = `+9176${stamp}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const post = (token: string, body: object) => api.post("/api/v2/homework").set(auth(token)).send(body);
const inbox = (phone: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, category: "homework", user: { phone } },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true },
    }),
  );
type Item = {
  id: string;
  title: string;
  kind: string;
  told: boolean;
  dueOn: string | null;
  subject: { name: string } | null;
  seen: unknown;
  seenByMe: unknown;
};
const staffList = async () => (await api.get("/api/v2/homework").set(auth(admin))).body.items as Item[];

let note: Item;
let classwork: Item;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  svc = app.get(LessonsService);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const x of k.sections) sections[`6 ${x.name}`] = x.id;
  for (const x of s.body.subjects) subjects[x.name] = x.id;
  const classId = s.body.classes[0].id;
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Everyone", days: [1, 2, 3, 4, 5, 6, 7], rows: [{ kind: "period", starts: "08:00", ends: "08:40" }], classIds: [classId] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);

  // Teacher A: class teacher of 6 A, and the maths teacher of 6 B
  const set = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await set(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: w.m.teacherA.id })).status).toBe(200);
  expect((await set(`/api/v2/academics/sections/${sections["6 B"]}/subjects/${subjects.Mathematics}/teacher`, { membershipId: w.m.teacherA.id })).status).toBe(
    200,
  );
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;

  const admit = async (name: string, section: string, name2: string, phone: string) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({
        name,
        sectionId: sections[section],
        admissionDate: year().from,
        guardians: [{ name: name2, phone: phone.replace("+91", ""), relation: "father" }],
      });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    students[name] = r.body.id;
  };
  await admit("Aarav Gupta", "6 A", "Parent of two", w.people.parent.phone!);
  await admit("Ishaan Rao", "6 A", "Ishaan's father", ishaanParent);
  await admit("Riya Sen", "6 B", "Riya's father", riyaParent);

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const pphone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${pphone}`, `erp:auth:otp:hour:${pphone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone: pphone });
  const code = /(\d{6})/.exec(sms.lastTo(pphone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone: pphone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: [ishaanParent, riyaParent] } } }));
  await w?.cleanup();
  await app?.close();
});

describe("diary settings", () => {
  it("start with a digest at 6 pm and no Seen, and only whoever manages settings changes them", async () => {
    const r = await api.get("/api/v2/homework/settings").set(auth(teacher));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ digestAt: "18:00", askSeen: false });
    expect((await api.put("/api/v2/homework/settings").set(auth(teacher)).send({ digestAt: null, askSeen: true })).status).toBe(403);
    expect((await api.put("/api/v2/homework/settings").set(auth(admin)).send({ digestAt: "25:00", askSeen: false })).status).toBe(422);
    // the same again changes nothing and logs nothing
    expect((await api.put("/api/v2/homework/settings").set(auth(admin)).send({ digestAt: "18:00", askSeen: false })).body).toEqual({
      digestAt: "18:00",
      askSeen: false,
    });
    const logged = await w.db.school(w.A.id, (tx) => tx.auditLog.count({ where: { schoolId: w.A.id, action: "diary.settings" } }));
    expect(logged).toBe(0);
  });
});

describe("posting to the diary", () => {
  it("has homework, classwork and notes; only homework is due", async () => {
    const hw = await post(teacher, { sectionId: sections["6 B"], subjectId: subjects.Mathematics, title: "Exercise 4.2", dueOn: addDays(today(), 2) });
    expect(hw.status, JSON.stringify(hw.body)).toBe(201);
    expect(hw.body).toMatchObject({ kind: "homework", dueOn: addDays(today(), 2), told: false, seen: null });
    const cw = await post(teacher, {
      kind: "classwork",
      sectionId: sections["6 B"],
      subjectId: subjects.Mathematics,
      title: "Fractions on the number line",
      dueOn: addDays(today(), 2),
    });
    expect(cw.status).toBe(201);
    expect(cw.body).toMatchObject({ kind: "classwork", dueOn: null, told: false });
    classwork = cw.body;
  });

  it("lets a class teacher write a note to the whole section, and no one else's", async () => {
    // the app offers the note for the sections they are class teacher of
    const day = await api.get("/api/v2/daily-log/mine").set(auth(teacher));
    expect(day.body.classTeacherOf).toEqual([{ id: sections["6 A"], label: "6 A" }]);
    expect(day.body.teaches.map((x: { section: { label: string }; subject: { name: string } }) => `${x.section.label} ${x.subject.name}`)).toEqual([
      "6 B Mathematics",
    ]);
    const n = await post(teacher, { kind: "note", sectionId: sections["6 A"], title: "Bring art material on Monday" });
    expect(n.status, JSON.stringify(n.body)).toBe(201);
    expect(n.body).toMatchObject({ kind: "note", subject: null, section: { label: "6 A" } });
    note = n.body;
    // in 6 B they teach maths only
    expect((await post(teacher, { kind: "note", sectionId: sections["6 B"], title: "Not theirs" })).status).toBe(404);
    // the office posts to any section and subject
    const office = await post(admin, { sectionId: sections["6 B"], subjectId: subjects.English, title: "Read chapter 3", dueOn: addDays(today(), 1) });
    expect(office.status).toBe(201);
  });

  it("tells no one yet: the posts wait for the digest", async () => {
    expect(await inbox(w.people.parent.phone!)).toEqual([]);
    expect((await staffList()).every((h) => !h.told)).toBe(true);
    // families see them in the app already
    const mine = await api.get("/api/v2/my/homework").set(auth(parent));
    expect(mine.body.items.map((h: Item) => h.title)).toEqual(["Bring art material on Monday"]);
  });
});

describe("the daily digest", () => {
  it("waits for the school's time", async () => {
    await svc.sendDigests(new Date(`${today()}T06:30:00Z`)); // 12:00 in India
    expect((await staffList()).every((h) => !h.told)).toBe(true);
    expect(await inbox(w.people.parent.phone!)).toEqual([]);
  });

  it("then sends each family one message for each child, with everything posted, once", async () => {
    await svc.sendDigests(new Date(`${today()}T13:00:00Z`)); // 18:30 in India
    expect((await staffList()).every((h) => h.told)).toBe(true);
    expect(await inbox(w.people.parent.phone!)).toEqual([{ title: "Today's diary for Aarav", body: "Class teacher note: Bring art material on Monday" }]);
    expect(await inbox(ishaanParent)).toEqual([{ title: "Today's diary for Ishaan", body: "Class teacher note: Bring art material on Monday" }]);
    const riya = await inbox(riyaParent);
    expect(riya).toHaveLength(1);
    expect(riya[0]!.title).toBe("Today's diary for Riya");
    expect(riya[0]!.body).toMatch(
      /^Mathematics homework: Exercise 4\.2 \(due .+\) · Mathematics classwork: Fractions on the number line · English homework: Read chapter 3 \(due .+\)$/,
    );
    await svc.sendDigests(new Date(`${today()}T13:05:00Z`));
    expect(await inbox(riyaParent)).toHaveLength(1);
  });

  it("goes as soon as something is posted when the school has no digest time", async () => {
    const r = await api.put("/api/v2/homework/settings").set(auth(admin)).send({ digestAt: null, askSeen: false });
    expect(r.body).toEqual({ digestAt: null, askSeen: false });
    const hw = await post(teacher, { sectionId: sections["6 B"], subjectId: subjects.Mathematics, title: "Exercise 4.3" });
    expect(hw.body.told).toBe(true);
    expect((await inbox(riyaParent)).at(-1)).toEqual({ title: "Mathematics homework for 6 B", body: "Exercise 4.3." });
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "diary.settings" } }));
    // only what changed is kept
    expect(log).toMatchObject({ before: { digestAt: "18:00" }, after: { digestAt: null } });
    expect(log!.after).not.toHaveProperty("askSeen");
  });
});

describe("Seen", () => {
  it("is only asked for when the school wants it", async () => {
    const r = await api.post(`/api/v2/my/homework/${note.id}/seen`).set(auth(parent)).send({ studentId: students["Aarav Gupta"] });
    expect(r.status).toBe(422);
    expect((await api.put("/api/v2/homework/settings").set(auth(admin)).send({ digestAt: "18:00", askSeen: true })).status).toBe(200);
  });

  it("is tapped by a family for their own child's posts, once", async () => {
    const seen = (id: string, studentId: string, token = parent) => api.post(`/api/v2/my/homework/${id}/seen`).set(auth(token)).send({ studentId });
    expect((await seen(note.id, students["Aarav Gupta"]!)).status).toBe(200);
    expect((await seen(note.id, students["Aarav Gupta"]!)).status).toBe(200);
    // another section's post, someone else's child, and staff
    expect((await seen(classwork.id, students["Aarav Gupta"]!)).status).toBe(404);
    expect((await seen(note.id, students["Ishaan Rao"]!)).status).toBe(404);
    expect((await seen(note.id, students["Aarav Gupta"]!, teacher)).status).toBe(404);
    // Seen is the parent's: a student's own login can't tap it
    const student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: "Test@1234", client: "app" })).body
      .tokens.accessToken as string;
    expect((await seen(note.id, students["Aarav Gupta"]!, student)).status).toBe(404);
    const mine = (await api.get("/api/v2/my/homework").set(auth(parent))).body.items as Item[];
    expect(mine.map((h) => [h.title, h.seenByMe])).toEqual([["Bring art material on Monday", true]]);
  });

  it("shows staff how many of the section's families have seen each post", async () => {
    const list = await staffList();
    expect(list.find((h) => h.id === note.id)!.seen).toEqual({ families: 1, of: 2 });
    expect(list.find((h) => h.id === classwork.id)!.seen).toEqual({ families: 0, of: 1 });
  });
});
