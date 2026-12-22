import type { INestApplication } from "@nestjs/common";
import type { SetupChecklist, Structure } from "@erp/contracts";
import { createDb } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { client, signIn, world, type World } from "./world";

// The design's "Stage 2: school setup checklist (admin panel)": the dashboard
// shows a checklist with a progress bar; the required steps come before
// parents and teachers are invited. Each step ticks itself from the school's
// own data for the current year.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
const made: string[] = [];

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const checklist = async () => {
  const res = await api.get("/api/v2/school/setup").set(auth(admin));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as SetupChecklist;
};
const step = (c: SetupChecklist, key: string) => c.steps.find((s) => s.key === key)!;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await db.disconnect();
  await app?.close();
});

describe("the set-up checklist", () => {
  it("starts with the year and a teacher, and says what is missing, in the design's order", async () => {
    const c = await checklist();
    expect(c.steps.map((s) => s.key)).toEqual(["year", "classes", "subjects", "staff", "students", "teachers", "timetable", "calendar", "live"]);
    expect(c.steps.filter((s) => s.required).map((s) => s.key)).toEqual(["year", "classes", "subjects", "staff", "students"]);
    expect(step(c, "year").done).toBe(true);
    expect(step(c, "classes")).toMatchObject({ done: false, detail: "No classes yet. Set up a usual school's classes in one go.", href: "/classes" });
    expect(step(c, "subjects")).toMatchObject({ done: false, detail: "Comes after the classes." });
    // the world's school already has a teacher
    expect(step(c, "staff")).toMatchObject({ done: true, permission: "staff.manage" });
    expect(step(c, "students").done).toBe(false);
    expect(step(c, "live").href).toBeNull();
    expect(c.requiredLeft).toBe(3);
    expect(c.total).toBe(9);
    expect(c.done).toBe(c.steps.filter((s) => s.done).length);
  });

  it("is for the people who set the school up", async () => {
    expect((await api.get("/api/v2/school/setup").set(auth(teacher))).status).toBe(403);
  });

  it("ticks classes and subjects, and counts the sections and subjects still without a teacher", async () => {
    const setup = await api
      .post("/api/v2/academics/quick-setup")
      .set(auth(admin))
      .send({ classes: ["Class 1", "Class 2"], sections: ["A", "B"], subjects: ["English", "Maths"] });
    expect(setup.status, JSON.stringify(setup.body)).toBe(201);
    const c = await checklist();
    expect(step(c, "classes")).toMatchObject({ done: true, detail: "2 classes, 4 sections." });
    expect(step(c, "subjects")).toMatchObject({ done: true, detail: "Every class has its subjects." });
    expect(step(c, "teachers")).toMatchObject({
      done: false,
      detail: "4 sections without a class teacher (1 A, 1 B, 2 A and 1 more); 8 subjects without a teacher.",
    });
    expect(step(c, "timetable").detail).toBe("No bell timings yet.");
  });

  it("ticks students once one is admitted, each with a parent's mobile", async () => {
    const s = (await api.get("/api/v2/academics/structure").set(auth(admin))).body as Structure;
    const sectionId = s.classes[0]!.sections[0]!.id;
    const phone = `73${String(Date.now() % 100_000_000).padStart(8, "0")}`;
    made.push(`+91${phone}`);
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name: "Asha Verma", sectionId, admissionDate: "2026-04-01", guardians: [{ name: "Ravi Verma", phone, relation: "father" }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const c = await checklist();
    expect(step(c, "students")).toMatchObject({ done: true, detail: "1 student this year, every one with a parent's mobile number." });
    expect(c.requiredLeft).toBe(0);
  });

  it("ticks the teachers step once every section has a class teacher and every subject a teacher", async () => {
    const s = (await api.get("/api/v2/academics/structure").set(auth(admin))).body as Structure;
    const membershipId = w.m.teacherA.id;
    for (const k of s.classes)
      for (const sec of k.sections) {
        expect((await api.put(`/api/v2/academics/sections/${sec.id}/class-teacher`).set(auth(admin)).send({ membershipId })).status).toBe(200);
        for (const sub of k.subjects)
          expect((await api.put(`/api/v2/academics/sections/${sec.id}/subjects/${sub.subjectId}/teacher`).set(auth(admin)).send({ membershipId })).status).toBe(
            200,
          );
      }
    const c = await checklist();
    expect(step(c, "teachers")).toMatchObject({ done: true, detail: "Every section has a class teacher; every subject has a teacher." });
  });

  it("ticks the calendar with the first holiday or event", async () => {
    const before = step(await checklist(), "calendar");
    expect(before).toMatchObject({ done: false, detail: "Add the holidays, events and parent-teacher meetings." });
    const year = (await api.get("/api/v2/academics/structure").set(auth(admin))).body as Structure;
    await w.db.school(w.A.id, (tx) =>
      tx.holiday.create({
        data: {
          schoolId: w.A.id,
          sessionId: year.session.id,
          title: "Diwali",
          startsOn: new Date("2026-11-09T00:00:00Z"),
          endsOn: new Date("2026-11-11T00:00:00Z"),
        },
      }),
    );
    expect(step(await checklist(), "calendar")).toMatchObject({ done: true, detail: "1 holiday and 0 events this year." });
  });
});
