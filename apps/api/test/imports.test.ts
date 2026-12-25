import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academicYearOf, todayIn } from "@erp/contracts";
import { classKey, parseBloodGroup, parseCsv, parseDate, parseGender } from "../src/people/excel";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const YEAR = academicYearOf(todayIn()).startsOn.slice(0, 4);

let n = 0;
const made: string[] = [];
/** A fresh 10-digit mobile number, as typed in a sheet ("98xxx xxxxx"). */
const mobile = () => {
  const m = `8${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return `${m.slice(0, 5)} ${m.slice(5)}`;
};

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
const download = (path: string, token: string) =>
  api
    .get(path)
    .set(auth(token))
    .buffer(true)
    .parse(binary as never);

async function upload(token: string, data: Buffer, name: string, contentType = XLSX) {
  const t = await api.post("/api/v2/uploads").set(auth(token)).send({ purpose: "import", contentType, size: data.length, name });
  expect(t.status, JSON.stringify(t.body)).toBe(201);
  await request(app.getHttpServer()).put(pathOf(t.body.url)).set("content-type", contentType).send(data).expect(201);
  return { key: t.body.key as string, contentType, size: data.length, name };
}

/** The downloaded template, filled in: row 2 (the grey example) is kept only when asked. */
async function filled(template: Buffer, sheet: string, rows: Record<string, string>[], keepExample = false) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(sheet)!;
  const headers = (ws.getRow(1).values as string[]).slice(1);
  const start = keepExample ? 3 : 2;
  rows.forEach((r, i) => {
    headers.forEach((h, c) => {
      ws.getCell(start + i, c + 1).value = r[h.replace(/\*$/, "")] ?? null;
    });
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

type Preview = {
  id: string;
  status: string;
  summary: { total: number; ready: number; withErrors: number; withWarnings: number; siblings: number };
  rows: {
    line: number;
    values: Record<string, string>;
    errors: { field: string | null; message: string }[];
    warnings: { field: string | null; message: string }[];
    notes: string[];
  }[];
  result: { imported: number; skipped: number; newAccounts: number; parentLogins: number | null; sections: number | null } | null;
  columns: { key: string }[];
  unknownColumns: string[];
  sessionName: string | null;
};
const row = (p: Preview, line: number) => p.rows.find((r) => r.line === line)!;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  const setup = await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A", "B"], subjects: ["English"] });
  expect(setup.status, JSON.stringify(setup.body)).toBe(201);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ phone: { in: made } }, { email: { contains: w.tag } }] } }));
  await w?.cleanup();
  await app?.close();
});

describe("reading what offices type", () => {
  it("understands dates, genders, blood groups and class names written many ways", () => {
    const today = new Date("2026-12-15T00:00:00Z");
    expect(["21/08/2015", "21-8-15", "21.08.2015", "21 Aug 2015", "2015-08-21", "42237"].map((d) => parseDate(d, today))).toEqual(Array(6).fill("2015-08-21"));
    expect(parseDate("31/02/2015", today)).toBeNull();
    expect(parseDate("", today)).toBeNull();
    expect(["M", "boy", "Female", "girl", "", "x"].map(parseGender)).toEqual(["male", "male", "female", "female", null, undefined]);
    expect(["b+", "O positive", "AB -ve", "", "Z"].map(parseBloodGroup)).toEqual(["B+", "O+", "AB-", null, undefined]);
    expect(["Class VI", "6th", "Std. 6", "6", "Class 6"].map(classKey)).toEqual(Array(5).fill("6"));
    expect(["Nur", "K.G. 1", "UKG"].map(classKey)).toEqual(["nursery", "lkg", "ukg"]);
    expect(parseCsv('\uFEFFName,"Address, city"\r\n"Riya ""R"" Gupta","1, MG Road"\n')).toEqual([
      ["Name", "Address, city"],
      ['Riya "R" Gupta', "1, MG Road"],
    ]);
  });
});

describe("student import", () => {
  let template: Buffer;
  let preview: Preview;
  const sharedFather = mobile();

  it("gives a template with this year's classes, only to people who may import", async () => {
    expect((await download("/api/v2/imports/template/students", teacher)).status).toBe(403);
    const res = await download("/api/v2/imports/template/students", admin);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain(XLSX);
    expect(res.headers["content-disposition"]).toContain("students-import-template.xlsx");
    template = res.body as Buffer;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(template as unknown as ArrayBuffer);
    expect(wb.worksheets.map((s) => s.name)).toEqual(["How to fill this in", "Students"]);
    const ws = wb.getWorksheet("Students")!;
    expect(ws.getCell("B1").value).toBe("Student Name*");
    expect(ws.getCell("B2").value).toBe("Aarav Sharma");
    expect(ws.getCell("E3").dataValidation.formulae).toEqual(['"Class 6,Class 7"']);
  });

  it("checks every row and says what is wrong, on which cell, before anything is saved", async () => {
    const good: Record<string, string>[] = Array.from({ length: 38 }, (_, i) => ({
      "Student Name": `Import Child ${String(i + 1).padStart(2, "0")}`,
      Gender: i % 2 ? "Girl" : "Boy",
      "Date of Birth": `${String((i % 27) + 1).padStart(2, "0")}/0${(i % 9) + 1}/2014`,
      Class: i < 20 ? "6" : "VII",
      Section: i % 2 ? "B" : "A",
      "Father Name": `Father ${i + 1}`,
      // the first two share a father: brothers and sisters, one sign-in
      "Father Mobile": i < 2 ? sharedFather : mobile(),
      "Blood Group": i === 3 ? "Z+" : "O+",
    }));
    good[5]!["Roll No"] = "7";
    good[6]!["Mother Mobile"] = w.people.parent.phone!.replace("+91", "");
    good[6]!["Mother Name"] = "";
    const bad: Record<string, string>[] = [
      { "Student Name": "No Class Kid", Class: "9", Section: "A", "Father Mobile": mobile() },
      { "Student Name": "Bad Phone Kid", Class: "6", Section: "A", "Father Mobile": "12345" },
      { "Student Name": "Twin Number", Class: "6", Section: "A", "Father Mobile": "98765 43210" },
      { "Student Name": "Wrong Age", Class: "6", Section: "A", "Date of Birth": "01/01/2025", "Father Mobile": mobile() },
    ];
    const file = await filled(template, "Students", [...good, ...bad], true);
    const res = await api
      .post("/api/v2/imports")
      .set(auth(admin))
      .send({ kind: "students", ...(await upload(admin, file, "students.xlsx")) });
    expect(res.status, JSON.stringify(res.body).slice(0, 500)).toBe(201);
    preview = res.body;
    expect(preview).toMatchObject({ status: "previewed", sessionName: academicYearOf(todayIn()).name });
    expect(preview.summary).toMatchObject({ total: 43, ready: 38, withErrors: 5 });
    // the grey example row left in
    expect(row(preview, 2).errors[0]).toMatchObject({ field: "name", message: expect.stringContaining("example row") });
    expect(row(preview, 41).errors[0]).toMatchObject({ field: "className", message: expect.stringContaining('no class "9"') });
    expect(row(preview, 42).errors[0]).toMatchObject({ field: "fatherMobile", message: expect.stringContaining("isn't a 10-digit") });
    expect(row(preview, 43).errors[0]!.message).toContain("template's example number");
    expect(row(preview, 44).errors[0]).toMatchObject({ field: "dateOfBirth" });
    expect(row(preview, 6).warnings[0]).toMatchObject({ field: "bloodGroup" });
    expect(row(preview, 3).notes).toEqual(["Sibling of row 4 in this file: one parent sign-in."]);
    expect(row(preview, 9).warnings[0]).toMatchObject({ field: "motherName", message: expect.stringContaining("No mother's name") });
    // nothing saved yet
    const list = await api.get("/api/v2/students?status=all").set(auth(admin));
    expect(list.body.total).toBe(0);
  });

  it("fixes rows in place and checks them all again", async () => {
    const fixed = { ...row(preview, 41).values, className: "7", section: "B" };
    const res = await api
      .patch(`/api/v2/imports/${preview.id}`)
      .set(auth(admin))
      .send({
        rows: [
          { line: 41, values: fixed },
          { line: 2, remove: true },
        ],
      });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    preview = res.body;
    expect(preview.summary).toMatchObject({ total: 42, ready: 39, withErrors: 3 });
    expect(row(preview, 41).errors).toEqual([]);
    expect(preview.rows.some((r) => r.line === 2)).toBe(false);
  });

  it("gives the rows to fix as a workbook", async () => {
    const res = await download(`/api/v2/imports/${preview.id}/problems`, admin);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect(ws.getCell("A1").value).toBe("Row");
    expect(ws.getCell("B1").value).toBe("Problems");
    // the rows that won't import first, then the ones with a warning
    const lines = [2, 3, 4, 5, 6, 7].map((r) => ws.getCell(`A${r}`).value);
    expect(lines).toEqual([42, 43, 44, 6, 9, 41]);
    expect(String(ws.getCell("B2").value)).toContain("Father Mobile:");
  });

  it("won't import while rows have problems, unless told to leave them out", async () => {
    const stop = await api.post(`/api/v2/imports/${preview.id}/commit`).set(auth(admin)).send({});
    expect(stop.status).toBe(422);
    expect(stop.body.error.code).toBe("IMPORT_HAS_ERRORS");
    const res = await api.post(`/api/v2/imports/${preview.id}/commit`).set(auth(admin)).send({ skipErrors: true });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(201);
    expect(res.body).toMatchObject({ status: "committed", result: { imported: 39, skipped: 3, sections: 4 } });
    // 39 students: 39 fathers, two of them one person, plus the existing parent as a mother
    expect(res.body.result.parentLogins).toBe(39);
    expect(res.body.result.newAccounts).toBe(38);

    const again = await api.post(`/api/v2/imports/${preview.id}/commit`).set(auth(admin)).send({ skipErrors: true });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("IMPORT_DONE");
  });

  it("admitted them with numbers, roll numbers and parents, siblings sharing a sign-in", async () => {
    const list = await api.get("/api/v2/students?limit=100").set(auth(admin));
    expect(list.body.total).toBe(39);
    const items = list.body.items as { id: string; name: string; admissionNo: string; rollNo: number; classLabel: string }[];
    expect(new Set(items.map((s) => s.admissionNo)).size).toBe(39);
    expect(items.every((s) => s.admissionNo.startsWith(`${YEAR}/`))).toBe(true);
    // the given roll number kept; the others numbered after it
    const six = items.find((s) => s.name === "Import Child 06")!;
    expect(six).toMatchObject({ classLabel: "6 B", rollNo: 7 });
    const inSixB = items.filter((s) => s.classLabel === "6 B").map((s) => s.rollNo);
    expect(inSixB.filter((r) => r === 7)).toHaveLength(1);

    const first = await api.get(`/api/v2/students/${items.find((s) => s.name === "Import Child 01")!.id}`).set(auth(admin));
    expect(first.body.guardians[0]).toMatchObject({ name: "Father 1", relation: "father", primary: true });
    expect(first.body.guardians[0].otherChildren.map((c: { name: string }) => c.name)).toEqual(["Import Child 02"]);
    const seven = await api.get(`/api/v2/students/${items.find((s) => s.name === "Import Child 07")!.id}`).set(auth(admin));
    // an existing person keeps their own name
    expect(seven.body.guardians.map((g: { name: string; relation: string }) => [g.name, g.relation])).toEqual([
      ["Father 7", "father"],
      ["Parent of two", "mother"],
    ]);

    const log = await api.get("/api/v2/audit?action=student.import").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ action: "student.import", subject: "students.xlsx" });
  });

  it("reads a school's own CSV with its own column names, and refuses a re-upload of the same children", async () => {
    const csv = [
      "Name of Student,Class & Section,DOB,Mobile No,Caste",
      `Csv Child,7-A,05/06/2013,${mobile()},obc`,
      `Import Child 01,6 A,01/01/2014,${mobile()},`,
    ].join("\r\n");
    const data = Buffer.from(csv);
    const res = await api
      .post("/api/v2/imports")
      .set(auth(admin))
      .send({ kind: "students", ...(await upload(admin, data, "from-old-software.csv", "text/csv")) });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(201);
    const p: Preview = res.body;
    expect(p.unknownColumns).toEqual([]);
    expect(p.columns.map((c) => c.key)).toEqual(["name", "dateOfBirth", "classSection", "guardianMobile", "category"]);
    expect(row(p, 2)).toMatchObject({ errors: [] });
    expect(row(p, 3).errors[0]!.message).toContain("already admitted");
    const done = await api.post(`/api/v2/imports/${p.id}/commit`).set(auth(admin)).send({ skipErrors: true });
    expect(done.body.result).toMatchObject({ imported: 1, skipped: 1 });
    const found = await api.get("/api/v2/students?q=Csv").set(auth(admin));
    expect(found.body.items[0]).toMatchObject({ name: "Csv Child", classLabel: "7 A" });
  });

  it("refuses a file without the needed columns, and a discarded import can't be imported", async () => {
    const csv = Buffer.from("Colour,Pet\r\nRed,Cat\r\n");
    const res = await api
      .post("/api/v2/imports")
      .set(auth(admin))
      .send({ kind: "students", ...(await upload(admin, csv, "wrong.csv", "text/csv")) });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toContain('"Student Name"');

    const ok = await api
      .post("/api/v2/imports")
      .set(auth(admin))
      .send({ kind: "students", ...(await upload(admin, Buffer.from(`Name,Class,Mobile\r\nLater Kid,6A,${mobile()}\r\n`), "later.csv", "text/csv")) });
    expect((await api.post(`/api/v2/imports/${ok.body.id}/discard`).set(auth(admin))).body.status).toBe("discarded");
    const late = await api.post(`/api/v2/imports/${ok.body.id}/commit`).set(auth(admin)).send({});
    expect(late.status).toBe(409);
    const list = await api.get("/api/v2/imports").set(auth(admin));
    expect(list.body.map((b: { status: string }) => b.status)).toEqual(["discarded", "committed", "committed"]);
  });
});

describe("staff import", () => {
  it("adds staff with their roles, and refuses people already on the staff and unknown roles", async () => {
    const t = await download("/api/v2/imports/template/staff", admin);
    const file = await filled(t.body as Buffer, "Staff", [
      { "Full Name": "Imported Teacher", Mobile: mobile(), Designation: "TGT Science", "Joining Date": "01/04/2024" },
      { "Full Name": "Imported Accountant", Mobile: mobile(), Email: `acc-${w.tag}@test.local`, Role: "accountant" },
      { "Full Name": "Already Here", Mobile: w.people.teacherA.phone! },
      { "Full Name": "Odd Role", Mobile: mobile(), Role: "Wizard" },
    ]);
    const res = await api
      .post("/api/v2/imports")
      .set(auth(admin))
      .send({ kind: "staff", ...(await upload(admin, file, "staff.xlsx")) });
    expect(res.status, JSON.stringify(res.body).slice(0, 400)).toBe(201);
    const p: Preview = res.body;
    expect(p.summary).toMatchObject({ total: 4, ready: 2, withErrors: 2 });
    expect(row(p, 2).notes).toEqual(["Role: Teacher."]);
    expect(row(p, 4).errors[0]!.message).toContain("already on the staff as Teacher");
    expect(row(p, 5).errors[0]).toMatchObject({ field: "role", message: expect.stringContaining('no staff role "Wizard"') });

    const done = await api.post(`/api/v2/imports/${p.id}/commit`).set(auth(admin)).send({ skipErrors: true });
    expect(done.body.result).toMatchObject({ imported: 2, skipped: 2, newAccounts: 2 });
    const staff = await api.get("/api/v2/staff?q=Imported").set(auth(admin));
    expect(staff.body.map((s: { name: string; role: { name: string }; designation: string | null }) => [s.name, s.role.name, s.designation]).sort()).toEqual([
      ["Imported Accountant", "Accountant", null],
      ["Imported Teacher", "Teacher", "TGT Science"],
    ]);
  });

  it("is only for people who may add staff, and a teacher sees no imports", async () => {
    expect((await download("/api/v2/imports/template/staff", teacher)).status).toBe(403);
    expect((await api.get("/api/v2/imports").set(auth(teacher))).status).toBe(403);
  });
});
