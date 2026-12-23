import type { INestApplication } from "@nestjs/common";
import { PDFDocument } from "pdf-lib";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academicYearOf, dateInWords, longDate, todayIn } from "@erp/contracts";
import { certificatePdf, printable } from "../src/people/certificate-pdf";
import { CertificatesService } from "../src/people/certificates.service";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let studentId: string;
let motherId: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname;
const YEAR = academicYearOf(todayIn()).name;
const TODAY = todayIn();

let n = 0;
const made: string[] = [];
const mobile = () => {
  const m = `7${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};
const render = (id: string) => app.get(CertificatesService).render(w.A.id, id);

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  await w.db.platform((tx) =>
    tx.school.update({
      where: { id: w.A.id },
      data: { board: "CBSE", address: { line1: "Civil Lines", city: "Jaipur", state: "Rajasthan", pincode: "302006" }, brand: { color: "#0f766e" } },
    }),
  );
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A"], subjects: ["English", "Mathematics", "Science"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const admitted = await api
    .post("/api/v2/students")
    .set(auth(admin))
    .send({
      name: "Ishaan Mehta",
      gender: "male",
      dateOfBirth: "2014-05-12",
      admissionDate: "2020-04-01",
      category: "General",
      sectionId: s.body.classes[0].sections[0].id,
      guardians: [
        { name: "Vikram Mehta", phone: mobile(), relation: "father" },
        { name: "Neha Mehta", phone: mobile(), relation: "mother" },
      ],
    });
  expect(admitted.status, JSON.stringify(admitted.body)).toBe(201);
  studentId = admitted.body.id;
  motherId = admitted.body.guardians[1].userId;
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await w?.cleanup();
  await app?.close();
});

describe("certificate text", () => {
  it("writes dates the way certificates do", () => {
    expect(dateInWords("2014-05-12")).toBe("Twelfth May Two Thousand and Fourteen");
    expect(dateInWords("1999-12-31")).toBe("Thirty-First December One Thousand Nine Hundred and Ninety-Nine");
    expect(dateInWords("2020-01-20")).toBe("Twentieth January Two Thousand and Twenty");
    expect(longDate("2026-04-01")).toBe("1 April 2026");
    expect(printable("Zoë “Ana” – Gupta नमस्ते")).toBe('Zoë "Ana" - Gupta नमस्ते');
    // a letter the typeface lacks keeps its plain form; what has none is left out
    expect(printable("Ṛṣi Śarmā\u0007 😀 क्षत्रिय")).toBe("Rsi Śarmā क्षत्रिय");
  });

  it("makes a one-page PDF for each kind, with a name in Hindi", async () => {
    for (const kind of ["bonafide", "character", "transfer"] as const) {
      const pdf = await certificatePdf({
        kind,
        number: "XX/2026-27/0001",
        issuedOn: "2026-12-15",
        issuedBy: "Office",
        details: {
          name: "आरव Sharma",
          admissionNo: "1",
          gender: null,
          dateOfBirth: null,
          father: null,
          mother: null,
          guardian: "A Guardian",
          classLabel: "LKG A",
          sessionName: "2026-27",
          admissionDate: null,
          category: null,
          leftOn: "2026-12-01",
          reason: "Moving",
          conduct: "Good",
        },
        school: { name: "A Very Long School Name That Goes On And On Senior Secondary", address: null, board: null, contact: null, color: null, logo: null },
        cancelled: kind === "character",
      });
      const doc = await PDFDocument.load(pdf);
      expect(doc.getPageCount()).toBe(1);
    }
  });
});

describe("issuing certificates", () => {
  let bonafide: { id: string; number: string };

  it("issues a numbered bonafide certificate and makes its PDF in the worker", async () => {
    expect((await api.post("/api/v2/certificates").set(auth(teacher)).send({ kind: "bonafide", studentId, purpose: "Passport" })).status).toBe(403);
    const res = await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "bonafide", studentId, purpose: "Passport application" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    bonafide = res.body;
    expect(res.body).toMatchObject({
      kind: "bonafide",
      number: `BC/${YEAR}/0001`,
      studentName: "Ishaan Mehta",
      classLabel: "6 A",
      purpose: "Passport application",
      status: "queued",
      issuedBy: "Admin A",
      details: { father: "Vikram Mehta", mother: "Neha Mehta", dateOfBirth: "2014-05-12", sessionName: YEAR },
    });

    const early = await api.get(`/api/v2/certificates/${bonafide.id}/url`).set(auth(admin));
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("CERTIFICATE_NOT_READY");

    await render(bonafide.id);
    const ready = await api.get(`/api/v2/certificates/${bonafide.id}`).set(auth(admin));
    expect(ready.body.status).toBe("ready");
    const link = await api.get(`/api/v2/certificates/${bonafide.id}/url`).set(auth(admin));
    expect(link.status).toBe(200);
    const file = await request(app.getHttpServer()).get(pathOf(link.body.url)).buffer(true);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.headers["content-disposition"]).toContain(`BC-${YEAR}-0001.pdf`);
    const doc = await PDFDocument.load(file.body as Buffer);
    expect(doc.getTitle()).toBe(`Bonafide certificate BC/${YEAR}/0001`);
    expect(doc.getAuthor()).toBe("Test School A");

    const log = await api.get("/api/v2/audit?action=certificate.issue").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: "Ishaan Mehta", after: { kind: "bonafide", number: `BC/${YEAR}/0001` } });
  });

  it("numbers each kind in its own series", async () => {
    const second = await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "bonafide", studentId, purpose: "Bank account" });
    expect(second.body.number).toBe(`BC/${YEAR}/0002`);
    const character = await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "character", studentId, conduct: "Very good" });
    expect(character.status, JSON.stringify(character.body)).toBe(201);
    expect(character.body.number).toBe(`CC/${YEAR}/0001`);
    const bad = await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "character", studentId, conduct: "Brilliant" });
    expect(bad.status).toBe(422);
  });

  it("a TC marks the student as gone and closes the parents' access", async () => {
    const future = await api
      .post("/api/v2/certificates")
      .set(auth(admin))
      .send({ kind: "transfer", studentId, leftOn: "2099-01-01", reason: "Family moving to Pune", conduct: "Good" });
    expect(future.status).toBe(422);
    const res = await api
      .post("/api/v2/certificates")
      .set(auth(admin))
      .send({ kind: "transfer", studentId, leftOn: TODAY, appliedOn: TODAY, reason: "Family moving to Pune", conduct: "Good", promotion: "na" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({
      number: `TC/${YEAR}/0001`,
      purpose: "Family moving to Pune",
      details: { subjects: ["English", "Mathematics", "Science"], leftOn: TODAY },
    });
    await render(res.body.id);

    const student = await api.get(`/api/v2/students/${studentId}`).set(auth(admin));
    expect(student.body).toMatchObject({ status: "tc_issued", leftOn: TODAY, leftReason: "Family moving to Pune" });
    expect(student.body.enrolments[0].status).toBe("left");
    const mother = await w.db.school(w.A.id, (tx) => tx.membership.findFirst({ where: { userId: motherId, schoolId: w.A.id } }));
    // read-only for the school's window after leaving (see leavers.test.ts)
    expect(mother?.status).toBe("active");

    const again = await api
      .post("/api/v2/certificates")
      .set(auth(admin))
      .send({ kind: "transfer", studentId, leftOn: TODAY, reason: "Again", conduct: "Good" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("TC_EXISTS");
    const bonafide = await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "bonafide", studentId, purpose: "Passport application" });
    expect(bonafide.status).toBe(409);
    expect(bonafide.body.error.code).toBe("NOT_STUDYING");
    // a character certificate is still possible
    expect((await api.post("/api/v2/certificates").set(auth(admin)).send({ kind: "character", studentId, conduct: "Good" })).status).toBe(201);
  });

  it("cancels a certificate: its PDF is made again, stamped, and a new TC can be issued", async () => {
    const list = await api.get(`/api/v2/certificates?kind=transfer&studentId=${studentId}`).set(auth(admin));
    const tc = list.body.items[0];
    const before = await w.db.school(w.A.id, (tx) => tx.certificate.findUniqueOrThrow({ where: { id: tc.id } }));
    const res = await api.post(`/api/v2/certificates/${tc.id}/cancel`).set(auth(admin)).send({ reason: "Wrong leaving date" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "queued", cancelReason: "Wrong leaving date" });
    expect(res.body.cancelledAt).toBeTruthy();
    await render(tc.id);
    const after = await w.db.school(w.A.id, (tx) => tx.certificate.findUniqueOrThrow({ where: { id: tc.id }, include: { file: true } }));
    expect(after.status).toBe("ready");
    expect(after.fileId).not.toBe(before.fileId);
    expect(after.file?.replacesId).toBe(before.fileId);
    const old = await w.db.school(w.A.id, (tx) => tx.file.findUniqueOrThrow({ where: { id: before.fileId! } }));
    expect(old.deletedAt).toBeTruthy();
    expect((await api.post(`/api/v2/certificates/${tc.id}/cancel`).set(auth(admin)).send({ reason: "Twice" })).status).toBe(409);

    const reissued = await api
      .post("/api/v2/certificates")
      .set(auth(admin))
      .send({ kind: "transfer", studentId, leftOn: TODAY, reason: "Family moving to Pune", conduct: "Good" });
    expect(reissued.status).toBe(201);
    expect(reissued.body.number).toBe(`TC/${YEAR}/0002`);
  });

  it("lists certificates newest first, by page, with search", async () => {
    const page = await api.get("/api/v2/certificates?limit=2").set(auth(admin));
    expect(page.body.items).toHaveLength(2);
    expect(page.body.items[0].number).toBe(`TC/${YEAR}/0002`);
    const next = await api.get(`/api/v2/certificates?limit=50&cursor=${page.body.nextCursor}`).set(auth(admin));
    expect(next.body.items).toHaveLength(4);
    expect(next.body.nextCursor).toBeNull();
    const found = await api.get("/api/v2/certificates?q=CC/").set(auth(admin));
    expect(found.body.items.map((c: { number: string }) => c.number).sort()).toEqual([`CC/${YEAR}/0001`, `CC/${YEAR}/0002`]);
  });
});
