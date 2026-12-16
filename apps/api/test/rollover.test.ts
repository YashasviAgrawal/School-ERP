import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academicYearOf, todayIn } from "@erp/contracts";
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
  const maths = s.body.subjects.find((x: { name: string }) => x.name === "Mathematics").id;
  await api.put(`/api/v2/academics/sections/${sections["9 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id }).expect(200);
  await api.put(`/api/v2/academics/sections/${sections["9 A"]}/subjects/${maths}/teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id }).expect(200);

  const shared = mobile();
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

    const again = await api.post("/api/v2/academics/rollover/prepare").set(auth(admin)).send({ copyTeachers: true });
    expect(again.body.nextSections).toHaveLength(4);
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

  it("closes the year: next year is current, leavers have left, parents keep access only through children still here", async () => {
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
    expect(list.body.items.map((s: { name: string; classLabel: string; rollNo: number }) => [s.name, s.classLabel, s.rollNo])).toEqual([
      ["Asha Rao", "10 A", 1],
      ["Bala Iyer", "10 A", 2],
      ["Chetan Das", "10 A", 3],
      ["Dev Sen", "10 A", 4],
    ]);
    const esha = await api.get(`/api/v2/students/${kids["Esha Roy"]}`).set(auth(admin));
    expect(esha.body).toMatchObject({ status: "left", leftOn: THIS_YEAR.endsOn, leftReason: "Completed Class 10" });
    const access = async (name: string) =>
      (await w.db.school(w.A.id, (tx) => tx.membership.findFirst({ where: { schoolId: w.A.id, userId: parents[name] } })))?.status;
    expect(await access("Esha Roy")).toBe("suspended");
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
    expect(after.body).toMatchObject({ from: { name: NEXT_YEAR }, to: null, counts: { students: 4, pending: 4 } });

    const log = await api.get("/api/v2/audit?action=session.rollover").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: NEXT_YEAR, after: { current: NEXT_YEAR, promoted: 4, left: 2 } });
  });
});
