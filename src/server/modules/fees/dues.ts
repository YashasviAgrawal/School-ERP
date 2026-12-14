import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";
import { getSetting } from "@/server/core/settings";
import { addDays } from "@/lib/dates";
import {
  feeAmounts,
  feeConcessions,
  feeFineWaivers,
  feeHeads,
  feeInstalments,
  feePaymentLines,
  feePayments,
  feeStructures,
  feeStudentConcessions,
  feeStudentHeads,
  type FeeHeadApplies,
  type FeeHeadKind,
} from "./schema";

/**
 * What a student owes for a session, worked out from the published structure of their
 * class, the heads the office added for them, their concessions, the late-fine rule and
 * every receipt that is not cancelled. Nothing is stored: change the structure or give a
 * concession and every screen shows the new figures at once.
 */

export type LateFineRule = { mode: "none" | "flat" | "per_day"; amount: number; graceDays: number; max: number };
export const NO_FINE: LateFineRule = { mode: "none", amount: 0, graceDays: 0, max: 0 };

export type DueLine = {
  headId: string;
  head: string;
  kind: FeeHeadKind;
  /** the structure's amount (or the student's own, for an added head) */
  amount: number;
  concession: number;
  payable: number;
  paid: number;
  balance: number;
};

export type InstalmentStatus = "paid" | "due" | "overdue";

export type DueInstalment = {
  id: string;
  name: string;
  dueDate: string;
  sortOrder: number;
  lines: DueLine[];
  payable: number;
  paid: number;
  /** still to pay, without the fine (never below 0) */
  balance: number;
  /** paid beyond what this instalment asks */
  advance: number;
  fine: { amount: number; paid: number; waived: number; owed: number; days: number };
  /** the day the instalment was paid off, if it has been */
  clearedOn: string | null;
  status: InstalmentStatus;
};

export type StudentDues = {
  studentId: string;
  sessionId: string;
  classId: string | null;
  className: string | null;
  sectionLabel: string | null;
  structureId: string | null;
  /** none: no structure for the class yet; draft: the school is still setting it */
  structure: "published" | "draft" | "none";
  newAdmission: boolean;
  instalments: DueInstalment[];
  totals: {
    payable: number;
    paid: number;
    balance: number;
    fineOwed: number;
    /** balance and fine of instalments past their due date */
    overdue: number;
    /** everything still to pay, fines included */
    due: number;
    advance: number;
    concession: number;
  };
  /** the first instalment not yet paid */
  next: DueInstalment | null;
};

type Inst = typeof feeInstalments.$inferSelect;

/** An instalment covers its due date's month up to the next instalment's (the first one from the session start). */
function periods(insts: Inst[], session: { startDate: string; endDate: string }) {
  const sorted = [...insts].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sortOrder - b.sortOrder);
  const starts = sorted.map((i, n) => (n === 0 ? (session.startDate < i.dueDate.slice(0, 8) + "01" ? session.startDate : i.dueDate.slice(0, 8) + "01") : i.dueDate.slice(0, 8) + "01"));
  return new Map(sorted.map((i, n) => [i.id, { start: starts[n], end: n + 1 < sorted.length ? starts[n + 1] : addDays(session.endDate, 1) }]));
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function fineFor(rule: LateFineRule, dueDate: string, until: string) {
  if (rule.mode === "none" || rule.amount <= 0) return { amount: 0, days: 0 };
  const days = daysBetween(addDays(dueDate, rule.graceDays), until);
  if (days <= 0) return { amount: 0, days: 0 };
  const raw = rule.mode === "flat" ? rule.amount : rule.amount * days;
  return { amount: rule.max > 0 ? Math.min(raw, rule.max) : raw, days };
}

export async function lateFineRule(tx: Tx, schoolId: string): Promise<LateFineRule> {
  const r = await getSetting(tx, schoolId, "fees.lateFine");
  return { ...NO_FINE, ...(r as Partial<LateFineRule>) };
}

export type DuesQuery = { studentIds?: string[]; classId?: string; sectionId?: string; asOf: string; includeDrafts?: boolean };

/** Dues for many students of one session at once (lists, reminders, reports). */
export async function duesFor(tx: Tx, schoolId: string, sessionId: string, q: DuesQuery): Promise<Map<string, StudentDues>> {
  const out = new Map<string, StudentDues>();
  if (q.studentIds && !q.studentIds.length) return out;
  const [session] = await tx.select().from(academicSessions).where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.id, sessionId)));
  if (!session) return out;

  // the class each student is in this session (their latest enrollment), and for how long
  const enr = await tx
    .select({
      studentId: enrollments.studentId,
      status: enrollments.status,
      fromDate: enrollments.fromDate,
      toDate: enrollments.toDate,
      sectionId: enrollments.sectionId,
      sectionName: sections.name,
      classId: sections.classId,
      className: classes.name,
    })
    .from(enrollments)
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        eq(enrollments.sessionId, sessionId),
        sql`${students.deletedAt} is null`,
        q.studentIds ? inArray(enrollments.studentId, q.studentIds) : undefined,
        q.classId ? eq(sections.classId, q.classId) : undefined,
        q.sectionId ? eq(enrollments.sectionId, q.sectionId) : undefined,
      ),
    )
    .orderBy(asc(enrollments.fromDate), asc(enrollments.createdAt));
  type Place = { classId: string; className: string; sectionLabel: string; fromDate: string; toDate: string | null };
  const place = new Map<string, Place>();
  for (const e of enr) {
    const was = place.get(e.studentId);
    place.set(e.studentId, {
      classId: e.classId,
      className: e.className,
      sectionLabel: `${e.className}-${e.sectionName}`,
      fromDate: was?.fromDate ?? e.fromDate,
      toDate: e.status === "active" ? null : e.toDate,
    });
  }
  const ids = [...place.keys()];
  if (!ids.length) return out;

  const [heads, structures, earlier, opted, conc, rule] = await Promise.all([
    tx.select().from(feeHeads).where(eq(feeHeads.schoolId, schoolId)),
    tx.select().from(feeStructures).where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.sessionId, sessionId))),
    // anyone enrolled in an earlier session is not a new admission
    tx
      .selectDistinct({ studentId: enrollments.studentId })
      .from(enrollments)
      .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
      .where(and(eq(enrollments.schoolId, schoolId), inArray(enrollments.studentId, ids), lt(academicSessions.startDate, session.startDate))),
    tx.select().from(feeStudentHeads).where(and(eq(feeStudentHeads.schoolId, schoolId), eq(feeStudentHeads.sessionId, sessionId), inArray(feeStudentHeads.studentId, ids))),
    tx
      .select({ studentId: feeStudentConcessions.studentId, mode: feeConcessions.mode, value: feeConcessions.value, headIds: feeConcessions.headIds })
      .from(feeStudentConcessions)
      .innerJoin(feeConcessions, eq(feeConcessions.id, feeStudentConcessions.concessionId))
      .where(and(eq(feeStudentConcessions.schoolId, schoolId), eq(feeStudentConcessions.sessionId, sessionId), inArray(feeStudentConcessions.studentId, ids))),
    lateFineRule(tx, schoolId),
  ]);
  const structureIds = structures.map((s) => s.id);
  const [insts, amounts, lines, waivers] = await Promise.all([
    structureIds.length ? tx.select().from(feeInstalments).where(inArray(feeInstalments.structureId, structureIds)) : [],
    structureIds.length ? tx.select().from(feeAmounts).where(inArray(feeAmounts.structureId, structureIds)) : [],
    tx
      .select({ studentId: feePayments.studentId, paidOn: feePayments.paidOn, instalmentId: feePaymentLines.instalmentId, headId: feePaymentLines.headId, amount: feePaymentLines.amount })
      .from(feePaymentLines)
      .innerJoin(feePayments, eq(feePayments.id, feePaymentLines.paymentId))
      .where(and(eq(feePayments.schoolId, schoolId), eq(feePayments.sessionId, sessionId), eq(feePayments.status, "paid"), inArray(feePayments.studentId, ids)))
      .orderBy(asc(feePayments.paidOn), asc(feePayments.createdAt)),
    tx.select().from(feeFineWaivers).where(and(eq(feeFineWaivers.schoolId, schoolId), inArray(feeFineWaivers.studentId, ids))),
  ]);

  const headById = new Map(heads.map((h) => [h.id, h]));
  const order = new Map(heads.map((h) => [h.id, h.sortOrder]));
  const fineHead = heads.find((h) => h.kind === "late_fine") ?? null;
  const structureByClass = new Map(structures.filter((s) => s.status === "published" || q.includeDrafts).map((s) => [s.classId, s]));
  const statusByClass = new Map(structures.map((s) => [s.classId, s.status]));
  const instById = new Map(insts.map((i) => [i.id, i]));
  const instByStructure = new Map<string, Inst[]>();
  for (const i of insts) instByStructure.set(i.structureId, [...(instByStructure.get(i.structureId) ?? []), i]);
  const periodByStructure = new Map(structures.map((s) => [s.id, periods(instByStructure.get(s.id) ?? [], session)]));
  const amountsByInst = new Map<string, { headId: string; amount: number }[]>();
  for (const a of amounts) amountsByInst.set(a.instalmentId, [...(amountsByInst.get(a.instalmentId) ?? []), { headId: a.headId, amount: a.amount }]);
  const old = new Set(earlier.map((e) => e.studentId));
  const optedBy = new Map<string, Map<string, number | null>>();
  for (const o of opted) optedBy.set(o.studentId, (optedBy.get(o.studentId) ?? new Map()).set(o.headId, o.amount));
  const concBy = new Map<string, typeof conc>();
  for (const c of conc) concBy.set(c.studentId, [...(concBy.get(c.studentId) ?? []), c]);
  const linesBy = new Map<string, typeof lines>();
  for (const l of lines) linesBy.set(l.studentId, [...(linesBy.get(l.studentId) ?? []), l]);
  const waivedBy = new Map<string, number>();
  for (const w of waivers) waivedBy.set(`${w.studentId}:${w.instalmentId}`, (waivedBy.get(`${w.studentId}:${w.instalmentId}`) ?? 0) + w.amount);

  for (const studentId of ids) {
    const p = place.get(studentId)!;
    const structure = structureByClass.get(p.classId) ?? null;
    const newAdmission = !old.has(studentId);
    const mine = optedBy.get(studentId) ?? new Map<string, number | null>();
    const myConc = concBy.get(studentId) ?? [];
    const byInst = new Map<string, DueInstalment>();
    const lineOf = (inst: DueInstalment, headId: string) => {
      let l = inst.lines.find((x) => x.headId === headId);
      if (!l) {
        const h = headById.get(headId);
        l = { headId, head: h?.name ?? "Fee", kind: h?.kind ?? "other", amount: 0, concession: 0, payable: 0, paid: 0, balance: 0 };
        inst.lines.push(l);
      }
      return l;
    };
    const instOf = (i: Inst) => {
      let d = byInst.get(i.id);
      if (!d) {
        d = { id: i.id, name: i.name, dueDate: i.dueDate, sortOrder: i.sortOrder, lines: [], payable: 0, paid: 0, balance: 0, advance: 0, fine: { amount: 0, paid: 0, waived: 0, owed: 0, days: 0 }, clearedOn: null, status: "due" };
        byInst.set(i.id, d);
      }
      return d;
    };

    if (structure) {
      const per = periodByStructure.get(structure.id)!;
      for (const i of instByStructure.get(structure.id) ?? []) {
        const span = per.get(i.id)!;
        // a student who joins mid-year pays from the instalment they join in; one who leaves stops after it
        if (!(p.fromDate < span.end && (!p.toDate || p.toDate >= span.start))) continue;
        for (const a of amountsByInst.get(i.id) ?? []) {
          const h = headById.get(a.headId);
          if (!h || h.kind === "late_fine") continue;
          const applies = h.applies as FeeHeadApplies;
          if (applies === "new_admissions" && !newAdmission) continue;
          if (applies === "opted" && !mine.has(h.id)) continue;
          const amount = applies === "opted" ? (mine.get(h.id) ?? a.amount) : a.amount;
          if (amount <= 0) continue;
          let pct = 0;
          let fixed = 0;
          for (const c of myConc) {
            if (c.headIds.length && !c.headIds.includes(h.id)) continue;
            if (c.mode === "percent") pct += c.value;
            else fixed += c.value;
          }
          const concession = Math.min(amount, Math.round((amount * Math.min(pct, 100)) / 100) + fixed);
          const d = instOf(i);
          const l = lineOf(d, h.id);
          l.amount += amount;
          l.concession += concession;
          l.payable += amount - concession;
        }
      }
    }

    // receipts, including any for instalments that no longer apply (shown as paid ahead)
    const fineHeadId = fineHead?.id;
    const paidByInst = new Map<string, { paidOn: string; amount: number }[]>();
    for (const l of linesBy.get(studentId) ?? []) {
      const i = instById.get(l.instalmentId);
      if (!i) continue;
      const d = instOf(i);
      if (l.headId === fineHeadId) {
        d.fine.paid += l.amount;
        continue;
      }
      lineOf(d, l.headId).paid += l.amount;
      paidByInst.set(i.id, [...(paidByInst.get(i.id) ?? []), { paidOn: l.paidOn, amount: l.amount }]);
    }

    const list = [...byInst.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sortOrder - b.sortOrder);
    for (const d of list) {
      d.lines.sort((a, b) => (order.get(a.headId) ?? 0) - (order.get(b.headId) ?? 0) || a.head.localeCompare(b.head));
      for (const l of d.lines) l.balance = l.payable - l.paid;
      d.payable = d.lines.reduce((s, l) => s + l.payable, 0);
      d.paid = d.lines.reduce((s, l) => s + l.paid, 0);
      d.balance = Math.max(0, d.payable - d.paid);
      d.advance = Math.max(0, d.paid - d.payable);
      // the day the instalment was paid off decides how late it was
      let run = 0;
      for (const x of paidByInst.get(d.id) ?? []) {
        run += x.amount;
        if (d.payable > 0 && run >= d.payable) {
          d.clearedOn = x.paidOn;
          break;
        }
      }
      if (d.payable <= 0) d.clearedOn = d.dueDate;
      const f = d.payable > 0 ? fineFor(rule, d.dueDate, d.clearedOn ?? q.asOf) : { amount: 0, days: 0 };
      d.fine.amount = Math.max(f.amount, d.fine.paid);
      d.fine.days = f.days;
      d.fine.waived = Math.min(waivedBy.get(`${studentId}:${d.id}`) ?? 0, Math.max(0, d.fine.amount - d.fine.paid));
      d.fine.owed = Math.max(0, d.fine.amount - d.fine.paid - d.fine.waived);
      d.status = d.balance <= 0 && d.fine.owed <= 0 ? "paid" : d.dueDate < q.asOf ? "overdue" : "due";
    }
    const totals = {
      payable: sum(list, (d) => d.payable),
      paid: sum(list, (d) => d.paid),
      balance: sum(list, (d) => d.balance),
      fineOwed: sum(list, (d) => d.fine.owed),
      overdue: sum(list.filter((d) => d.status === "overdue"), (d) => d.balance + d.fine.owed),
      due: sum(list, (d) => d.balance + d.fine.owed),
      advance: sum(list, (d) => d.advance),
      concession: sum(list, (d) => sum(d.lines, (l) => l.concession)),
    };
    out.set(studentId, {
      studentId,
      sessionId,
      classId: p.classId,
      className: p.className,
      sectionLabel: p.sectionLabel,
      structureId: structure?.id ?? null,
      structure: structure ? (structure.status === "published" ? "published" : "draft") : statusByClass.get(p.classId) === "draft" ? "draft" : "none",
      newAdmission,
      instalments: list,
      totals,
      next: list.find((d) => d.status !== "paid") ?? null,
    });
  }
  return out;
}

function sum<T>(xs: T[], f: (x: T) => number) {
  return xs.reduce((s, x) => s + f(x), 0);
}

/** One student's dues for one session. */
export async function studentDues(tx: Tx, schoolId: string, studentId: string, sessionId: string, asOf: string, opts: { includeDrafts?: boolean } = {}) {
  return (await duesFor(tx, schoolId, sessionId, { studentIds: [studentId], asOf, includeDrafts: opts.includeDrafts })).get(studentId) ?? null;
}

/** Sessions before this one where the student still owes something (arrears). */
export async function arrears(tx: Tx, schoolId: string, studentId: string, beforeSessionId: string, asOf: string) {
  const [current] = await tx.select().from(academicSessions).where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.id, beforeSessionId)));
  if (!current) return [];
  const past = await tx
    .selectDistinct({ id: academicSessions.id, name: academicSessions.name, startDate: academicSessions.startDate })
    .from(enrollments)
    .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId), lt(academicSessions.startDate, current.startDate)))
    .orderBy(desc(academicSessions.startDate));
  const out: { sessionId: string; name: string; dues: StudentDues }[] = [];
  for (const s of past.slice(0, 3)) {
    const d = await studentDues(tx, schoolId, studentId, s.id, asOf);
    if (d && d.totals.due > 0) out.push({ sessionId: s.id, name: s.name, dues: d });
  }
  return out;
}

/** Spread an amount over what is due, oldest instalment first, each instalment's heads in order, then its fine. */
export function allocate(dues: StudentDues, instalmentIds: string[], amount: number, fineHeadId: string | null, opts: { skipFine?: Set<string> } = {}) {
  const pick = new Set(instalmentIds);
  const lines: { instalmentId: string; headId: string; amount: number }[] = [];
  let left = amount;
  for (const d of dues.instalments) {
    if (!pick.has(d.id) || left <= 0) continue;
    for (const l of d.lines) {
      if (left <= 0) break;
      const take = Math.min(left, Math.max(0, l.balance));
      if (take > 0) {
        lines.push({ instalmentId: d.id, headId: l.headId, amount: take });
        left -= take;
      }
    }
    if (fineHeadId && d.fine.owed > 0 && left > 0 && !opts.skipFine?.has(d.id)) {
      const take = Math.min(left, d.fine.owed);
      lines.push({ instalmentId: d.id, headId: fineHeadId, amount: take });
      left -= take;
    }
  }
  return { lines, left };
}
