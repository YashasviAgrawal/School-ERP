import type { CreditYear, FeeCreditRow, PaymentMode, StudentDues, StudentFees } from "@erp/contracts";
import { isoDay } from "../common/school-ctx";
import type { Tx } from "../db/db.module";
import { type SessionRow, studentDues } from "./dues";

/*
 * Money paid beyond a year's fees, as a student's fee page shows it: the
 * years with some paid ahead, and every refund and carry-over.
 */

export const creditSelect = {
  id: true,
  kind: true,
  amount: true,
  mode: true,
  reference: true,
  on: true,
  reason: true,
  byName: true,
  createdAt: true,
  cancelledAt: true,
  cancelledByName: true,
  cancelReason: true,
  session: { select: { name: true } },
  toSession: { select: { name: true } },
  student: { select: { id: true, name: true, admissionNo: true } },
} as const;

type CreditRecord = {
  id: string;
  kind: "refund" | "carry";
  amount: number;
  mode: PaymentMode | null;
  reference: string | null;
  on: Date;
  reason: string | null;
  byName: string;
  createdAt: Date;
  cancelledAt: Date | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  session: { name: string };
  toSession: { name: string } | null;
  student: { id: string; name: string; admissionNo: string };
};

export function creditRow(r: CreditRecord): FeeCreditRow {
  return {
    id: r.id,
    kind: r.kind,
    amount: r.amount,
    session: r.session.name,
    toSession: r.toSession?.name ?? null,
    mode: r.mode,
    reference: r.reference,
    on: isoDay(r.on)!,
    reason: r.reason,
    byName: r.byName,
    createdAt: r.createdAt.toISOString(),
    cancelled: r.cancelledAt ? { at: r.cancelledAt.toISOString(), byName: r.cancelledByName ?? "", reason: r.cancelReason ?? "" } : null,
    student: r.student,
  };
}

type YearRow = SessionRow & { status: string };

/** The year after this one, where money left can be carried. */
function yearAfter(years: YearRow[], s: SessionRow) {
  return years.find((y) => y.startsOn > s.startsOn) ?? null;
}

const hasCredit = (d: StudentDues) =>
  d.credit.paidAhead > 0 || d.credit.left > 0 || d.credit.overdrawn > 0 || d.credit.broughtForward > 0 || d.credit.refunded > 0 || d.credit.carriedForward > 0;

/**
 * A student's money paid ahead on their fee page: this year, the years before
 * it they were enrolled in, and the next year when money was carried into it.
 */
export async function studentCredit(
  tx: Tx,
  schoolId: string,
  studentId: string,
  current: SessionRow,
  currentDues: StudentDues | null,
  today: string,
): Promise<StudentFees["credit"]> {
  const [years, enrolled, history, carriedIn] = await Promise.all([
    tx.academicSession.findMany({
      where: { schoolId },
      orderBy: { startsOn: "asc" },
      select: { id: true, name: true, startsOn: true, endsOn: true, status: true },
    }),
    tx.enrolment.findMany({ where: { schoolId, studentId }, select: { sessionId: true } }),
    tx.feeCredit.findMany({ where: { schoolId, studentId }, orderBy: { createdAt: "desc" }, take: 50, select: creditSelect }),
    tx.feeCredit.findMany({ where: { schoolId, studentId, cancelledAt: null, kind: "carry" }, select: { toSessionId: true } }),
  ]);
  const mine = new Set(enrolled.map((e) => e.sessionId));
  const reached = new Set(carriedIn.map((c) => c.toSessionId));
  const pick = years
    .filter((y) => mine.has(y.id) && (y.startsOn <= current.startsOn || reached.has(y.id)))
    .sort((a, b) => b.startsOn.getTime() - a.startsOn.getTime())
    .slice(0, 5);
  const out: CreditYear[] = [];
  for (const y of pick) {
    const dues = y.id === current.id ? currentDues : ((await studentDues(tx, schoolId, y, studentId, today))?.dues ?? null);
    if (!dues || !hasCredit(dues)) continue;
    const next = yearAfter(years, y);
    out.push({
      session: { id: y.id, name: y.name },
      credit: dues.credit,
      carryTo: next ? { id: next.id, name: next.name } : null,
    });
  }
  return { years: out, history: history.map(creditRow) };
}
