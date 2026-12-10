import { and, desc, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { arrears, studentDues, type DueInstalment, type StudentDues } from "./dues";
import { onlinePaymentOn } from "./gateway";
import { receiptDetail } from "./collect";
import { feeOrders, feePayments } from "./schema";

/** One instalment as parents see it (the office's internals left out). */
function instalmentView(i: DueInstalment, asOf: string) {
  return {
    id: i.id,
    name: i.name,
    dueDate: i.dueDate,
    status: i.status === "paid" ? ("paid" as const) : i.status === "overdue" ? ("overdue" as const) : i.dueDate <= asOf ? ("due" as const) : ("upcoming" as const),
    payable: i.payable,
    paid: i.paid,
    balance: i.balance,
    fine: { owed: i.fine.owed, paid: i.fine.paid, waived: i.fine.waived, days: i.fine.days },
    toPay: i.balance + i.fine.owed,
    clearedOn: i.clearedOn,
    lines: i.lines.filter((l) => l.payable > 0 || l.paid > 0 || l.concession > 0).map((l) => ({ head: l.head, amount: l.amount, concession: l.concession, payable: l.payable, paid: l.paid })),
  };
}
export type FamilyInstalment = ReturnType<typeof instalmentView>;

function duesView(d: StudentDues, asOf: string) {
  const insts = d.instalments.map((i) => instalmentView(i, asOf));
  const open = insts.filter((i) => i.status !== "paid" && i.toPay > 0);
  // "pay now": everything already due, or else the next instalment
  const now = open.filter((i) => i.dueDate <= asOf);
  return {
    sessionId: d.sessionId,
    classLabel: d.sectionLabel,
    instalments: insts,
    totals: { payable: d.totals.payable, paid: d.totals.paid, due: d.totals.due, overdue: d.totals.overdue, fine: d.totals.fineOwed, concession: d.totals.concession },
    payNow: (now.length ? now : open.slice(0, 1)).map((i) => i.id),
  };
}

/**
 * A child's fees for the year on screen: what is due (only once the school has published
 * the class's fees), earlier years still owing, the receipts, and whether this login can pay.
 */
export async function familyFees(tx: Tx, schoolId: string, studentId: string, sessionId: string, asOf: string, who: { canPay: boolean; current: boolean }) {
  const [d, earlier, receipts, online, pending] = await Promise.all([
    studentDues(tx, schoolId, studentId, sessionId, asOf),
    who.current ? arrears(tx, schoolId, studentId, sessionId, asOf) : [],
    tx
      .select({ id: feePayments.id, receiptNo: feePayments.receiptNo, paidOn: feePayments.paidOn, amount: feePayments.amount, mode: feePayments.mode, source: feePayments.source, status: feePayments.status })
      .from(feePayments)
      .where(and(eq(feePayments.schoolId, schoolId), eq(feePayments.studentId, studentId), eq(feePayments.sessionId, sessionId)))
      .orderBy(desc(feePayments.paidOn), desc(feePayments.createdAt))
      .limit(100),
    onlinePaymentOn(tx, schoolId),
    tx
      .select({ id: feeOrders.id, amount: feeOrders.amount, createdAt: feeOrders.createdAt })
      .from(feeOrders)
      .where(and(eq(feeOrders.schoolId, schoolId), eq(feeOrders.studentId, studentId), eq(feeOrders.status, "created")))
      .orderBy(desc(feeOrders.createdAt))
      .limit(1),
  ]);
  const published = d && d.structure === "published" && d.instalments.length > 0;
  return {
    published: !!published,
    dues: published ? duesView(d!, asOf) : null,
    arrears: earlier.map((a) => ({ sessionId: a.sessionId, name: a.name, due: a.dues.totals.due, instalmentIds: a.dues.instalments.filter((i) => i.status !== "paid" && i.balance + i.fine.owed > 0).map((i) => i.id) })),
    receipts,
    online,
    canPay: online && who.canPay,
    /** a payment started in the last 30 minutes that hasn't come back yet */
    pending: pending[0] && pending[0].createdAt.getTime() > Date.now() - 30 * 60_000 ? { id: pending[0].id, amount: pending[0].amount } : null,
  };
}
export type FamilyFees = Awaited<ReturnType<typeof familyFees>>;

/** One receipt of the child's, as the parent sees it. */
export async function familyReceipt(tx: Tx, schoolId: string, studentId: string, paymentId: string) {
  const r = await receiptDetail(tx, schoolId, paymentId);
  if (r.studentId !== studentId) throw Errors.notFound("Receipt");
  return {
    id: r.id,
    receiptNo: r.receiptNo,
    paidOn: r.paidOn,
    amount: r.amount,
    mode: r.mode,
    source: r.source,
    reference: r.reference,
    status: r.status,
    cancelledReason: r.status === "cancelled" ? r.cancelReason : null,
    session: r.session,
    // "7-B", like the rest of the app (the printed receipt says "Class 7-B")
    student: { name: r.student.name, admissionNo: r.student.admissionNo, classLabel: r.student.shortLabel },
    lines: r.lines.map((l) => ({ instalment: l.instalment, head: l.head, amount: l.amount })),
    school: { name: r.school.name },
  };
}
export type FamilyReceipt = Awaited<ReturnType<typeof familyReceipt>>;

/** For the home screen: what is overdue, or the next instalment if it falls due within `days`. */
export async function feesGlance(tx: Tx, schoolId: string, studentId: string, sessionId: string, asOf: string, days = 15) {
  const d = await studentDues(tx, schoolId, studentId, sessionId, asOf);
  if (!d || d.structure !== "published" || d.totals.due <= 0) return null;
  const v = duesView(d, asOf);
  const now = v.instalments.filter((i) => v.payNow.includes(i.id));
  const first = now[0];
  if (!first) return null;
  const soon = new Date(`${asOf}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + days);
  if (first.dueDate > soon.toISOString().slice(0, 10)) return null;
  return { overdue: now.some((i) => i.status === "overdue"), amount: now.reduce((s, i) => s + i.toPay, 0), names: now.map((i) => i.name), dueDate: first.dueDate };
}
