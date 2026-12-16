import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academicYearOf, todayIn } from "@erp/contracts";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

type ClassRow = {
  id: string;
  name: string;
  position: number;
  sections: {
    id: string;
    name: string;
    room: string | null;
    capacity: number | null;
    classTeacher: { name: string } | null;
    subjectTeachers: Record<string, { name: string }>;
  }[];
  subjects: { subjectId: string; name: string; kind: string }[];
};
const structure = async () =>
  (await api.get("/api/v2/academics/structure").set(auth(admin))).body as {
    session: { id: string; name: string };
    classes: ClassRow[];
    subjects: { id: string; name: string; kind: string; code: string | null; classes: number }[];
  };
const klass = async (name: string) => (await structure()).classes.find((k) => k.name === name)!;
const subjectId = async (name: string) => (await structure()).subjects.find((s) => s.name === name)!.id;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("academic years", () => {
  it("gives every school a current year (April to March) the first time it's asked", async () => {
    const res = await api.get("/api/v2/academics/sessions").set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const year = academicYearOf(todayIn());
    expect(res.body[0]).toMatchObject({ name: year.name, startsOn: year.startsOn, endsOn: year.endsOn, status: "current", classes: 0, students: 0 });
  });

  it("adds next year ahead of the rollover, once", async () => {
    const res = await api.post("/api/v2/academics/sessions").set(auth(admin)).send({ name: "2030-31", startsOn: "2030-04-01", endsOn: "2031-03-31" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("upcoming");
    const again = await api.post("/api/v2/academics/sessions").set(auth(admin)).send({ name: "2030-31", startsOn: "2030-04-01", endsOn: "2031-03-31" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("YEAR_EXISTS");
    const backwards = await api.post("/api/v2/academics/sessions").set(auth(admin)).send({ name: "2031-32", startsOn: "2032-04-01", endsOn: "2031-03-31" });
    expect(backwards.status).toBe(422);
    expect(backwards.body.error.message).toMatch(/end after it starts/);
  });
});

describe("quick set-up", () => {
  it("makes classes, sections and subjects in one go", async () => {
    const res = await api
      .post("/api/v2/academics/quick-setup")
      .set(auth(admin))
      .send({ classes: ["Nursery", "Class 1", "Class 2"], sections: ["a", "B"], subjects: ["English", "Mathematics", "Art"] });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ classes: 3, sections: 6, subjects: 3, skipped: [] });

    const s = await structure();
    expect(s.classes.map((k) => k.name)).toEqual(["Nursery", "Class 1", "Class 2"]);
    expect(s.classes[0]!.sections.map((x) => x.name)).toEqual(["A", "B"]);
    expect(s.classes[1]!.subjects.map((x) => x.name)).toEqual(["Art", "English", "Mathematics"]);
    expect(s.subjects.find((x) => x.name === "Art")!.kind).toBe("co_scholastic");
    expect(s.subjects.find((x) => x.name === "English")).toMatchObject({ kind: "scholastic", classes: 3 });
  });

  it("skips classes already there and reuses subjects of the same name", async () => {
    const res = await api
      .post("/api/v2/academics/quick-setup")
      .set(auth(admin))
      .send({ classes: ["class 2", "Class 3"], sections: ["A"], subjects: ["english"] });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ classes: 1, sections: 1, subjects: 0, skipped: ["class 2"] });
    expect((await structure()).classes.map((k) => k.name)).toEqual(["Nursery", "Class 1", "Class 2", "Class 3"]);
  });
});

describe("classes", () => {
  it("adds a class at the end, with section A by default, and refuses a second of the same name", async () => {
    const res = await api.post("/api/v2/academics/classes").set(auth(admin)).send({ name: "Class 10" });
    expect(res.status).toBe(201);
    const k = await klass("Class 10");
    expect(k.sections.map((s) => s.name)).toEqual(["A"]);
    expect(k.position).toBe(5);
    const dup = await api.post("/api/v2/academics/classes").set(auth(admin)).send({ name: "CLASS 10" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("CLASS_EXISTS");
  });

  it("renames and reorders, audited", async () => {
    const k = await klass("Class 10");
    expect((await api.patch(`/api/v2/academics/classes/${k.id}`).set(auth(admin)).send({ name: "Class 4" })).status).toBe(200);
    const clash = await api.patch(`/api/v2/academics/classes/${k.id}`).set(auth(admin)).send({ name: "Class 1" });
    expect(clash.status).toBe(409);

    const ids = (await structure()).classes.map((c) => c.id);
    const res = await api
      .put("/api/v2/academics/classes/order")
      .set(auth(admin))
      .send({ classIds: [...ids].reverse() });
    expect(res.status).toBe(200);
    expect((await structure()).classes.map((c) => c.name)).toEqual(["Class 4", "Class 3", "Class 2", "Class 1", "Nursery"]);
    await api.put("/api/v2/academics/classes/order").set(auth(admin)).send({ classIds: ids });

    const log = await api.get("/api/v2/audit?entity=class").set(auth(admin));
    const actions = log.body.items.map((i: { action: string }) => i.action);
    expect(actions).toEqual(expect.arrayContaining(["class.quick_setup", "class.create", "class.update", "class.reorder"]));
    const rename = log.body.items.find((i: { action: string }) => i.action === "class.update");
    expect(rename.before.name).toBe("Class 10");
    expect(rename.after.name).toBe("Class 4");
  });

  it("refuses unknown ids as not found", async () => {
    expect((await api.patch("/api/v2/academics/classes/not-an-id").set(auth(admin)).send({ name: "X" })).status).toBe(404);
    expect(
      (
        await api
          .put("/api/v2/academics/classes/order")
          .set(auth(admin))
          .send({ classIds: ["00000000-0000-4000-8000-000000000000"] })
      ).status,
    ).toBe(404);
  });
});

describe("sections", () => {
  it("adds, edits and removes a section", async () => {
    const k = await klass("Class 1");
    const add = await api.post(`/api/v2/academics/classes/${k.id}/sections`).set(auth(admin)).send({ name: "c", room: "Room 12", capacity: 40 });
    expect(add.status).toBe(201);
    const dup = await api.post(`/api/v2/academics/classes/${k.id}/sections`).set(auth(admin)).send({ name: "C" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe("1 C is already there.");

    const edit = await api.patch(`/api/v2/academics/sections/${add.body.id}`).set(auth(admin)).send({ room: "Room 14", capacity: 35 });
    expect(edit.status).toBe(200);
    const c = (await klass("Class 1")).sections.find((s) => s.name === "C")!;
    expect(c).toMatchObject({ room: "Room 14", capacity: 35 });

    expect((await api.delete(`/api/v2/academics/sections/${add.body.id}`).set(auth(admin))).status).toBe(204);
    expect((await klass("Class 1")).sections.map((s) => s.name)).toEqual(["A", "B"]);
  });
});

describe("subjects", () => {
  it("adds a subject with an upper-case code, and refuses a name that's there", async () => {
    const res = await api.post("/api/v2/academics/subjects").set(auth(admin)).send({ name: "Science", code: "sci" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Science", code: "SCI", kind: "scholastic", active: true, classes: 0 });
    const dup = await api.post("/api/v2/academics/subjects").set(auth(admin)).send({ name: "science" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("SUBJECT_EXISTS");
  });

  it("sets a class's subjects, and won't delete a subject a class teaches", async () => {
    const k = await klass("Class 1");
    const science = await subjectId("Science");
    const english = await subjectId("English");
    const maths = await subjectId("Mathematics");
    const res = await api
      .put(`/api/v2/academics/classes/${k.id}/subjects`)
      .set(auth(admin))
      .send({ subjects: [{ subjectId: english }, { subjectId: maths, periodsPerWeek: 8 }, { subjectId: science }] });
    expect(res.status).toBe(200);
    expect((await klass("Class 1")).subjects.map((s) => s.name)).toEqual(["English", "Mathematics", "Science"]);

    const blocked = await api.delete(`/api/v2/academics/subjects/${science}`).set(auth(admin));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("SUBJECT_IN_USE");
    const off = await api.patch(`/api/v2/academics/subjects/${science}`).set(auth(admin)).send({ active: false });
    expect(off.body).toMatchObject({ active: false, classes: 1 });
    await api.patch(`/api/v2/academics/subjects/${science}`).set(auth(admin)).send({ active: true });

    const spare = await api.post("/api/v2/academics/subjects").set(auth(admin)).send({ name: "Dance", kind: "co_scholastic" });
    expect((await api.delete(`/api/v2/academics/subjects/${spare.body.id}`).set(auth(admin))).status).toBe(204);
  });
});

describe("teachers", () => {
  it("lists the school's staff to pick from, teachers first, no family accounts", async () => {
    const res = await api.get("/api/v2/academics/teachers").set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.map((t: { name: string }) => t.name)).toEqual(["Teacher A", "Admin A"]);
  });

  it("assigns a class teacher and replaces them, audited with names", async () => {
    const k = await klass("Class 1");
    const a = k.sections.find((s) => s.name === "A")!;
    const res = await api.put(`/api/v2/academics/sections/${a.id}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });
    expect(res.status).toBe(200);
    expect((await klass("Class 1")).sections.find((s) => s.name === "A")!.classTeacher!.name).toBe("Teacher A");

    await api.put(`/api/v2/academics/sections/${a.id}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.adminA.id });
    await api.put(`/api/v2/academics/sections/${a.id}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });

    const log = await api.get("/api/v2/audit?action=assignment.class_teacher").set(auth(admin));
    expect(log.body.items).toHaveLength(3);
    expect(log.body.items[0]).toMatchObject({ subject: "1 A", before: { classTeacher: "Admin A" }, after: { classTeacher: "Teacher A" } });

    const teachers = await api.get("/api/v2/academics/teachers").set(auth(admin));
    expect(teachers.body[0]).toMatchObject({ name: "Teacher A", classTeacherOf: ["1 A"] });

    // for another year, the list shows what they teach in that year
    const later = (await api.get("/api/v2/academics/sessions").set(auth(admin))).body.find((y: { name: string }) => y.name === "2030-31");
    const next = await api.get(`/api/v2/academics/teachers?sessionId=${later.id}`).set(auth(admin));
    expect(next.status).toBe(200);
    expect(next.body[0]).toMatchObject({ name: "Teacher A", classTeacherOf: [] });
  });

  it("assigns a subject teacher only for a subject the class has", async () => {
    const k = await klass("Class 1");
    const a = k.sections.find((s) => s.name === "A")!;
    const maths = await subjectId("Mathematics");
    const ok = await api.put(`/api/v2/academics/sections/${a.id}/subjects/${maths}/teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });
    expect(ok.status).toBe(200);
    expect((await klass("Class 1")).sections.find((s) => s.name === "A")!.subjectTeachers[maths]!.name).toBe("Teacher A");

    const nursery = await klass("Nursery");
    const science = await subjectId("Science");
    const no = await api
      .put(`/api/v2/academics/sections/${nursery.sections[0]!.id}/subjects/${science}/teacher`)
      .set(auth(admin))
      .send({ membershipId: w.m.teacherA.id });
    expect(no.status).toBe(422);
    expect(no.body.error.message).toBe("Science isn't taught in Nursery. Add it to the class's subjects first.");
  });

  it("won't give a class to a family account or to another school's staff", async () => {
    const a = (await klass("Class 2")).sections[0]!;
    for (const membershipId of [w.m.parentA.id, w.m.studentA.id, w.m.adminB.id]) {
      const res = await api.put(`/api/v2/academics/sections/${a.id}/class-teacher`).set(auth(admin)).send({ membershipId });
      expect(res.status, membershipId).toBe(404);
    }
  });

  it("shows teachers their own classes", async () => {
    const res = await api.get("/api/v2/academics/my-classes").set(auth(teacher));
    expect(res.status).toBe(200);
    expect(res.body.map((c: { label: string; kind: string; subject: { name: string } | null }) => [c.label, c.kind, c.subject?.name ?? null])).toEqual([
      ["1 A", "class_teacher", null],
      ["1 A", "subject_teacher", "Mathematics"],
    ]);
    const student = await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD });
    expect(student.status).toBe(200);
    expect((await api.get("/api/v2/academics/my-classes").set(auth(student.body.tokens.accessToken))).status).toBe(403);
  });

  it("drops a subject's teachers when the class stops teaching it", async () => {
    const k = await klass("Class 1");
    const english = await subjectId("English");
    const science = await subjectId("Science");
    await api
      .put(`/api/v2/academics/classes/${k.id}/subjects`)
      .set(auth(admin))
      .send({ subjects: [{ subjectId: english }, { subjectId: science }] });
    const a = (await klass("Class 1")).sections.find((s) => s.name === "A")!;
    expect(a.subjectTeachers).toEqual({});
    expect(a.classTeacher!.name).toBe("Teacher A");
  });
});

describe("who may change the structure", () => {
  it("lets a teacher read it but not change it", async () => {
    expect((await api.get("/api/v2/academics/structure").set(auth(teacher))).status).toBe(200);
    const res = await api.post("/api/v2/academics/classes").set(auth(teacher)).send({ name: "Class 11" });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/set up classes, sections and subjects/);
    expect((await api.get("/api/v2/academics/teachers").set(auth(teacher))).status).toBe(403);
  });
});

describe("guards", () => {
  it("won't remove a class or section that has students", async () => {
    const k = await klass("Class 2");
    const s = await structure();
    await w.db.school(w.A.id, async (tx) => {
      for (const n of [1, 2]) {
        const student = await tx.student.create({ data: { schoolId: w.A.id, admissionNo: `T-${w.tag}-${n}`, name: `Enrolled Child ${n}` } });
        await tx.enrolment.create({ data: { schoolId: w.A.id, studentId: student.id, sessionId: s.session.id, sectionId: k.sections[0]!.id, rollNo: n } });
      }
    });
    const cls = await api.delete(`/api/v2/academics/classes/${k.id}`).set(auth(admin));
    expect(cls.status).toBe(409);
    expect(cls.body.error.code).toBe("CLASS_IN_USE");
    const sec = await api.delete(`/api/v2/academics/sections/${k.sections[0]!.id}`).set(auth(admin));
    expect(sec.status).toBe(409);
    expect(sec.body.error.code).toBe("SECTION_IN_USE");
    const tight = await api.patch(`/api/v2/academics/sections/${k.sections[0]!.id}`).set(auth(admin)).send({ capacity: 1 });
    expect(tight.status).toBe(422);
    expect(tight.body.error.message).toBe("2 students are already in 2 A.");

    const empty = await klass("Class 3");
    expect((await api.delete(`/api/v2/academics/classes/${empty.id}`).set(auth(admin))).status).toBe(204);
    expect((await api.get("/api/v2/academics/sessions").set(auth(admin))).body.find((y: { status: string }) => y.status === "current")).toMatchObject({
      students: 2,
    });
  });

  it("keeps a closed year as it was", async () => {
    const add = await api.post("/api/v2/academics/sessions").set(auth(admin)).send({ name: "2019-20", startsOn: "2019-04-01", endsOn: "2020-03-31" });
    const old = await w.db.school(w.A.id, async (tx) => {
      const k = await tx.schoolClass.create({ data: { schoolId: w.A.id, sessionId: add.body.id, name: "Class 5", position: 1 } });
      await tx.academicSession.update({ where: { id: add.body.id }, data: { status: "closed" } });
      return k;
    });
    const res = await api.post("/api/v2/academics/classes").set(auth(admin)).send({ sessionId: add.body.id, name: "Class 6" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("YEAR_CLOSED");
    expect((await api.patch(`/api/v2/academics/classes/${old.id}`).set(auth(admin)).send({ name: "Class 7" })).status).toBe(409);
    const view = await api.get(`/api/v2/academics/structure?sessionId=${add.body.id}`).set(auth(admin));
    expect(view.body.classes.map((k: { name: string }) => k.name)).toEqual(["Class 5"]);
  });
});
