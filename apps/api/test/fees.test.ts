import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import request from "supertest";
import { todayIn } from "@erp/contracts";
import { createDb, hashPassword } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { FeesService } from "../src/fees/fees.service";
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
let accountant: string;
let principal: string;
let parent: string;
let student: string;
const made: string[] = [];
let aarav = "";
let kavya = "";
let ishaan = "";
let session = "";
const classes: Record<string, string> = {};
const heads: Record<string, string> = {};
const terms: Record<string, string> = {};
const receipts: Record<string, string> = {};
const kavyaGuardian = `+9174${String(Date.now() % 100_000_000).padStart(8, "0")}`;
const ishaanGuardian = `+9172${String(Date.now() % 100_000_000).padStart(8, "0")}`;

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

type Instalment = {
  id: string;
  name: string;
  status: string;
  payable: number;
  paid: number;
  balance: number;
  fine: { amount: number; owed: number; waived: number };
};
const feesOf = async (who: string, id: string) => {
  const r = await api.get(`/api/v2/fees/students/${id}`).set(auth(who));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as {
    dues: { plan: string; instalments: Instalment[]; totals: Record<string, number> };
    receipts: { id: string; number: string; status: string }[];
    can: Record<string, boolean>;
  };
};
const collect = (who: string, body: object) =>
  api
    .post("/api/v2/fees/receipts")
    .set(auth(who))
    .send({ mode: "cash", paidOn: today(), ...body });
const sheetRows = async (data: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as never);
  const rows: string[][] = [];
  wb.worksheets[0]!.eachRow((row) => rows.push((row.values as unknown[]).slice(1).map((v) => String(v ?? ""))));
  return rows;
};
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
const audits = (action: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.auditLog.findMany({ where: { schoolId: w.A.id, action }, orderBy: { createdAt: "asc" }, select: { after: true, before: true } }),
  );

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" })).body.tokens
    ?.accessToken;

  // the accounts office and the principal
  const hash = await hashPassword(PASSWORD);
  for (const [key, role] of [
    ["accountant", w.A.roles.accountant],
    ["principal", w.A.roles.principal],
  ] as const) {
    const phone = `+9173${String((Date.now() + made.length) % 100_000_000).padStart(8, "0")}`;
    const u = await w.db.platform((tx) =>
      tx.user.create({ data: { name: key === "accountant" ? "Accounts Office" : "The Principal", phone, passwordHash: hash } }),
    );
    made.push(u.id);
    await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: role! } }));
    const t = (await signIn(app, phone)).accessToken;
    if (key === "accountant") accountant = t;
    else principal = t;
  }

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const sections: Record<string, string> = {};
  for (const k of s.body.classes) {
    classes[k.name] = k.id;
    sections[k.name] = k.sections[0].id;
  }
  const admit = async (name: string, k: string, extra: object = {}) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[k], admissionDate: year().from, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body;
  };
  const a = await admit("Aarav Gupta", "Class 6", {
    admissionNo: w.admissionNo,
    guardians: [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }],
  });
  aarav = a.id;
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.admissionNo } }),
  );
  kavya = (await admit("Kavya Singh", "Class 6", { guardians: [{ name: "Mother of Kavya", phone: kavyaGuardian.replace("+91", ""), relation: "mother" }] })).id;
  ishaan = (await admit("Ishaan Rao", "Class 7", { guardians: [{ name: "Father of Ishaan", phone: ishaanGuardian.replace("+91", ""), relation: "father" }] }))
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
  await db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: { in: [kavyaGuardian, ishaanGuardian] } }] } }));
  await db.disconnect();
  await app?.close();
});

describe("fee heads and concessions", () => {
  it("are kept by the accounts office; a head in use is archived, not deleted", async () => {
    expect((await api.post("/api/v2/fees/heads").set(auth(teacher)).send({ name: "Tuition" })).status).toBe(403);
    expect((await api.get("/api/v2/fees/heads").set(auth(teacher))).status).toBe(403);
    for (const [name, kind, applies] of [
      ["Tuition", "tuition", "all"],
      ["Admission", "admission", "new_admissions"],
      ["Transport", "transport", "opted"],
      ["Library", "other", "all"],
    ]) {
      const r = await api.post("/api/v2/fees/heads").set(auth(accountant)).send({ name, kind, applies });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    const dup = await api.post("/api/v2/fees/heads").set(auth(accountant)).send({ name: "tuition" });
    expect(dup.body.error.code).toBe("NAME_TAKEN");
    const list = await api.get("/api/v2/fees/heads").set(auth(principal));
    expect(list.status).toBe(200);
    for (const h of list.body) heads[h.name] = h.id;
    expect(list.body.map((h: { name: string; applies: string }) => [h.name, h.applies])).toEqual([
      ["Tuition", "all"],
      ["Admission", "new_admissions"],
      ["Transport", "opted"],
      ["Library", "all"],
    ]);
    const order = await api
      .put("/api/v2/fees/heads/order")
      .set(auth(accountant))
      .send({ ids: [heads.Tuition, heads.Transport, heads.Admission, heads.Library] });
    expect(order.body.map((h: { name: string }) => h.name)).toEqual(["Tuition", "Transport", "Admission", "Library"]);
    // nothing uses Library yet, so it goes for good
    const gone = await api.delete(`/api/v2/fees/heads/${heads.Library}`).set(auth(accountant));
    expect(gone.body.map((h: { name: string }) => h.name)).toEqual(["Tuition", "Transport", "Admission"]);
    expect((await audits("fees.head_delete")).length).toBe(1);
  });

  it("concessions are a percentage or an amount, on some heads or all", async () => {
    const bad = await api.post("/api/v2/fees/concessions").set(auth(accountant)).send({ name: "Too much", mode: "percent", value: 120 });
    expect(bad.status).toBe(422);
    const r = await api
      .post("/api/v2/fees/concessions")
      .set(auth(accountant))
      .send({ name: "Sibling", mode: "percent", value: 50, headIds: [heads.Tuition] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const staff = await api.post("/api/v2/fees/concessions").set(auth(accountant)).send({ name: "Staff ward", mode: "amount", value: 1000 });
    expect(staff.status).toBe(201);
    const list = await api.get("/api/v2/fees/concessions").set(auth(principal));
    expect(list.body.map((c: { name: string; text: string }) => [c.name, c.text])).toEqual([
      ["Sibling", "50% off Tuition"],
      ["Staff ward", "₹1,000 off each fee per instalment"],
    ]);
  });
});

describe("a class's fee plan", () => {
  const plan = (who: string, k: string, body: object) => api.put(`/api/v2/fees/plans/${classes[k]}`).set(auth(who)).send(body);

  it("is drafted in instalments, checked, then published for families", async () => {
    const outside = await plan(accountant, "Class 6", { instalments: [{ name: "Term 1", dueOn: addDays(year().to, 5), amounts: { [heads.Tuition!]: 100 } }] });
    expect(outside.status).toBe(422);
    const r = await plan(accountant, "Class 6", {
      instalments: [
        { name: "Term 1", dueOn: day(-20), amounts: { [heads.Tuition!]: 10000, [heads.Admission!]: 2000, [heads.Transport!]: 1500 } },
        { name: "Term 2", dueOn: day(40), amounts: { [heads.Tuition!]: 10000, [heads.Transport!]: 1500 } },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "draft" });
    for (const i of r.body.instalments) terms[i.name] = i.id;
    // a draft isn't the family's yet
    expect((await feesOf(accountant, aarav)).dues.plan).toBe("draft");
    const early = await api.get(`/api/v2/my/fees?studentId=${aarav}`).set(auth(parent));
    expect(early.body.dues).toMatchObject({ plan: "draft", instalments: [], totals: { due: 0 } });

    expect((await api.post(`/api/v2/fees/plans/${classes["Class 6"]}/publish`).set(auth(principal))).status).toBe(403);
    const pub = await api.post(`/api/v2/fees/plans/${classes["Class 6"]}/publish`).set(auth(accountant));
    expect(pub.status, JSON.stringify(pub.body)).toBe(201);
    expect(pub.body).toMatchObject({ status: "published", publishedByName: "Accounts Office" });

    const list = await api.get("/api/v2/fees/plans").set(auth(principal));
    const six = list.body.plans.find((p: { class: { name: string } }) => p.class.name === "Class 6");
    // the total counts the heads everyone pays (not the new-admission or opted ones)
    expect(six).toMatchObject({ status: "published", students: 2, total: 20000 });
  });

  it("copies to other classes as drafts", async () => {
    const r = await api
      .post(`/api/v2/fees/plans/${classes["Class 6"]}/copy`)
      .set(auth(accountant))
      .send({ classIds: [classes["Class 7"]] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const seven = await api.get(`/api/v2/fees/plans/${classes["Class 7"]}`).set(auth(accountant));
    expect(seven.body.status).toBe("draft");
    expect(seven.body.instalments.map((i: { name: string }) => i.name)).toEqual(["Term 1", "Term 2"]);
    expect((await feesOf(accountant, ishaan)).dues.plan).toBe("draft");
  });
});

describe("a student's dues", () => {
  it("count new-admission fees for new students and opted fees only for those who take them", async () => {
    const f = await feesOf(accountant, aarav);
    expect(f.dues.plan).toBe("published");
    expect(f.dues.instalments.map((i) => [i.name, i.payable])).toEqual([
      ["Term 1", 12000],
      ["Term 2", 10000],
    ]);
    // transport, for Aarav only
    const t = await api
      .put(`/api/v2/fees/students/${aarav}/heads`)
      .set(auth(accountant))
      .send({ heads: [{ headId: heads.Transport }] });
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(t.body.dues.instalments.map((i: Instalment) => i.payable)).toEqual([13500, 11500]);
    // only opted heads can be added to a student
    const tuition = await api
      .put(`/api/v2/fees/students/${aarav}/heads`)
      .set(auth(accountant))
      .send({ heads: [{ headId: heads.Tuition }] });
    expect(tuition.status).toBe(422);
    const term1 = t.body.dues.instalments[0];
    expect(term1.status).toBe(day(-20) < today() ? "overdue" : "due");
  });

  it("take off concessions, which the principal gives (audited)", async () => {
    expect((await api.put(`/api/v2/fees/students/${kavya}/concessions`).set(auth(accountant)).send({ concessionIds: [] })).status).toBe(403);
    const list = await api.get("/api/v2/fees/concessions").set(auth(principal));
    const sibling = list.body.find((c: { name: string }) => c.name === "Sibling").id;
    const r = await api
      .put(`/api/v2/fees/students/${kavya}/concessions`)
      .set(auth(principal))
      .send({ concessionIds: [sibling], note: "Brother in Class 9" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // half the tuition off, new admission fee in full
    expect(r.body.dues.instalments.map((i: Instalment) => i.payable)).toEqual([7000, 5000]);
    expect(r.body.dues.totals.concession).toBe(10000);
    expect(r.body.concessions).toMatchObject([{ name: "Sibling", note: "Brother in Class 9", grantedByName: "The Principal" }]);
    expect((await audits("fees.student_concessions")).at(-1)?.after).toMatchObject({ concessions: "Sibling" });
  });
});

describe("the counter", () => {
  it("checks the amount, the date and the cheque number", async () => {
    expect((await collect(teacher, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 100 })).status).toBe(403);
    expect((await collect(principal, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 100 })).status).toBe(403);
    const over = await collect(accountant, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 13501 });
    expect(over.status).toBe(422);
    expect(over.body.error.message).toMatch(/more than the ₹13,500 due/);
    expect((await collect(accountant, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 100, paidOn: addDays(today(), 1) })).status).toBe(422);
    expect((await collect(accountant, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 100, mode: "cheque" })).status).toBe(422);
  });

  it("gives numbered receipts, spreads the money over the oldest heads first and tells the family", async () => {
    const first = await collect(accountant, { studentId: aarav, instalmentIds: [terms["Term 1"]], amount: 11000, note: "Paid by mother" });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    session = first.body.session;
    expect(first.body).toMatchObject({
      number: `R/${session}/00001`,
      amount: 11000,
      mode: "cash",
      status: "paid",
      fileStatus: "queued",
      collectedByName: "Accounts Office",
      canCancel: true,
    });
    expect(first.body.lines.map((l: { head: string; amount: number }) => [l.head, l.amount])).toEqual([
      ["Tuition", 10000],
      ["Transport", 1000],
    ]);
    receipts.first = first.body.id;

    const second = await collect(accountant, {
      studentId: aarav,
      instalmentIds: [terms["Term 1"], terms["Term 2"]],
      amount: 3000,
      mode: "upi",
      reference: "UPI-778812",
    });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.number).toBe(`R/${session}/00002`);
    expect(second.body.lines.map((l: { instalment: string; head: string; amount: number }) => [l.instalment, l.head, l.amount])).toEqual([
      ["Term 1", "Transport", 500],
      ["Term 1", "Admission", 2000],
      ["Term 2", "Tuition", 500],
    ]);
    receipts.second = second.body.id;

    const f = await feesOf(accountant, aarav);
    expect(f.dues.instalments.map((i) => [i.name, i.status, i.paid, i.balance])).toEqual([
      ["Term 1", "paid", 13500, 0],
      ["Term 2", "due", 500, 11000],
    ]);
    expect(f.receipts.map((r) => r.number)).toEqual([`R/${session}/00002`, `R/${session}/00001`]);

    const inbox = await w.db.school(w.A.id, (tx) =>
      tx.notification.findMany({
        where: { schoolId: w.A.id, userId: w.people.parent.id, category: "fees" },
        orderBy: { createdAt: "asc" },
        select: { title: true, data: true },
      }),
    );
    expect(inbox.map((n) => n.title)).toEqual(["Fee received: ₹11,000 for Aarav", "Fee received: ₹3,000 for Aarav"]);
    expect(inbox[0]!.data).toMatchObject({ kind: "fee_receipt", receiptId: receipts.first, studentId: aarav });
    expect((await audits("fees.receipt")).map((a) => (a.after as { number: string }).number)).toEqual([`R/${session}/00001`, `R/${session}/00002`]);
  });

  it("makes the receipt PDF in the worker", async () => {
    const early = await api.get(`/api/v2/fees/receipts/${receipts.first}/pdf`).set(auth(accountant));
    // the dev worker may have made it already; otherwise the link waits for it
    if (early.status !== 200) expect(early.body.error.code).toBe("RECEIPT_NOT_READY");
    expect(await app.get(FeesService).render(w.A.id, receipts.first!)).toEqual({ ready: true });
    const r = await api.get(`/api/v2/fees/receipts/${receipts.first}`).set(auth(accountant));
    expect(r.body.fileStatus).toBe("ready");
    const link = await api.get(`/api/v2/fees/receipts/${receipts.first}/pdf`).set(auth(accountant));
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    const file = await request(app.getHttpServer()).get(new URL(link.body.url).pathname).buffer(true);
    expect(file.headers["content-type"]).toBe("application/pdf");
    const pdf = await PDFDocument.load(file.body as Buffer);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe(`Fee receipt R/${session}/00001`);
  });

  it("lists receipts with totals by mode, and exports them", async () => {
    const all = await api.get("/api/v2/fees/receipts").set(auth(principal));
    expect(all.status).toBe(200);
    expect(all.body.items.map((r: { number: string }) => r.number)).toEqual([`R/${session}/00002`, `R/${session}/00001`]);
    expect(all.body.totals).toMatchObject({ count: 2, amount: 14000 });
    expect(all.body.totals.byMode).toEqual([
      { mode: "cash", amount: 11000, count: 1 },
      { mode: "upi", amount: 3000, count: 1 },
    ]);
    const upi = await api.get("/api/v2/fees/receipts?mode=upi").set(auth(principal));
    expect(upi.body.items.length).toBe(1);
    const q = await api.get(`/api/v2/fees/receipts?q=${encodeURIComponent("UPI-778812")}`).set(auth(principal));
    expect(q.body.items.map((r: { id: string }) => r.id)).toEqual([receipts.second]);

    const x = await api
      .get("/api/v2/fees/receipts/export")
      .set(auth(accountant))
      .buffer(true)
      .parse(binary as never);
    expect(x.status).toBe(200);
    const rows = await sheetRows(x.body as Buffer);
    expect(rows.filter((r) => r.some((c) => c.startsWith("R/"))).length).toBe(2);
    expect(rows.flat()).toContain(`R/${session}/00001`);
  });
});

describe("late fines", () => {
  it("follow the school's rule; letting one go needs the waive permission and is audited", async () => {
    const set = await api
      .put("/api/v2/fees/settings")
      .set(auth(accountant))
      .send({
        lateFine: { mode: "flat", amount: 200, graceDays: 0, max: 0 },
        reminders: { beforeDays: 3, overdueEvery: 7, overdueMax: 3, perFamilyMonthly: 4 },
        receiptPrefix: "r",
      });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body).toMatchObject({ receiptPrefix: "R", lateFine: { mode: "flat", amount: 200 } });
    if (day(-20) >= today()) return; // early April: nothing is late yet

    // Kavya's Term 1 is late: the fine is owed on top
    const k = await feesOf(accountant, kavya);
    const t1 = k.dues.instalments[0]!;
    expect(t1.fine).toMatchObject({ amount: 200, owed: 200 });
    expect(k.dues.totals.fineOwed).toBe(200);
    // the accounts office can't let it go at the counter
    const no = await collect(accountant, { studentId: kavya, instalmentIds: [t1.id], amount: 7000, waiveFine: { reason: "Family emergency" } });
    expect(no.status).toBe(403);
    // the principal lets half of it go
    const half = await api
      .post(`/api/v2/fees/students/${kavya}/waive`)
      .set(auth(principal))
      .send({ instalmentId: t1.id, amount: 100, reason: "Family emergency" });
    expect(half.status, JSON.stringify(half.body)).toBe(201);
    expect(half.body.dues.instalments[0].fine).toMatchObject({ waived: 100, owed: 100 });
    expect(
      (await api.post(`/api/v2/fees/students/${kavya}/waive`).set(auth(principal)).send({ instalmentId: t1.id, amount: 500, reason: "Too much" })).status,
    ).toBe(422);
    // the rest is paid with the instalment
    const paid = await collect(accountant, { studentId: kavya, instalmentIds: [t1.id], amount: 7100 });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(paid.body.lines.at(-1)).toMatchObject({ head: "Late fine", amount: 100 });
    const after = await feesOf(accountant, kavya);
    expect(after.dues.instalments[0]).toMatchObject({ status: "paid", fine: { owed: 0 } });
    expect((await audits("fees.fine_waive")).map((a) => a.after)).toEqual([{ instalment: "Term 1", amount: 100, reason: "Family emergency" }]);
  });
});

describe("cancelling a receipt", () => {
  it("needs a reason and the cancel permission, keeps the number and puts the dues back", async () => {
    expect((await api.post(`/api/v2/fees/receipts/${receipts.second}/cancel`).set(auth(principal)).send({ reason: "Wrong" })).status).toBe(403);
    expect((await api.post(`/api/v2/fees/receipts/${receipts.second}/cancel`).set(auth(accountant)).send({ reason: "" })).status).toBe(422);
    const r = await api.post(`/api/v2/fees/receipts/${receipts.second}/cancel`).set(auth(accountant)).send({ reason: "UPI payment bounced" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      status: "cancelled",
      cancelReason: "UPI payment bounced",
      cancelledByName: "Accounts Office",
      fileStatus: "queued",
      canCancel: false,
    });
    expect((await api.post(`/api/v2/fees/receipts/${receipts.second}/cancel`).set(auth(accountant)).send({ reason: "Again" })).body.error.code).toBe(
      "ALREADY_CANCELLED",
    );
    const f = await feesOf(accountant, aarav);
    expect(f.dues.instalments.map((i) => [i.name, i.paid])).toEqual([
      ["Term 1", 11000],
      ["Term 2", 0],
    ]);
    // the cancelled PDF is stamped and made again
    expect(await app.get(FeesService).render(w.A.id, receipts.second!)).toEqual({ ready: true });
    const list = await api.get("/api/v2/fees/receipts?status=paid").set(auth(accountant));
    expect(list.body.totals).toMatchObject({ amount: day(-20) < today() ? 18100 : 11000 });
    expect((await audits("fees.receipt_cancel")).at(-1)?.after).toMatchObject({ reason: "UPI payment bounced" });
  });

  it("locks the plan: no unpublishing or removing an instalment once money has come in", async () => {
    expect((await api.post(`/api/v2/fees/plans/${classes["Class 6"]}/unpublish`).set(auth(accountant))).body.error.code).toBe("PLAN_PAID");
    const plan = await api.get(`/api/v2/fees/plans/${classes["Class 6"]}`).set(auth(accountant));
    const t1 = plan.body.instalments.find((i: { name: string }) => i.name === "Term 1");
    expect(t1.locked).toBe(true);
    const r = await api
      .put(`/api/v2/fees/plans/${classes["Class 6"]}`)
      .set(auth(accountant))
      .send({ instalments: [{ name: "Whole year", dueOn: day(40), amounts: { [heads.Tuition!]: 20000 } }] });
    expect(r.body.error.code).toBe("INSTALMENT_PAID");
  });
});

describe("who owes what", () => {
  it("lists each student's dues by class and status, and exports them", async () => {
    const all = await api.get(`/api/v2/fees/dues?classId=${classes["Class 6"]}`).set(auth(principal));
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.rows.map((r: { student: { name: string } }) => r.student.name).sort()).toEqual(["Aarav Gupta", "Kavya Singh"]);
    // the year's classes come with it, for the list's filters
    expect(all.body.classes.find((k: { id: string }) => k.id === classes["Class 6"])?.sections.length).toBeGreaterThan(0);
    const a = all.body.rows.find((r: { student: { id: string } }) => r.student.id === aarav);
    expect(a.due).toBe(2500 + 11500 + (day(-20) < today() ? 200 : 0));
    expect((await api.get("/api/v2/fees/dues").set(auth(teacher))).status).toBe(403);
    const x = await api
      .get("/api/v2/fees/dues/export")
      .set(auth(accountant))
      .buffer(true)
      .parse(binary as never);
    expect(x.status).toBe(200);
    expect((await sheetRows(x.body as Buffer)).flat()).toContain("Aarav Gupta");
  });
});

describe("the family", () => {
  it("sees its own child's dues and receipts, and nobody else's", async () => {
    const mine = await api.get("/api/v2/my/fees").set(auth(parent));
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.student).toMatchObject({ id: aarav, name: "Aarav Gupta" });
    expect(mine.body.dues.plan).toBe("published");
    expect(mine.body.receipts.map((r: { number: string; status: string }) => [r.number, r.status])).toEqual([
      [`R/${session}/00002`, "cancelled"],
      [`R/${session}/00001`, "paid"],
    ]);
    expect(mine.body.online).toEqual({ enabled: false, provider: "off" });
    expect((await api.get(`/api/v2/my/fees?studentId=${kavya}`).set(auth(parent))).status).toBe(404);
    const link = await api.get(`/api/v2/my/fees/receipts/${receipts.first}`).set(auth(parent));
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    expect(link.body.url).toContain("/files/local/");
    const kavyaReceipt = (await feesOf(accountant, kavya)).receipts[0];
    if (kavyaReceipt) expect((await api.get(`/api/v2/my/fees/receipts/${kavyaReceipt.id}`).set(auth(parent))).status).toBe(404);
    // the student's own login sees the same
    const own = await api.get("/api/v2/my/fees").set(auth(student));
    expect(own.body.student.id).toBe(aarav);
    // staff use the office screens
    expect((await api.get("/api/v2/my/fees").set(auth(teacher))).status).toBe(404);
  });
});
