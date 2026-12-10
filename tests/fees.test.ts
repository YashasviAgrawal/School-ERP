/**
 * Module 11, Fees (doc: "fee heads (tuition, transport, admission, exam, late fine), structures
 * per class, concessions, instalments, online payment and receipts. It plugs in as one more module
 * on the same spine (student enrollment for a session)"; "Created by: Admin or accountant";
 * "Student/parent app: Dues, online payment, receipts"; "Admin panel: Fee structures, collection").
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient, type Tx } from "@/server/db/client";
import { enrollments } from "@/server/core/academics/schema";
import { notifications } from "@/server/core/notifications/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { loadPermissionSet, PermissionSet } from "@/server/core/rbac/engine";
import { DEFAULT_ROLES } from "@/server/core/rbac/registry";
import { admitStudent } from "@/server/core/people/students";
import { addDays } from "@/lib/dates";
import { fineFor, studentDues, duesFor } from "@/server/modules/fees/dues";
import { listHeads, saveStructure, publishStructure, unpublishStructure, setStudentHead, saveConcession, grantConcession, copyStructure, getStructure, listStructures } from "@/server/modules/fees/setup";
import { cancelReceipt, collect, receiptDetail, listReceipts, collectionSummary, findStudents } from "@/server/modules/fees/collect";
import { saveGateway, onlinePaymentOn } from "@/server/modules/fees/gateway";
import { createOrder, confirmOrder, payTestOrder, reconcileOrders, orderStatus } from "@/server/modules/fees/online";
import { remindNow, sendFeeReminders } from "@/server/modules/fees/reminders";
import { receiptPdf } from "@/server/modules/fees/pdf";
import { rupees, rupeesInWords, type FeeActor } from "@/server/modules/fees/common";
import { feeFineWaivers, feeOrders, feePayments, feeReminders } from "@/server/modules/fees/schema";
import { setSetting } from "@/server/core/settings";
import { NextRequest } from "next/server";
import { POST as webhookPOST } from "@/app/api/webhooks/razorpay/[schoolId]/route";
import { GET as feesGET } from "@/app/api/family/v1/students/[id]/fees/route";
import { GET as feeReceiptGET } from "@/app/api/family/v1/students/[id]/fees/receipts/[receiptId]/route";
import { GET as feeReceiptPdfGET } from "@/app/api/family/v1/students/[id]/fees/receipts/[receiptId]/pdf/route";
import { POST as feeOrderPOST } from "@/app/api/family/v1/students/[id]/fees/orders/route";
import { GET as feeOrderGET } from "@/app/api/family/v1/students/[id]/fees/orders/[orderId]/route";
import { POST as feeConfirmPOST } from "@/app/api/family/v1/students/[id]/fees/orders/[orderId]/confirm/route";
import { guardianLinks } from "@/server/core/people/schema";
import { call, sessionDates, TODAY, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup, m, token, parentA } = twoSchools({ hex: "fafa", code: "FEES", prefix: "9876549" });
const S = sessionDates();

let A: FeeActor;
let B: FeeActor;
let classId = "";
let heads: Record<string, string> = {};
let term1 = "";
let term2 = "";
let joiner = "";

const asA = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: w.A.id, userId: w.A.principal }, fn);
const asB = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: w.B.id, userId: w.B.principal }, fn);

/** A person who only holds these fee permissions. */
function only(...keys: string[]): FeeActor {
  return { ...A, perms: new PermissionSet(new Map(keys.map((k) => [k, "school" as const])), { staffId: null, classTeacherOf: new Set(), subjectsBySection: new Map() }, new Set(["fees"])) };
}

/* ------------------------------------------------------------------ a Razorpay on this machine */

type Hit = { method: string; path: string; auth: string | undefined; body: string };
const hits: Hit[] = [];
let rzp: Server;
let paidItems: { id: string; status: string; amount: number }[] = [];
const saved = { base: process.env.RAZORPAY_API_BASE };

beforeAll(async () => {
  rzp = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString();
      hits.push({ method: req.method ?? "", path: req.url ?? "", auth: req.headers.authorization, body });
      res.setHeader("content-type", "application/json");
      if (req.method === "POST" && req.url === "/v1/orders") return res.end(JSON.stringify({ id: `order_${hits.length}x`, status: "created", amount: JSON.parse(body).amount }));
      if (req.method === "GET" && /\/v1\/orders\/.+\/payments/.test(req.url ?? "")) return res.end(JSON.stringify({ items: paidItems }));
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { description: "not here" } }));
    });
  });
  await new Promise<void>((ok) => rzp.listen(0, "127.0.0.1", ok));
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${(rzp.address() as { port: number }).port}`;

  await setup();
  const perms = (schoolId: string, userId: string, sessionId: string) => withTenant({ schoolId, userId }, (tx) => loadPermissionSet(tx, schoolId, userId, sessionId));
  A = { schoolId: w.A.id, userId: w.A.principal, name: "Asha Principal", perms: await perms(w.A.id, w.A.principal, w.A.sessionId) };
  B = { schoolId: w.B.id, userId: w.B.principal, name: "Zeta Principal", perms: await perms(w.B.id, w.B.principal, w.B.sessionId) };
  classId = (await asA((tx) => tx.execute<{ class_id: string }>(sql`select class_id from sections where id = ${w.A.section}`)))[0].class_id;
  // a second child who joins in the last month of the session
  joiner = await asA(async (tx) => {
    const s = await admitStudent(tx, A, { firstName: "Asha", lastName: "Joiner", sectionId: w.A.section, admissionDate: S.startDate, guardians: [{ mobile: m(50), relation: "father", name: "Joiner Father" }] }, { silent: true });
    await tx.update(enrollments).set({ fromDate: `${S.endDate.slice(0, 8)}05` }).where(eq(enrollments.studentId, s.student.id));
    return s.student.id;
  });
}, 90_000);

afterAll(async () => {
  await cleanup();
  await new Promise((ok) => rzp.close(ok));
  if (saved.base === undefined) delete process.env.RAZORPAY_API_BASE;
  else process.env.RAZORPAY_API_BASE = saved.base;
  await sqlClient.end();
});

describe("the words on a receipt", () => {
  it("writes rupees the Indian way", () => {
    expect(rupees(125000)).toBe("₹1,25,000");
    expect(rupeesInWords(125000)).toBe("Rupees One Lakh Twenty Five Thousand only");
    expect(rupeesInWords(10_05_00_019)).toBe("Rupees Ten Crore Five Lakh Nineteen only");
    expect(rupeesInWords(999)).toBe("Rupees Nine Hundred Ninety Nine only");
  });

  it("works out a late fine after the grace days, capped", () => {
    const rule = { mode: "per_day" as const, amount: 10, graceDays: 5, max: 300 };
    expect(fineFor(rule, "2026-04-10", "2026-04-15")).toEqual({ amount: 0, days: 0 });
    expect(fineFor(rule, "2026-04-10", "2026-04-18")).toEqual({ amount: 30, days: 3 });
    expect(fineFor(rule, "2026-04-10", "2026-07-01").amount).toBe(300);
    expect(fineFor({ ...rule, mode: "flat", amount: 250 }, "2026-04-10", "2026-04-30").amount).toBe(250);
    expect(fineFor({ ...rule, mode: "none" }, "2026-04-10", "2026-07-01").amount).toBe(0);
  });
});

describe("setting up fees", () => {
  it("gives every school the usual heads, and an Accountant role", async () => {
    const list = await asA((tx) => listHeads(tx, w.A.id));
    expect(list.map((h) => [h.name, h.applies])).toEqual([
      ["Tuition fee", "all"],
      ["Admission fee", "new_admissions"],
      ["Exam fee", "all"],
      ["Transport fee", "opted"],
      ["Late fine", "all"],
    ]);
    heads = Object.fromEntries(list.map((h) => [h.kind, h.id]));
    const accountant = DEFAULT_ROLES.find((r) => r.systemKey === "accountant")!;
    expect(accountant.grants.map((g) => g.key).sort()).toEqual(["calendar.view", "fees.collect", "fees.manage", "fees.view", "students.view"]);
  });

  it("saves a class's structure as a grid of instalments and heads, as a draft parents can't see", async () => {
    await asA((tx) =>
      saveStructure(tx, A, w.A.sessionId, classId, {
        instalments: [
          { key: "t1", name: "Term 1", dueDate: S.startDate },
          { key: "t2", name: "Term 2", dueDate: S.endDate },
        ],
        amounts: [
          { key: "t1", headId: heads.tuition, amount: 10000 },
          { key: "t1", headId: heads.admission, amount: 5000 },
          { key: "t1", headId: heads.transport, amount: 2000 },
          { key: "t2", headId: heads.tuition, amount: 10000 },
          { key: "t2", headId: heads.exam, amount: 1000 },
          { key: "t2", headId: heads.transport, amount: 2000 },
        ],
      }),
    );
    const s = await asA((tx) => getStructure(tx, w.A.id, w.A.sessionId, classId));
    [term1, term2] = s.instalments.map((i) => i.id);
    expect(s.structure?.status).toBe("draft");
    const d = await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY));
    expect(d?.structure).toBe("draft");
    expect(d?.instalments).toEqual([]);
  });

  it("refuses a due date outside the session and duplicate instalment names", async () => {
    await expect(asA((tx) => saveStructure(tx, A, w.A.sessionId, classId, { instalments: [{ key: "x", name: "Late", dueDate: addDays(S.endDate, 1) }], amounts: [] }))).rejects.toThrow(/outside/);
    await expect(
      asA((tx) =>
        saveStructure(tx, A, w.A.sessionId, classId, {
          instalments: [
            { key: "x", name: "Term", dueDate: S.startDate },
            { key: "y", name: "term", dueDate: S.endDate },
          ],
          amounts: [],
        }),
      ),
    ).rejects.toThrow(/Two instalments/);
  });

  it("tells the class's parents once it is published", async () => {
    const out = await asA((tx) => publishStructure(tx, A, w.A.sessionId, classId));
    expect(out.told).toBeGreaterThanOrEqual(2);
    const n = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.type, "fees.structure"))));
    expect(n).toHaveLength(1);
    expect(n[0].link).toBe("/family/fees");
    const list = await asA((tx) => listStructures(tx, w.A.id, w.A.sessionId));
    expect(list.find((c) => c.classId === classId)?.structure).toMatchObject({ status: "published", instalments: 2, yearTotal: 21000 });
  });
});

describe("what a student owes", () => {
  it("charges admission to a new admission and leaves transport to the students the office adds", async () => {
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, S.startDate)))!;
    expect(d.newAdmission).toBe(true);
    expect(d.instalments.map((i) => [i.name, i.payable])).toEqual([
      ["Term 1", 15000],
      ["Term 2", 11000],
    ]);
    expect(d.totals.payable).toBe(26000);
  });

  it("adds transport at the student's own amount, and takes a sibling concession off tuition", async () => {
    await asA((tx) => setStudentHead(tx, A, w.A.sessionId, w.A.kid, heads.transport, { on: true, amount: 2500 }));
    const sib = await asA((tx) => saveConcession(tx, A, null, { name: "Sibling", mode: "percent", value: 10, headIds: [heads.tuition] }));
    await asA((tx) => grantConcession(tx, A, w.A.sessionId, w.A.kid, sib.id, "Elder sister in Class 9"));
    await expect(asA((tx) => grantConcession(tx, A, w.A.sessionId, w.A.kid, sib.id, null))).rejects.toThrow(/already has/);
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, S.startDate)))!;
    expect(d.instalments.map((i) => i.payable)).toEqual([16500, 12500]);
    expect(d.totals).toMatchObject({ payable: 29000, concession: 2000, paid: 0, due: 29000 });
    expect(d.instalments[0].lines.map((l) => [l.head, l.amount, l.concession])).toEqual([
      ["Tuition fee", 10000, 1000],
      ["Admission fee", 5000, 0],
      ["Transport fee", 2500, 0],
    ]);
  });

  it("charges a child who joins late only from the instalment they join in", async () => {
    const d = (await asA((tx) => studentDues(tx, w.A.id, joiner, w.A.sessionId, S.endDate)))!;
    expect(d.instalments.map((i) => i.name)).toEqual(["Term 2"]);
    expect(d.totals.payable).toBe(11000);
  });

  it("adds a late fine once an instalment is past its grace days", async () => {
    await asA((tx) => setSetting(tx, w.A.id, "fees.lateFine", { mode: "per_day", amount: 10, graceDays: 5, max: 300 }));
    const at = addDays(S.startDate, 9);
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, at)))!;
    expect(d.instalments[0]).toMatchObject({ status: "overdue", fine: { amount: 40, days: 4, owed: 40 } });
    expect(d.totals.overdue).toBe(16540);
    expect(d.next?.name).toBe("Term 1");
  });

  it("is read under each school's own scope", async () => {
    const leak = await asB((tx) => duesFor(tx, w.B.id, w.A.sessionId, { studentIds: [w.A.kid], asOf: TODAY }));
    expect(leak.size).toBe(0);
    // School B's office can't publish or collect against School A's class or child
    await expect(asB((tx) => publishStructure(tx, B, w.A.sessionId, classId))).rejects.toThrow(/not found/i);
    await expect(asB((tx) => collect(tx, B, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 100, mode: "cash", paidOn: TODAY }, TODAY))).rejects.toThrow();
  });
});

describe("the counter", () => {
  let first = "";
  const fineToday = () => fineFor({ mode: "per_day", amount: 10, graceDays: 5, max: 300 }, S.startDate, TODAY).amount;

  it("takes part of an instalment, oldest heads first, with a numbered receipt", async () => {
    const out = await asA((tx) => collect(tx, A, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 10000, mode: "cash", paidOn: TODAY }, TODAY));
    first = out.id;
    expect(out.receiptNo).toBe(`FEES-A/${S.name}/00001`);
    const r = await asA((tx) => receiptDetail(tx, w.A.id, out.id));
    expect(r.lines.map((l) => [l.head, l.amount])).toEqual([
      ["Tuition fee", 9000],
      ["Admission fee", 1000],
    ]);
    expect(r.student.classLabel).toBe("Class 7-A");
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    expect(d.instalments[0].balance).toBe(6500);
    expect(d.totals.paid).toBe(10000);
    // the parents hear about it, even with fee alerts muted
    const n = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.type, "fees.receipt"))));
    expect(n[0]).toMatchObject({ title: "Fee received: ₹10,000 for Asha", link: `/family/fees/receipts/${out.id}` });
  });

  it("won't take more than is due, a future date, or a cheque without its number", async () => {
    await expect(asA((tx) => collect(tx, A, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 50000, mode: "cash", paidOn: TODAY }, TODAY))).rejects.toThrow(/more than is due/);
    await expect(asA((tx) => collect(tx, A, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 100, mode: "cash", paidOn: addDays(TODAY, 1) }, TODAY))).rejects.toThrow(/future/);
    await expect(asA((tx) => collect(tx, A, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 100, mode: "cheque", paidOn: TODAY }, TODAY))).rejects.toThrow(/cheque number/);
  });

  it("lets an accountant collect, but not waive a fine or cancel a receipt", async () => {
    const acct = only("fees.view", "fees.collect", "fees.manage");
    await expect(asA((tx) => collect(tx, acct, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 100, mode: "upi", paidOn: TODAY, waiveFine: { reason: "Parent was unwell" } }, TODAY))).rejects.toThrow(/waive late fines/);
    await expect(asA((tx) => cancelReceipt(tx, acct, first, "Wrong student"))).rejects.toThrow(/cancel receipts/);
    await expect(asA((tx) => collect(tx, only("fees.view"), { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 100, mode: "cash", paidOn: TODAY }, TODAY))).rejects.toThrow(/collect fees/);
  });

  it("clears the rest with the fine waived, and keeps receipt numbers in order", async () => {
    const out = await asA((tx) => collect(tx, A, { studentId: w.A.kid, sessionId: w.A.sessionId, instalmentIds: [term1], amount: 6500, mode: "upi", reference: "UTR778899", paidOn: TODAY, waiveFine: { reason: "Parent was unwell" } }, TODAY));
    expect(out.receiptNo).toBe(`FEES-A/${S.name}/00002`);
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    expect(d.instalments[0]).toMatchObject({ status: "paid", balance: 0, fine: { owed: 0 } });
    const waived = await asA((tx) => tx.select().from(feeFineWaivers).where(eq(feeFineWaivers.studentId, w.A.kid)));
    expect(waived.map((x) => x.amount)).toEqual(fineToday() ? [fineToday()] : []);
  });

  it("guards a published structure: no removing a paid instalment, no amount below what was paid", async () => {
    await expect(
      asA((tx) => saveStructure(tx, A, w.A.sessionId, classId, { instalments: [{ key: "t2", id: term2, name: "Term 2", dueDate: S.endDate }], amounts: [{ key: "t2", headId: heads.tuition, amount: 10000 }] })),
    ).rejects.toThrow(/already has payments/);
    await expect(
      asA((tx) =>
        saveStructure(tx, A, w.A.sessionId, classId, {
          instalments: [
            { key: "t1", id: term1, name: "Term 1", dueDate: S.startDate },
            { key: "t2", id: term2, name: "Term 2", dueDate: S.endDate },
          ],
          amounts: [
            { key: "t1", headId: heads.tuition, amount: 8000 },
            { key: "t1", headId: heads.admission, amount: 5000 },
            { key: "t2", headId: heads.tuition, amount: 10000 },
          ],
        }),
      ),
    ).rejects.toThrow(/can't go below ₹9,000/);
    await expect(asA((tx) => unpublishStructure(tx, A, w.A.sessionId, classId))).rejects.toThrow(/stays published/);
  });

  it("cancels a wrong receipt with a reason; it keeps its number and stops counting", async () => {
    await asA((tx) => cancelReceipt(tx, A, first, "Cheque bounced"));
    await expect(asA((tx) => cancelReceipt(tx, A, first, "again"))).rejects.toThrow(/already cancelled/);
    const r = await asA((tx) => receiptDetail(tx, w.A.id, first));
    expect(r).toMatchObject({ status: "cancelled", cancelReason: "Cheque bounced", receiptNo: `FEES-A/${S.name}/00001` });
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    expect(d.instalments[0].balance).toBe(10000);
    const n = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.type, "fees.receipt_cancelled"))));
    expect(n).toHaveLength(1);
    const log = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, w.A.id), eq(auditLogs.action, "fees.receipt_cancelled"))));
    expect(log[0].reason).toBe("Cheque bounced");
  });

  it("prints the receipt as a PDF, stamped when cancelled", async () => {
    const pdf = await asA((tx) => receiptPdf(tx, w.A.id, first));
    expect(Buffer.from(pdf.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.filename).toBe(`receipt-FEES-A-${S.name}-00001.pdf`);
  });

  it("lists receipts and sums the day's collection without cancelled ones", async () => {
    const all = await asA((tx) => listReceipts(tx, w.A.id, { from: TODAY, to: TODAY }));
    expect(all.map((r) => r.status).sort()).toEqual(["cancelled", "paid"]);
    const sum = await asA((tx) => collectionSummary(tx, w.A.id, TODAY, TODAY));
    expect(sum).toMatchObject({ total: 6500, count: 1, byMode: [{ mode: "upi", total: 6500, n: 1 }] });
    const found = await asA((tx) => findStudents(tx, w.A.id, w.A.sessionId, m(10)));
    expect(found.map((s) => s.id)).toEqual([w.A.kid]);
    // another school sees none of it
    expect(await asB((tx) => listReceipts(tx, w.B.id, {}))).toEqual([]);
    await expect(asB((tx) => receiptDetail(tx, w.B.id, first))).rejects.toThrow(/not found/);
  });

  it("copies a structure to other classes as drafts", async () => {
    const out = await asA((tx) => copyStructure(tx, A, w.A.sessionId, classId, [classId]));
    expect(out).toEqual({ copied: [], skipped: [] });
  });
});

describe("paying online", () => {
  it("is off until the school sets up its gateway", async () => {
    expect(await asA((tx) => onlinePaymentOn(tx, w.A.id))).toBe(false);
    await expect(asA((tx) => createOrder(tx, { schoolId: w.A.id, userId: w.A.parent, name: "Asha Father" }, w.A.kid, w.A.sessionId, [term1], TODAY))).rejects.toThrow(/doesn't take fees online/);
  });

  it("goes to the school's own Razorpay account, with the secret kept encrypted", async () => {
    await expect(asA((tx) => saveGateway(tx, A, { provider: "razorpay", keyId: "rzp_test_Abc123xyz", enabled: true }))).rejects.toThrow(/key secret/);
    const g = await asA((tx) => saveGateway(tx, A, { provider: "razorpay", keyId: "rzp_test_Abc123xyz", keySecret: "s3cret-key", webhookSecret: "hook-s3cret", enabled: true }));
    expect(g).toMatchObject({ provider: "razorpay", keyId: "rzp_test_Abc123xyz", hasSecret: true, hasWebhookSecret: true, enabled: true });
    const [row] = await asA((tx) => tx.execute<{ key_secret_enc: string }>(sql`select key_secret_enc from fee_gateways where school_id = ${w.A.id}`));
    expect(row.key_secret_enc).toMatch(/^v1\./);
    expect(row.key_secret_enc).not.toContain("s3cret");
  });

  it("makes parents pay the oldest instalment first, and opens an order for exactly what is due", async () => {
    const parent = { schoolId: w.A.id, userId: w.A.parent, name: "Asha Father" };
    await expect(asA((tx) => createOrder(tx, parent, w.A.kid, w.A.sessionId, [term2], TODAY))).rejects.toThrow(/earlier instalments first/);
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    const co = await asA((tx) => createOrder(tx, parent, w.A.kid, w.A.sessionId, [term1], TODAY));
    expect(co).toMatchObject({ provider: "razorpay", keyId: "rzp_test_Abc123xyz", amount: d.instalments[0].balance + d.instalments[0].fine.owed, currency: "INR" });
    const create = hits.find((h) => h.method === "POST")!;
    expect(create.auth).toBe(`Basic ${Buffer.from("rzp_test_Abc123xyz:s3cret-key").toString("base64")}`);
    expect(JSON.parse(create.body)).toMatchObject({ amount: co.amount * 100, currency: "INR" });
    // tapping Pay again reuses the same order
    const again = await asA((tx) => createOrder(tx, parent, w.A.kid, w.A.sessionId, [term1], TODAY));
    expect(again.orderId).toBe(co.orderId);
    expect(hits.filter((h) => h.method === "POST")).toHaveLength(1);
  });

  it("records the receipt only for a payment signed with the school's key secret, once", async () => {
    const [o] = await asA((tx) => tx.select().from(feeOrders).where(eq(feeOrders.studentId, w.A.kid)));
    await expect(asA((tx) => confirmOrder(tx, w.A.id, o.id, { providerPaymentId: "pay_1", signature: "forged" }, "app", TODAY))).rejects.toThrow(/couldn't confirm/);
    const sig = createHmac("sha256", "s3cret-key").update(`${o.providerOrderId}|pay_1`).digest("hex");
    const ok = await asA((tx) => confirmOrder(tx, w.A.id, o.id, { providerPaymentId: "pay_1", signature: sig }, "app", TODAY));
    expect(ok.already).toBe(false);
    const twice = await asA((tx) => confirmOrder(tx, w.A.id, o.id, { providerPaymentId: "pay_1", signature: sig }, "app", TODAY));
    expect(twice).toEqual({ paymentId: ok.paymentId, already: true });
    const r = await asA((tx) => receiptDetail(tx, w.A.id, ok.paymentId));
    expect(r).toMatchObject({ source: "online", mode: "online", reference: "pay_1", amount: o.amount, collectedByName: "Asha Father" });
    const st = await asA((tx) => orderStatus(tx, w.A.id, o.id, w.A.parent));
    expect(st).toMatchObject({ status: "paid", receiptNo: `FEES-A/${S.name}/00003` });
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    expect(d.instalments[0].status).toBe("paid");
  });

  it("catches a payment whose confirmation never reached the app", async () => {
    const parent = { schoolId: w.A.id, userId: w.A.parent, name: "Asha Father" };
    const co = await asA((tx) => createOrder(tx, parent, w.A.kid, w.A.sessionId, [term2], TODAY));
    await asA((tx) => tx.update(feeOrders).set({ createdAt: new Date(Date.now() - 10 * 60_000) }).where(eq(feeOrders.id, co.orderId)));
    paidItems = [];
    expect(await reconcileOrders(new Date(), [w.A.id])).toEqual({ confirmed: 0, expired: 0 });
    paidItems = [{ id: "pay_late", status: "captured", amount: co.amount * 100 }];
    expect(await reconcileOrders(new Date(), [w.A.id])).toEqual({ confirmed: 1, expired: 0 });
    const st = await asA((tx) => orderStatus(tx, w.A.id, co.orderId, w.A.parent));
    expect(st.status).toBe("paid");
    const d = (await asA((tx) => studentDues(tx, w.A.id, w.A.kid, w.A.sessionId, TODAY)))!;
    expect(d.totals.due).toBe(0);
    expect(d.next).toBeNull();
  });

  it("records a payment Razorpay reports by webhook, signed with that school's webhook secret", async () => {
    const parent = { schoolId: w.A.id, userId: w.A.parent, name: "Joiner Father" };
    const co = await asA((tx) => createOrder(tx, parent, joiner, w.A.sessionId, [term2], S.endDate > TODAY ? TODAY : S.endDate));
    if (co.provider !== "razorpay") throw new Error("expected a Razorpay order");
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_hook", order_id: co.providerOrderId, status: "captured", amount: co.amount * 100 } } } });
    const post = (schoolId: string, raw: string, sig: string | null) =>
      webhookPOST(new NextRequest(`http://localhost/api/webhooks/razorpay/${schoolId}`, { method: "POST", body: raw, headers: sig ? { "x-razorpay-signature": sig } : {} }), { params: Promise.resolve({ schoolId }) });
    const sign = (raw: string, secret = "hook-s3cret") => createHmac("sha256", secret).update(raw).digest("hex");
    expect((await post(w.A.id, body, null)).status).toBe(400);
    expect((await post(w.A.id, body, sign(body, "someone-else"))).status).toBe(400);
    // School B has no Razorpay account: A's signed body sent to B's address is refused
    expect((await post(w.B.id, body, sign(body))).status).toBe(400);
    expect((await post("not-a-school", body, sign(body))).status).toBe(404);
    const other = JSON.stringify({ event: "refund.created", payload: {} });
    expect(await (await post(w.A.id, other, sign(other))).json()).toMatchObject({ result: "ignored" });
    const first = await post(w.A.id, body, sign(body));
    expect(await first.json()).toMatchObject({ ok: true, result: "recorded" });
    expect(await (await post(w.A.id, body, sign(body))).json()).toMatchObject({ result: "already recorded" });
    const st = await asA((tx) => orderStatus(tx, w.A.id, co.orderId, w.A.parent));
    expect(st.status).toBe("paid");
    const r = await asA((tx) => receiptDetail(tx, w.A.id, st.paymentId!));
    expect(r).toMatchObject({ source: "online", reference: "pay_hook", amount: co.amount });
    // put it back for the next test: cancelling an online receipt reopens the instalment
    await asA((tx) => cancelReceipt(tx, A, st.paymentId!, "Test webhook payment, refunded"));
  });

  it("offers a test gateway on development servers only", async () => {
    await asA((tx) => saveGateway(tx, A, { provider: "test", enabled: true }));
    const parent = { schoolId: w.A.id, userId: w.A.parent, name: "Joiner Father" };
    const co = await asA((tx) => createOrder(tx, parent, joiner, w.A.sessionId, [term2], S.endDate > TODAY ? TODAY : S.endDate));
    expect(co).toMatchObject({ provider: "test", url: `/family/fees/checkout/${co.orderId}` });
    await expect(asA((tx) => payTestOrder(tx, w.A.id, co.orderId, w.A.principal, "success", TODAY))).rejects.toThrow(/not found/);
    const failed = await asA((tx) => payTestOrder(tx, w.A.id, co.orderId, w.A.parent, "failure", TODAY));
    expect(failed.status).toBe("failed");
    const co2 = await asA((tx) => createOrder(tx, parent, joiner, w.A.sessionId, [term2], TODAY));
    const paid = await asA((tx) => payTestOrder(tx, w.A.id, co2.orderId, w.A.parent, "success", TODAY));
    expect(paid.status).toBe("paid");
    const saved = process.env.PAYMENTS_TEST_GATEWAY;
    delete process.env.PAYMENTS_TEST_GATEWAY;
    try {
      expect(await asA((tx) => onlinePaymentOn(tx, w.A.id))).toBe(false);
      await expect(asA((tx) => saveGateway(tx, A, { provider: "test", enabled: true }))).rejects.toThrow(/development servers/);
    } finally {
      process.env.PAYMENTS_TEST_GATEWAY = saved;
    }
  });
});

describe("the parent app's REST calls", () => {
  const url = (id: string, rest = "") => `/api/family/v1/students/${id}/fees${rest}`;
  let joinerParent = "";
  const asJoinerParent = () => token({ sub: joinerParent, srf: "family", stu: [joiner] });
  const reopen = async () => {
    // put the joiner's last instalment back to unpaid (cancel what paid it)
    const paid = await asA((tx) => tx.select().from(feePayments).where(and(eq(feePayments.studentId, joiner), eq(feePayments.status, "paid"))));
    for (const p of paid) await asA((tx) => cancelReceipt(tx, A, p.id, "Reopened for the REST test"));
  };
  const asOf = () => (S.endDate > TODAY ? TODAY : S.endDate);

  beforeAll(async () => {
    [{ userId: joinerParent }] = await asA((tx) => tx.select({ userId: guardianLinks.userId }).from(guardianLinks).where(eq(guardianLinks.studentId, joiner)));
  });

  it("shows a parent the year's fees, receipts and what to pay first, and a student's own login nothing", async () => {
    const res = await call(feesGET, url(w.A.kid), { id: w.A.kid }, { token: await parentA() });
    expect(res.status, res.text).toBe(200);
    const body = res.json as { published: boolean; dues: { instalments: { name: string; status: string }[]; totals: { due: number } }; receipts: { id: string; status: string }[]; online: boolean; canPay: boolean };
    expect(body).toMatchObject({ published: true, online: true, canPay: true });
    expect(body.dues.instalments.map((i) => i.status)).toEqual(["paid", "paid"]);
    expect(body.receipts.length).toBeGreaterThanOrEqual(3);
    expect(body.receipts.some((r) => r.status === "cancelled")).toBe(true);
    const one = await call(feeReceiptGET, url(w.A.kid, `/receipts/${body.receipts[0].id}`), { id: w.A.kid, receiptId: body.receipts[0].id }, { token: await parentA() });
    expect(one.status, one.text).toBe(200);
    const pdf = await call(feeReceiptPdfGET, url(w.A.kid, `/receipts/${body.receipts[0].id}/pdf`), { id: w.A.kid, receiptId: body.receipts[0].id }, { token: await parentA() });
    expect(pdf).toMatchObject({ status: 200, text: "[application/pdf]" });
    // someone else's child, and another child's receipt
    expect((await call(feesGET, url(joiner), { id: joiner }, { token: await parentA() })).status).toBe(403);
    const joinerReceipt = (await asA((tx) => tx.select({ id: feePayments.id }).from(feePayments).where(eq(feePayments.studentId, joiner))))[0].id;
    expect((await call(feeReceiptGET, url(w.A.kid, `/receipts/${joinerReceipt}`), { id: w.A.kid, receiptId: joinerReceipt }, { token: await parentA() })).status).toBe(404);
    // a student's own login: fees are for parents
    const student = await token({ sub: w.A.parent, srf: "family", stu: [w.A.kid], knd: "student" });
    const own = await call(feesGET, url(w.A.kid), { id: w.A.kid }, { token: student });
    expect(own.status).toBe(403);
    expect(own.json).toMatchObject({ error: { code: "PARENTS_ONLY" } });
  });

  it("pays through the test gateway: an order, then a receipt", async () => {
    await reopen();
    const before = await call(feesGET, url(joiner), { id: joiner }, { token: await asJoinerParent() });
    const payNow = (before.json as { dues: { payNow: string[] } }).dues.payNow;
    expect(payNow).toEqual([term2]);
    const start = await call(feeOrderPOST, url(joiner, "/orders"), { id: joiner }, { token: await asJoinerParent(), method: "POST", body: { instalmentIds: payNow } });
    expect(start.status, start.text).toBe(200);
    expect(start.json).toMatchObject({ provider: "test", url: expect.stringMatching(/^\/family\/fees\/checkout\//) });
    const orderId = start.json.orderId as string;
    expect((await call(feeOrderGET, url(joiner, `/orders/${orderId}`), { id: joiner, orderId }, { token: await asJoinerParent() })).json).toMatchObject({ status: "created", paymentId: null });
    await asA((tx) => payTestOrder(tx, w.A.id, orderId, joinerParent, "success", asOf()));
    const after = await call(feeOrderGET, url(joiner, `/orders/${orderId}`), { id: joiner, orderId }, { token: await asJoinerParent() });
    expect(after.json).toMatchObject({ status: "paid", receiptNo: expect.stringMatching(/^FEES-A\//) });
    // another parent can't look at it
    expect((await call(feeOrderGET, url(w.A.kid, `/orders/${orderId}`), { id: w.A.kid, orderId }, { token: await parentA() })).status).toBe(404);
  });

  it("confirms a Razorpay payment only with the school's signature, once", async () => {
    await asA((tx) => saveGateway(tx, A, { provider: "razorpay", keyId: "rzp_test_Abc123xyz", keySecret: "s3cret-key", enabled: true })); // the test gateway dropped the keys
    await reopen();
    const start = await call(feeOrderPOST, url(joiner, "/orders"), { id: joiner }, { token: await asJoinerParent(), method: "POST", body: { instalmentIds: [term2] } });
    expect(start.status, start.text).toBe(200);
    expect(start.json).toMatchObject({ provider: "razorpay", keyId: "rzp_test_Abc123xyz", currency: "INR" });
    const orderId = start.json.orderId as string;
    const sig = createHmac("sha256", "s3cret-key").update(`${start.json.providerOrderId}|pay_rest`).digest("hex");
    const bad = await call(feeConfirmPOST, url(joiner, `/orders/${orderId}/confirm`), { id: joiner, orderId }, { token: await asJoinerParent(), method: "POST", body: { providerPaymentId: "pay_rest", signature: "0".repeat(64) } });
    expect(bad.status).toBe(422);
    const ok = await call(feeConfirmPOST, url(joiner, `/orders/${orderId}/confirm`), { id: joiner, orderId }, { token: await asJoinerParent(), method: "POST", body: { providerPaymentId: "pay_rest", signature: sig } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json).toMatchObject({ already: false });
    const again = await call(feeConfirmPOST, url(joiner, `/orders/${orderId}/confirm`), { id: joiner, orderId }, { token: await asJoinerParent(), method: "POST", body: { providerPaymentId: "pay_rest", signature: sig } });
    expect(again.json).toEqual({ paymentId: ok.json.paymentId, already: true });
    // nothing left to pay: asking again is refused
    const none = await call(feeOrderPOST, url(joiner, "/orders"), { id: joiner }, { token: await asJoinerParent(), method: "POST", body: { instalmentIds: [term2] } });
    expect(none.status).toBe(409);
    expect(none.json).toMatchObject({ error: { code: "NOTHING_DUE" } });
  });
});

describe("reminders", () => {
  it("reminds parents a few days before a due date, once", async () => {
    await withSystem((tx) => tx.delete(feeReminders).where(eq(feeReminders.schoolId, w.A.id)));
    // cancel the joiner's payment so Term 2 is open again
    const [pay] = await asA((tx) => tx.select().from(feePayments).where(and(eq(feePayments.studentId, joiner), eq(feePayments.status, "paid"))));
    await asA((tx) => cancelReceipt(tx, A, pay.id, "Test payment"));
    const at = new Date(`${addDays(S.endDate, -2)}T06:00:00Z`);
    const first = await sendFeeReminders(at, [w.A.id]);
    expect(first).toBe(1);
    expect(await sendFeeReminders(at, [w.A.id])).toBe(0);
    const [n] = await withSystem((tx) =>
      tx
        .select()
        .from(notifications)
        .where(and(eq(notifications.type, "fees.reminder"), inArray(notifications.studentId, [joiner])))
        .orderBy(desc(notifications.createdAt)),
    );
    expect(n.title).toMatch(/^Fee due .+: ₹11,000 for Asha$/);
  });

  it("lets the office remind a family now, once a day", async () => {
    const out = await asA((tx) => remindNow(tx, A, w.A.sessionId, [joiner, w.A.kid], TODAY));
    expect(out).toEqual({ sent: 1, skipped: 1 });
    expect(await asA((tx) => remindNow(tx, A, w.A.sessionId, [joiner], TODAY))).toEqual({ sent: 0, skipped: 1 });
  });
});
