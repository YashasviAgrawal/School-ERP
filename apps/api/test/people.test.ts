import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import request from "supertest";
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
const pathOf = (url: string) => new URL(url).pathname;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.7 birth certificate");
const YEAR = academicYearOf(todayIn()).startsOn.slice(0, 4);

/** A fresh 10-digit mobile number (as typed, without +91). */
let n = 0;
const made: string[] = [];
const mobile = () => {
  const m = `9${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};

const sections: Record<string, string> = {};
type Detail = {
  id: string;
  admissionNo: string;
  name: string;
  rollNo: number | null;
  classLabel: string | null;
  status: string;
  photoUrl: string | null;
  guardians: { id: string; userId: string; name: string; relation: string; primary: boolean; phone: string | null; otherChildren: { name: string }[] }[];
  documents: { id: string; kind: string; fileName: string | null }[];
};

async function admit(body: Record<string, unknown>) {
  return api.post("/api/v2/students").set(auth(admin)).send(body);
}

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A", "B"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const x of k.sections) sections[`${k.name.replace("Class ", "")} ${x.name}`] = x.id;
});
afterAll(async () => {
  // the parents and staff this suite made through the API
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ phone: { in: made } }, { email: { contains: w.tag } }] } }));
  await w?.cleanup();
  await app?.close();
});

const father = mobile();
let aarav: Detail;

describe("admission", () => {
  it("admits a student with the next admission and roll numbers, and their parents", async () => {
    const res = await admit({
      name: "Aarav Sharma",
      gender: "male",
      dateOfBirth: "2014-05-12",
      sectionId: sections["6 A"],
      address: "12 Civil Lines, Jaipur",
      guardians: [
        { name: "Rakesh Sharma", phone: father, relation: "father" },
        { name: "Typed Differently", phone: w.people.parent.phone, relation: "mother" },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    aarav = res.body;
    expect(aarav).toMatchObject({ admissionNo: `${YEAR}/0001`, name: "Aarav Sharma", rollNo: 1, classLabel: "6 A", status: "active" });
    expect(aarav.guardians.map((g) => [g.name, g.relation, g.primary])).toEqual([
      ["Rakesh Sharma", "father", true],
      // an existing person keeps their own name
      ["Parent of two", "mother", false],
    ]);
    expect(aarav.guardians[0]!.phone).toBe(`+91${father}`);

    // both can now sign in to the school as parents
    const memberships = await w.db.school(w.A.id, (tx) =>
      tx.membership.findMany({ where: { schoolId: w.A.id, userId: { in: aarav.guardians.map((g) => g.userId) }, role: { key: "parent" } } }),
    );
    expect(memberships.map((m) => m.status).sort()).toEqual(["active", "active"]);

    const log = await api.get("/api/v2/audit?action=student.admit").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: "Aarav Sharma", after: { admissionNo: `${YEAR}/0001`, class: "6 A", rollNo: 1 } });
  });

  it("finds a number already used by a parent here, and links the sibling to the same person", async () => {
    const look = await api.get(`/api/v2/students/guardian-lookup?phone=${father}`).set(auth(admin));
    expect(look.status).toBe(200);
    expect(look.body).toMatchObject({ exists: true, name: "Rakesh Sharma", children: [{ name: "Aarav Sharma", classLabel: "6 A", relation: "father" }] });
    const unknown = await api.get(`/api/v2/students/guardian-lookup?phone=${mobile()}`).set(auth(admin));
    expect(unknown.body).toMatchObject({ exists: false, name: null, children: [] });

    const res = await admit({
      name: "Diya Sharma",
      gender: "female",
      sectionId: sections["7 A"],
      guardians: [{ name: "Rakesh", phone: father, relation: "father" }],
    });
    expect(res.status).toBe(201);
    expect(res.body.admissionNo).toBe(`${YEAR}/0002`);
    expect(res.body.guardians[0]).toMatchObject({ name: "Rakesh Sharma", userId: aarav.guardians[0]!.userId });
    expect(res.body.guardians[0].otherChildren).toEqual([{ studentId: aarav.id, name: "Aarav Sharma", classLabel: "6 A" }]);
  });

  it("refuses a taken admission number, a taken roll number and two guardians with one number", async () => {
    const taken = await admit({
      admissionNo: `${YEAR}/0001`,
      name: "Copy Cat",
      sectionId: sections["6 A"],
      guardians: [{ name: "Some One", phone: mobile(), relation: "father" }],
    });
    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toBe(`Admission number ${YEAR}/0001 is Aarav Sharma's.`);
    const roll = await admit({
      name: "Roll Clash",
      sectionId: sections["6 A"],
      rollNo: 1,
      guardians: [{ name: "Some One", phone: mobile(), relation: "father" }],
    });
    expect(roll.status).toBe(409);
    expect(roll.body.error.code).toBe("ROLL_TAKEN");
    const same = mobile();
    const twice = await admit({
      name: "Same Number",
      sectionId: sections["6 A"],
      guardians: [
        { name: "One", phone: same, relation: "father" },
        { name: "Two", phone: same, relation: "mother" },
      ],
    });
    expect(twice.status).toBe(422);
    const none = await admit({ name: "No Parent", sectionId: sections["6 A"], guardians: [] });
    expect(none.status).toBe(422);
    expect(none.body.error.message).toMatch(/at least one parent or guardian/);
  });

  it("keeps a section to its capacity", async () => {
    const b = sections["6 B"]!;
    await api.patch(`/api/v2/academics/sections/${b}`).set(auth(admin)).send({ capacity: 1 });
    const one = await admit({ admissionNo: "6B-1", name: "First In", sectionId: b, guardians: [{ name: "Parent One", phone: mobile(), relation: "mother" }] });
    expect(one.status).toBe(201);
    const two = await admit({ name: "Second In", sectionId: b, guardians: [{ name: "Parent Two", phone: mobile(), relation: "mother" }] });
    expect(two.status).toBe(409);
    expect(two.body.error.message).toBe("6 B is full (1 students). Raise its capacity in Classes, or pick another section.");
    await api.patch(`/api/v2/academics/sections/${b}`).set(auth(admin)).send({ capacity: 40 });
  });
});

describe("the student list", () => {
  it("lists in class, section and roll order, with filters and search", async () => {
    const all = await api.get("/api/v2/students").set(auth(admin));
    expect(all.status).toBe(200);
    expect(all.body.items.map((s: { name: string; classLabel: string }) => `${s.classLabel} ${s.name}`)).toEqual([
      "6 A Aarav Sharma",
      "6 B First In",
      "7 A Diya Sharma",
    ]);
    expect(all.body.total).toBe(3);
    expect(all.body.items[0].guardian).toEqual({ name: "Rakesh Sharma", relation: "father", phone: `+91${father}` });

    const paged = await api.get("/api/v2/students?limit=2").set(auth(admin));
    expect(paged.body.items).toHaveLength(2);
    expect(paged.body.nextCursor).toBe("2");
    const next = await api.get(`/api/v2/students?limit=2&cursor=${paged.body.nextCursor}`).set(auth(admin));
    expect(next.body.items.map((s: { name: string }) => s.name)).toEqual(["Diya Sharma"]);
    expect(next.body.nextCursor).toBeNull();

    const bySection = await api.get(`/api/v2/students?sectionId=${sections["7 A"]}`).set(auth(admin));
    expect(bySection.body.items.map((s: { name: string }) => s.name)).toEqual(["Diya Sharma"]);
    const byName = await api.get("/api/v2/students?q=sharma").set(auth(admin));
    expect(byName.body.total).toBe(2);
    const byPhone = await api.get(`/api/v2/students?q=${father.slice(-6)}`).set(auth(admin));
    expect(byPhone.body.total).toBe(2);
    const byNo = await api.get("/api/v2/students?q=6b-1").set(auth(admin));
    expect(byNo.body.items.map((s: { name: string }) => s.name)).toEqual(["First In"]);

    // "new this month": admitted on or after a day
    const diya = await w.db.school(w.A.id, (tx) => tx.student.findFirstOrThrow({ where: { schoolId: w.A.id, name: "Diya Sharma" } }));
    await w.db.school(w.A.id, (tx) => tx.student.update({ where: { id: diya.id }, data: { admissionDate: new Date("2020-06-01") } }));
    const fresh = await api.get("/api/v2/students?admittedFrom=2021-01-01").set(auth(admin));
    expect(fresh.body.items.map((s: { name: string }) => s.name)).toEqual(["Aarav Sharma", "First In"]);
    expect((await api.get("/api/v2/students?admittedFrom=2000-01-01").set(auth(admin))).body.total).toBe(3);
    expect((await api.get(`/api/v2/students?admittedFrom=2021-01-01&sectionId=${sections["7 A"]}`).set(auth(admin))).body.total).toBe(0);
    await w.db.school(w.A.id, (tx) => tx.student.update({ where: { id: diya.id }, data: { admissionDate: diya.admissionDate } }));
  });
});

describe("profile, section and status", () => {
  it("edits the profile, audited with before and after; a new admission number follows to the student's sign-in", async () => {
    await w.db.school(w.A.id, (tx) =>
      tx.studentLogin.update({ where: { schoolId_admissionNo: { schoolId: w.A.id, admissionNo: w.admissionNo } }, data: { admissionNo: "6B-1" } }),
    );
    const one = (await api.get("/api/v2/students?q=6b-1").set(auth(admin))).body.items[0];
    const res = await api.patch(`/api/v2/students/${one.id}`).set(auth(admin)).send({ admissionNo: "6b-001", bloodGroup: "B+", dateOfBirth: "2014-01-02" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ admissionNo: "6B-001", bloodGroup: "B+", dateOfBirth: "2014-01-02", hasLogin: true });
    const login = await w.db.school(w.A.id, (tx) => tx.studentLogin.findFirst({ where: { schoolId: w.A.id, admissionNo: "6B-001" } }));
    expect(login).not.toBeNull();
    const log = await api.get("/api/v2/audit?action=student.update").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({
      before: { admissionNo: "6B-1", bloodGroup: null, dateOfBirth: null },
      after: { admissionNo: "6B-001", bloodGroup: "B+" },
    });
  });

  it("moves a student to another section with the next roll number there", async () => {
    const res = await api.put(`/api/v2/students/${aarav.id}/section`).set(auth(admin)).send({ sectionId: sections["7 A"] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ classLabel: "7 A", rollNo: 2 });
    const back = await api.put(`/api/v2/students/${aarav.id}/section`).set(auth(admin)).send({ sectionId: sections["6 A"], rollNo: 7 });
    expect(back.body).toMatchObject({ classLabel: "6 A", rollNo: 7 });
    const log = await api.get("/api/v2/audit?action=student.move").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ before: { class: "7 A", rollNo: 2 }, after: { class: "6 A", rollNo: 7 } });
  });

  it("marks a student as left, closing an only-child parent's access, and re-admits them", async () => {
    const parentPhone = mobile();
    const kid = (
      await admit({ name: "Leaving Soon", sectionId: sections["7 B"], guardians: [{ name: "Only Parent", phone: parentPhone, relation: "guardian" }] })
    ).body as Detail;
    const userId = kid.guardians[0]!.userId;
    const access = () => w.db.school(w.A.id, (tx) => tx.membership.findFirstOrThrow({ where: { schoolId: w.A.id, userId, role: { key: "parent" } } }));
    expect((await access()).status).toBe("active");

    const left = await api
      .put(`/api/v2/students/${kid.id}/status`)
      .set(auth(admin))
      .send({ status: "left", leftOn: "2026-12-10", reason: "Family moved to Pune" });
    expect(left.status).toBe(200);
    expect(left.body).toMatchObject({ status: "left", leftOn: "2026-12-10", leftReason: "Family moved to Pune", parentsSeeUntil: "2027-03-10" });
    // the parent keeps read-only access for the school's window (90 days unless it sets another)
    expect((await access()).status).toBe("active");
    // left students are out of the default list
    expect((await api.get("/api/v2/students?q=leaving").set(auth(admin))).body.total).toBe(0);
    expect((await api.get("/api/v2/students?q=leaving&status=left").set(auth(admin))).body.total).toBe(1);
    expect((await api.put(`/api/v2/students/${kid.id}/section`).set(auth(admin)).send({ sectionId: sections["7 A"] })).status).toBe(422);

    const back = await api.put(`/api/v2/students/${kid.id}/status`).set(auth(admin)).send({ status: "active" });
    expect(back.body).toMatchObject({ status: "active", leftOn: null });
    expect((await access()).status).toBe("active");

    // the shared father keeps access while one child studies
    await api.put(`/api/v2/students/${aarav.id}/status`).set(auth(admin)).send({ status: "left", leftOn: "2026-12-10", reason: "Testing" });
    const fatherAccess = await w.db.school(w.A.id, (tx) =>
      tx.membership.findFirstOrThrow({ where: { schoolId: w.A.id, userId: aarav.guardians[0]!.userId, role: { key: "parent" } } }),
    );
    expect(fatherAccess.status).toBe("active");
    await api.put(`/api/v2/students/${aarav.id}/status`).set(auth(admin)).send({ status: "active" });
  });
});

describe("guardians", () => {
  it("adds, changes the primary, and removes guardians, but never the last one", async () => {
    const uncle = mobile();
    const add = await api.post(`/api/v2/students/${aarav.id}/guardians`).set(auth(admin)).send({ name: "Mahesh Sharma", phone: uncle, relation: "guardian" });
    expect(add.status).toBe(201);
    expect(add.body.guardians).toHaveLength(3);
    const dup = await api.post(`/api/v2/students/${aarav.id}/guardians`).set(auth(admin)).send({ name: "Mahesh", phone: uncle, relation: "guardian" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("GUARDIAN_EXISTS");

    const mahesh = (add.body as Detail).guardians.find((g) => g.name === "Mahesh Sharma")!;
    const primary = await api.patch(`/api/v2/students/${aarav.id}/guardians/${mahesh.id}`).set(auth(admin)).send({ primary: true });
    expect((primary.body as Detail).guardians.filter((g) => g.primary).map((g) => g.name)).toEqual(["Mahesh Sharma"]);

    const gone = await api.delete(`/api/v2/students/${aarav.id}/guardians/${mahesh.id}`).set(auth(admin));
    expect(gone.status).toBe(200);
    expect((gone.body as Detail).guardians.map((g) => [g.name, g.primary])).toEqual([
      ["Rakesh Sharma", true],
      ["Parent of two", false],
    ]);
    // the uncle has no children here any more: no access
    const m = await w.db.school(w.A.id, (tx) => tx.membership.findFirst({ where: { schoolId: w.A.id, userId: mahesh.userId } }));
    expect(m?.status).toBe("suspended");

    const diya = (await api.get("/api/v2/students?q=diya").set(auth(admin))).body.items[0];
    const only = (await api.get(`/api/v2/students/${diya.id}`).set(auth(admin))).body as Detail;
    const last = await api.delete(`/api/v2/students/${diya.id}/guardians/${only.guardians[0]!.id}`).set(auth(admin));
    expect(last.status).toBe(422);
    expect(last.body.error.message).toBe("Rakesh Sharma is Diya Sharma's only guardian. Add another before removing them.");
  });
});

describe("photo and documents", () => {
  async function upload(purpose: string, contentType: string, body: Buffer, name: string, token = admin) {
    const t = await api.post("/api/v2/uploads").set(auth(token)).send({ purpose, contentType, size: body.length, name });
    if (t.status !== 201) return t;
    await request(app.getHttpServer()).put(pathOf(t.body.url)).set("content-type", contentType).send(body).expect(201);
    return t;
  }

  it("adds a photo and an admission document, opens and removes the document", async () => {
    const photo = await upload("student-photo", "image/png", PNG, "aarav.png");
    const withPhoto = await api
      .put(`/api/v2/students/${aarav.id}/photo`)
      .set(auth(admin))
      .send({ key: photo.body.key, contentType: "image/png", size: PNG.length, name: "aarav.png" });
    expect(withPhoto.status).toBe(200);
    expect(withPhoto.body.photoUrl).toMatch(/^http/);
    expect((await request(app.getHttpServer()).get(pathOf(withPhoto.body.photoUrl))).status).toBe(200);

    const doc = await upload("student-document", "application/pdf", PDF, "birth.pdf");
    const added = await api
      .post(`/api/v2/students/${aarav.id}/documents`)
      .set(auth(admin))
      .send({ key: doc.body.key, contentType: "application/pdf", size: PDF.length, name: "birth.pdf", kind: "birth_certificate" });
    expect(added.status).toBe(201);
    const d = (added.body as Detail).documents[0]!;
    expect(d).toMatchObject({ kind: "birth_certificate", fileName: "birth.pdf" });
    const url = await api.get(`/api/v2/students/${aarav.id}/documents/${d.id}/url`).set(auth(admin));
    const file = await request(app.getHttpServer()).get(pathOf(url.body.url));
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");

    const removed = await api.delete(`/api/v2/students/${aarav.id}/documents/${d.id}`).set(auth(admin));
    expect(removed.body.documents).toEqual([]);
    expect((await api.get(`/api/v2/students/${aarav.id}/documents/${d.id}/url`).set(auth(admin))).status).toBe(404);
  });

  it("refuses a file that isn't this school's, and uploads by people who can't attach them", async () => {
    const forged = `schools/${w.B.id}/student-photo/not-mine.png`;
    const res = await api.put(`/api/v2/students/${aarav.id}/photo`).set(auth(admin)).send({ key: forged, contentType: "image/png", size: 10 });
    expect(res.status).toBe(403);
    const t = await api.post("/api/v2/uploads").set(auth(teacher)).send({ purpose: "student-photo", contentType: "image/png", size: 10 });
    expect(t.status).toBe(403);
    const logo = await api.post("/api/v2/uploads").set(auth(admin)).send({ purpose: "school-logo", contentType: "image/png", size: 10 });
    expect(logo.status).toBe(422);
  });
});

describe("a teacher sees their own classes' students", () => {
  it("lists only their sections, opens nobody else's, can't admit, and doesn't see admission papers", async () => {
    await api.put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });
    const list = await api.get("/api/v2/students").set(auth(teacher));
    expect(list.status).toBe(200);
    expect(list.body.items.map((s: { name: string }) => s.name)).toEqual(["Aarav Sharma"]);
    // their parents' numbers are theirs to call
    expect(list.body.items[0].guardian.phone).toBe(`+91${father}`);
    expect((await api.get(`/api/v2/students?sectionId=${sections["7 A"]}`).set(auth(teacher))).body.items).toEqual([]);

    const diya = (await api.get("/api/v2/students?q=diya").set(auth(admin))).body.items[0];
    expect((await api.get(`/api/v2/students/${diya.id}`).set(auth(teacher))).status).toBe(404);
    const own = await api.get(`/api/v2/students/${aarav.id}`).set(auth(teacher));
    expect(own.status).toBe(200);
    expect(own.body.documents).toEqual([]);
    expect((await api.post("/api/v2/students").set(auth(teacher)).send({ name: "X" })).status).toBe(403);
    expect((await api.patch(`/api/v2/students/${aarav.id}`).set(auth(teacher)).send({ name: "Renamed" })).status).toBe(403);
  });
});

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
/** The first sheet's rows as text, header first. */
async function sheetRows(path: string, token: string) {
  const res = await api
    .get(path)
    .set(auth(token))
    .buffer(true)
    .parse(binary as never);
  expect(res.status, path).toBe(200);
  expect(res.headers["content-type"]).toContain("spreadsheetml");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.body as never);
  const rows: string[][] = [];
  wb.worksheets[0]!.eachRow((row) =>
    rows.push((row.values as unknown[]).slice(1).map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "")))),
  );
  return { rows, fileName: String(res.headers["content-disposition"]) };
}

describe("Excel export", () => {
  it("exports the student list with each parent, the students picked, and a teacher's own sections only", async () => {
    const all = await sheetRows("/api/v2/students/export", admin);
    const header = all.rows[0]!;
    expect(header.slice(0, 4)).toEqual(["Admission no.", "Name", "Class", "Roll no."]);
    const named = (r: string[]) => `${r[2]} ${r[1]}`;
    // "Leaving Soon" left and was admitted again in an earlier test
    expect(all.rows.slice(1).map(named)).toEqual(["6 A Aarav Sharma", "6 B First In", "7 A Diya Sharma", "7 B Leaving Soon"]);
    const first = all.rows[1]!;
    expect(first[header.indexOf("Father")]).toBe("Rakesh Sharma");
    expect(first[header.indexOf("Father's mobile")]).toBe(father);
    expect(all.fileName).toContain(".xlsx");

    const diya = (await api.get("/api/v2/students?q=diya").set(auth(admin))).body.items[0];
    const picked = await sheetRows(`/api/v2/students/export?ids=${aarav.id},${diya.id}`, admin);
    expect(picked.rows.slice(1).map(named)).toEqual(["6 A Aarav Sharma", "7 A Diya Sharma"]);
    expect((await api.get("/api/v2/students/export?ids=not-an-id").set(auth(admin))).status).toBe(422);

    const own = await sheetRows("/api/v2/students/export", teacher);
    expect(own.rows.slice(1).map(named)).toEqual(["6 A Aarav Sharma"]);
  });

  it("exports the staff list with what each one teaches", async () => {
    const { rows } = await sheetRows("/api/v2/staff/export", admin);
    const header = rows[0]!;
    const teacherRow = rows.find((r) => r[0] === "Teacher A")!;
    expect(teacherRow[header.indexOf("Class teacher of")]).toBe("6 A");
    expect(teacherRow[header.indexOf("Status")]).toBe("Active");
    expect((await api.get("/api/v2/staff/export").set(auth(teacher))).status).toBe(403);
  });
});

describe("staff", () => {
  it("adds a teacher with a profile; a mobile number signs in by SMS code, an email alone gets a temporary password", async () => {
    const res = await api
      .post("/api/v2/staff")
      .set(auth(admin))
      .send({ name: "Neha Kapoor", phone: mobile(), roleId: w.A.roles.teacher, employeeNo: "emp-101", designation: "TGT Science", joinedOn: "2024-07-01" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ existingPerson: false, temporaryPassword: null });
    expect(res.body.staff).toMatchObject({
      name: "Neha Kapoor",
      employeeNo: "EMP-101",
      designation: "TGT Science",
      joinedOn: "2024-07-01",
      role: { name: "Teacher" },
    });

    const email = await api
      .post("/api/v2/staff")
      .set(auth(admin))
      .send({ name: "Office Clerk", email: `clerk-${w.tag}@test.local`, roleId: w.A.roles.front_office });
    expect(email.status).toBe(201);
    expect(email.body.temporaryPassword).toMatch(/^[A-Za-z]+-\d{3}$/);
    const user = await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { email: `clerk-${w.tag}@test.local` } }));
    expect(user.mustChangePassword).toBe(true);
    await w.db.platform((tx) => tx.user.update({ where: { id: user.id }, data: { mustChangePassword: false } }));

    const dupNo = await api.post("/api/v2/staff").set(auth(admin)).send({ name: "Another", phone: mobile(), roleId: w.A.roles.teacher, employeeNo: "EMP-101" });
    expect(dupNo.status).toBe(409);
    expect(dupNo.body.error.message).toBe("Employee number EMP-101 is Neha Kapoor's.");
    const again = await api.post("/api/v2/staff").set(auth(admin)).send({ name: "Teacher A", phone: w.people.teacherA.phone, roleId: w.A.roles.teacher });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_STAFF");
    const parentRole = await api.post("/api/v2/staff").set(auth(admin)).send({ name: "Wrong", phone: mobile(), roleId: w.A.roles.parent });
    expect(parentRole.status).toBe(422);
  });

  it("lists staff with what they teach, and edits a profile with an audit entry", async () => {
    const list = await api.get("/api/v2/staff").set(auth(admin));
    expect(list.status).toBe(200);
    const t = list.body.find((s: { name: string }) => s.name === "Teacher A");
    expect(t).toMatchObject({ classTeacherOf: ["6 A"], role: { key: "teacher" } });
    expect(list.body.map((s: { name: string }) => s.name)).toEqual(["Admin A", "Neha Kapoor", "Office Clerk", "Teacher A"]);
    expect((await api.get("/api/v2/staff?q=emp-101").set(auth(admin))).body.map((s: { name: string }) => s.name)).toEqual(["Neha Kapoor"]);
    // a phone number finds the person, spaces and all, from its last digits
    const last = w.people.teacherA.phone!.slice(-6);
    const byPhone = await api
      .get("/api/v2/staff")
      .query({ q: `${last.slice(0, 3)} ${last.slice(3)}` })
      .set(auth(admin));
    expect(byPhone.body.map((s: { name: string }) => s.name)).toContain("Teacher A");

    const res = await api.patch(`/api/v2/staff/${t.membershipId}`).set(auth(admin)).send({ designation: "PRT", qualification: "B.Ed." });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ designation: "PRT", qualification: "B.Ed.", classes: [{ label: "6 A", kind: "class_teacher" }] });

    // a subject given from the teacher's page shows with its id, so it can be taken off there too
    const english = (await api.get("/api/v2/academics/structure").set(auth(admin))).body.subjects.find((x: { name: string }) => x.name === "English").id;
    const subjectPath = `/api/v2/academics/sections/${sections["6 B"]}/subjects/${english}/teacher`;
    expect((await api.put(subjectPath).set(auth(admin)).send({ membershipId: t.membershipId })).status).toBe(200);
    expect((await api.get(`/api/v2/staff/${t.membershipId}`).set(auth(admin))).body.classes).toEqual([
      { sectionId: sections["6 A"], label: "6 A", kind: "class_teacher", subjectId: null, subject: null },
      { sectionId: sections["6 B"], label: "6 B", kind: "subject_teacher", subjectId: english, subject: "English" },
    ]);
    expect((await api.put(subjectPath).set(auth(admin)).send({ membershipId: null })).status).toBe(200);
    expect((await api.get(`/api/v2/staff/${t.membershipId}`).set(auth(admin))).body.classes).toHaveLength(1);
    const log = await api.get("/api/v2/audit?action=staff.update").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: "Teacher A", before: { designation: null }, after: { designation: "PRT", qualification: "B.Ed." } });

    expect((await api.get(`/api/v2/staff/${w.m.parentA.id}`).set(auth(admin))).status).toBe(404);
  });

  it("lets someone who adds staff give only roles within their own permissions", async () => {
    const office = await api.post("/api/v2/roles").set(auth(admin)).send({ name: "Staff office", color: "#0891b2" });
    await api
      .put(`/api/v2/roles/${office.body.id}/permissions`)
      .set(auth(admin))
      .send({ grants: { "staff.view": "all", "staff.manage": "all", "students.view": "all" } });
    const helper = await api.post("/api/v2/roles").set(auth(admin)).send({ name: "Helper", color: "#64748b" });
    await api
      .put(`/api/v2/roles/${helper.body.id}/permissions`)
      .set(auth(admin))
      .send({ grants: { "students.view": "assigned" } });
    const email = `staff-office-${w.tag}@test.local`;
    await api.post("/api/v2/team").set(auth(admin)).send({ name: "Staff Office", email, roleId: office.body.id, password: PASSWORD });
    const token = (await signIn(app, email)).accessToken;

    const tooMuch = await api.post("/api/v2/staff").set(auth(token)).send({ name: "Would Be Admin", phone: mobile(), roleId: w.A.roles.school_admin });
    expect(tooMuch.status).toBe(403);
    expect(tooMuch.body.error.message).toMatch(/give the School admin role/);
    const fine = await api.post("/api/v2/staff").set(auth(token)).send({ name: "New Helper", phone: mobile(), roleId: helper.body.id });
    expect(fine.status).toBe(201);

    // the add-staff screen shows which roles this person may give, and the admin may give any
    const options = await api.get("/api/v2/staff/roles").set(auth(token));
    expect(options.status).toBe(200);
    const byName = Object.fromEntries((options.body as { name: string; mayGive: boolean; count: number }[]).map((r) => [r.name, r]));
    expect(byName["School admin"]?.mayGive).toBe(false);
    expect(byName.Helper).toMatchObject({ mayGive: true, count: 1 });
    expect(byName.Parent).toBeUndefined();
    const all = await api.get("/api/v2/staff/roles").set(auth(admin));
    expect((all.body as { mayGive: boolean }[]).every((r) => r.mayGive)).toBe(true);
  });

  it("adds a staff photo", async () => {
    const neha = (await api.get("/api/v2/staff?q=neha").set(auth(admin))).body[0];
    const t = await api.post("/api/v2/uploads").set(auth(admin)).send({ purpose: "staff-photo", contentType: "image/png", size: PNG.length });
    await request(app.getHttpServer()).put(pathOf(t.body.url)).set("content-type", "image/png").send(PNG).expect(201);
    const res = await api
      .put(`/api/v2/staff/${neha.membershipId}/photo`)
      .set(auth(admin))
      .send({ key: t.body.key, contentType: "image/png", size: PNG.length });
    expect(res.status).toBe(200);
    expect(res.body.photoUrl).toMatch(/^http/);
  });
});

describe("the next admission number", () => {
  it("follows the school's own numbering for the year once it has one", async () => {
    const section = sections["7 A"]!;
    for (const no of [`SA-${YEAR}-044`, `SA-${YEAR}-045`, `SA-${YEAR}-043`])
      expect(
        (
          await admit({
            admissionNo: no,
            name: `Numbered ${no.slice(-3)}`,
            sectionId: section,
            guardians: [{ name: "Some Parent", phone: mobile(), relation: "father" }],
          })
        ).body.admissionNo,
      ).toBe(no);
    // SA-<year>-NNN is now the commonest style this year (three against two of <year>/NNNN): the next follows the highest
    const next = await admit({ name: "Numbered Next", sectionId: section, guardians: [{ name: "Some Parent", phone: mobile(), relation: "mother" }] });
    expect(next.body.admissionNo).toBe(`SA-${YEAR}-046`);
  });
});
