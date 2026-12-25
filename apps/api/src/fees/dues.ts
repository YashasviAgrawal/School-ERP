import {
  type DueCredit,
  type DueInstalment,
  type DueLine,
  type FeeHeadApplies,
  type FeeHeadKind,
  LateFineRule,
  NO_CREDIT,
  NO_LATE_FINE,
  type StudentDues,
  addDays,
  daysBetween,
  fineFor,
  sectionLabel,
} from "@erp/contracts";
import { isoDay } from "../common/school-ctx";
import type { Tx } from "../db/db.module";

/*
 * What a student owes for a year, worked out from their class's plan, the
 * heads the office added for them, their concessions, the late-fine rule and
 * every receipt that isn't cancelled. Nothing is stored: change the plan or
 * give a concession and every screen shows the new figures at once.
 *
 * Money paid beyond what an instalment asks (a concession given after it was
 * paid, a class change) and money brought forward from last year pay what is
 * still owed, oldest instalment first. Only what is left beyond the whole
 * year's fees can be refunded or carried into the next year.
 */

export type HeadRow = { id: string; name: string; kind: FeeHeadKind; applies: FeeHeadApplies; position: number };
export type PlanInstalment = { id: string; name: string; dueOn: string; position: number; amounts: { headId: string; amount: number }[] };
export type PlanInput = { status: "draft" | "published"; instalments: PlanInstalment[] };
export type PaidLine = { instalmentId: string; headId: string | null; amount: number; paidOn: string };
export type Concession = { mode: "percent" | "amount"; value: number; headIds: string[] };

export type DuesInput = {
  heads: ReadonlyMap<string, HeadRow>;
  plan: PlanInput | null;
  session: { startsOn: string; endsOn: string };
  student: {
    /** the day they joined, when it was during this year */
    joinedOn: string | null;
    leftOn: string | null;
    newAdmission: boolean;
    /** heads the office added: head → their own amount (null: the plan's) */
    opted: ReadonlyMap<string, number | null>;
    concessions: Concession[];
    /** receipt lines that aren't cancelled, oldest first */
    paid: PaidLine[];
    /** instalments of receipts outside the plan (they moved class): shown as paid ahead */
    otherInstalments: { id: string; name: string; dueOn: string; position: number }[];
    waived: ReadonlyMap<string, number>;
    /** money brought in from earlier years, and what was refunded or carried out of this one */
    credits?: { in: { amount: number; on: string; from: string }[]; refunded: number; carriedOut: number };
  };
  rule: LateFineRule;
  today: string;
  /** count a draft plan too (the office's preview) */
  includeDraft?: boolean;
};

const monthStart = (d: string) => `${d.slice(0, 8)}01`;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

/** Each instalment covers its due date's month up to the next one's (the first one from the start of the year). */
function periods(insts: PlanInstalment[], session: { startsOn: string; endsOn: string }) {
  const sorted = [...insts].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.position - b.position);
  const starts = sorted.map((i, n) => (n === 0 && session.startsOn < monthStart(i.dueOn) ? session.startsOn : monthStart(i.dueOn)));
  return new Map(sorted.map((i, n) => [i.id, { start: starts[n]!, end: n + 1 < sorted.length ? starts[n + 1]! : addDays(session.endsOn, 1) }]));
}

export function emptyDues(plan: StudentDues["plan"], newAdmission = false): StudentDues {
  return {
    plan,
    newAdmission,
    instalments: [],
    totals: { payable: 0, paid: 0, balance: 0, fineOwed: 0, overdue: 0, due: 0, advance: 0, concession: 0 },
    credit: NO_CREDIT,
    next: null,
  };
}

export function computeDues(x: DuesInput): StudentDues {
  const { heads, student: s, rule, today } = x;
  const plan = x.plan && (x.plan.status === "published" || x.includeDraft) ? x.plan : null;
  const byId = new Map<string, DueInstalment & { position: number }>();
  const instOf = (i: { id: string; name: string; dueOn: string; position: number }) => {
    let d = byId.get(i.id);
    if (!d) {
      d = {
        id: i.id,
        name: i.name,
        dueOn: i.dueOn,
        position: i.position,
        lines: [],
        payable: 0,
        paid: 0,
        balance: 0,
        advance: 0,
        credit: 0,
        fine: { amount: 0, paid: 0, waived: 0, owed: 0, days: 0 },
        clearedOn: null,
        status: "due",
        daysOverdue: 0,
      };
      byId.set(i.id, d);
    }
    return d;
  };
  const lineOf = (d: DueInstalment, headId: string): DueLine => {
    let l = d.lines.find((y) => y.headId === headId);
    if (!l) {
      const h = heads.get(headId);
      l = { headId, head: h?.name ?? "Fee", kind: h?.kind ?? "other", amount: 0, concession: 0, payable: 0, paid: 0, balance: 0 };
      d.lines.push(l);
    }
    return l;
  };

  if (plan) {
    const span = periods(plan.instalments, x.session);
    for (const i of plan.instalments) {
      const p = span.get(i.id)!;
      // someone who joins mid-year pays from the instalment they join in; someone who leaves stops after it
      if (s.joinedOn && s.joinedOn >= p.end) continue;
      if (s.leftOn && s.leftOn < p.start) continue;
      for (const a of i.amounts) {
        const h = heads.get(a.headId);
        if (!h) continue;
        if (h.applies === "new_admissions" && !s.newAdmission) continue;
        if (h.applies === "opted" && !s.opted.has(h.id)) continue;
        const amount = h.applies === "opted" ? (s.opted.get(h.id) ?? a.amount) : a.amount;
        if (amount <= 0) continue;
        let pct = 0;
        let fixed = 0;
        for (const c of s.concessions) {
          if (c.headIds.length && !c.headIds.includes(h.id)) continue;
          if (c.mode === "percent") pct += c.value;
          else fixed += c.value;
        }
        const concession = Math.min(amount, Math.round((amount * Math.min(pct, 100)) / 100) + fixed);
        const l = lineOf(instOf(i), h.id);
        l.amount += amount;
        l.concession += concession;
        l.payable += amount - concession;
      }
    }
  }

  // receipts, including any against instalments that no longer apply (shown as paid ahead)
  const known = new Map<string, { id: string; name: string; dueOn: string; position: number }>();
  for (const i of [...(x.plan?.instalments ?? []), ...s.otherInstalments]) known.set(i.id, i);
  const paidOnOf = new Map<string, { paidOn: string; amount: number }[]>();
  for (const p of s.paid) {
    const i = known.get(p.instalmentId);
    if (!i) continue;
    const d = instOf(i);
    if (p.headId === null) {
      d.fine.paid += p.amount;
      continue;
    }
    lineOf(d, p.headId).paid += p.amount;
    paidOnOf.set(d.id, [...(paidOnOf.get(d.id) ?? []), { paidOn: p.paidOn, amount: p.amount }]);
  }

  const order = (id: string) => heads.get(id)?.position ?? 1e6;
  const list = [...byId.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.position - b.position);
  const latestFirst = [...list].reverse();
  for (const d of list) d.lines.sort((a, b) => order(a.headId) - order(b.headId) || a.head.localeCompare(b.head));

  /** Take money off what an instalment's heads were paid (what was paid beyond each head first, the last heads first). */
  const takePaid = (d: (typeof list)[number], amount: number) => {
    let rest = amount;
    for (const beyond of [true, false])
      for (const l of [...d.lines].reverse()) {
        const take = Math.min(beyond ? Math.max(0, l.paid - l.payable) : Math.max(0, l.paid), rest);
        l.paid -= take;
        rest -= take;
      }
    return amount - rest;
  };

  // Money to spare: paid beyond what an instalment asks, and brought forward from earlier years.
  type Spare = { amount: number; on: string; from?: (typeof list)[number] };
  const spare: Spare[] = [];
  for (const d of list) {
    const extra = sum(d.lines, (l) => l.paid) - sum(d.lines, (l) => l.payable);
    if (extra <= 0) continue;
    const dates = (paidOnOf.get(d.id) ?? []).map((p) => p.paidOn).sort();
    spare.push({ amount: extra, on: dates[dates.length - 1] ?? d.dueOn, from: d });
  }
  const paidAhead = sum(spare, (m) => m.amount);
  const ins = s.credits?.in ?? [];
  for (const c of ins) spare.push({ amount: c.amount, on: c.on });
  spare.sort((a, b) => a.on.localeCompare(b.on));
  const refunded = s.credits?.refunded ?? 0;
  const carriedForward = s.credits?.carriedOut ?? 0;

  // Refunds and carry-overs left the school first (the latest money goes)...
  let out = refunded + carriedForward;
  for (const m of [...spare].reverse()) {
    const take = Math.min(m.amount, out);
    m.amount -= take;
    out -= take;
    if (m.from) takePaid(m.from, take);
  }
  // ...and anything beyond the money to spare came out of fees already paid (the fees went up afterwards): owed again
  let overdrawn = 0;
  for (const d of latestFirst) {
    const take = takePaid(d, out);
    out -= take;
    overdrawn += take;
  }
  overdrawn += out;

  // What is left pays what is still owed, oldest instalment first (heads in order); it counts as paid on the day it came in.
  const coveredOn = new Map<string, { paidOn: string; amount: number }[]>();
  const lineCredit = new Map<DueLine, number>();
  for (const d of list) {
    let owed = Math.max(0, sum(d.lines, (l) => l.payable) - sum(d.lines, (l) => l.paid));
    for (const m of spare) {
      if (owed <= 0) break;
      const take = Math.min(m.amount, owed);
      if (take <= 0) continue;
      m.amount -= take;
      owed -= take;
      d.credit += take;
      coveredOn.set(d.id, [...(coveredOn.get(d.id) ?? []), { paidOn: m.on, amount: take }]);
    }
    let give = d.credit;
    for (const l of d.lines) {
      const take = Math.min(give, Math.max(0, l.payable - l.paid));
      if (take > 0) lineCredit.set(l, take);
      give -= take;
    }
  }
  const broughtForward = sum(ins, (c) => c.amount);
  const used = sum(list, (d) => d.credit);
  const left = sum(spare, (m) => m.amount);

  for (const d of list) {
    for (const l of d.lines) l.balance = Math.max(0, l.payable - l.paid - (lineCredit.get(l) ?? 0));
    d.payable = sum(d.lines, (l) => l.payable);
    d.paid = sum(d.lines, (l) => l.paid);
    d.balance = Math.max(0, d.payable - d.paid - d.credit);
    d.advance = Math.max(0, d.paid - d.payable);
    // the day it was paid off decides how late it was
    d.clearedOn = null;
    let run = 0;
    if (d.balance <= 0)
      for (const p of [...(paidOnOf.get(d.id) ?? []), ...(coveredOn.get(d.id) ?? [])].sort((a, b) => a.paidOn.localeCompare(b.paidOn))) {
        run += p.amount;
        if (d.payable > 0 && run >= d.payable) {
          d.clearedOn = p.paidOn;
          break;
        }
      }
    if (d.payable <= 0) d.clearedOn = d.dueOn;
    const f = d.payable > 0 ? fineFor(rule, d.dueOn, d.clearedOn ?? today) : { amount: 0, days: 0 };
    d.fine.amount = Math.max(f.amount, d.fine.paid);
    d.fine.days = f.days;
    d.fine.waived = Math.min(s.waived.get(d.id) ?? 0, Math.max(0, d.fine.amount - d.fine.paid));
    d.fine.owed = Math.max(0, d.fine.amount - d.fine.paid - d.fine.waived);
    d.status = d.balance <= 0 && d.fine.owed <= 0 ? "paid" : d.dueOn < today ? "overdue" : "due";
    d.daysOverdue = d.status === "overdue" ? daysBetween(d.dueOn, today) : 0;
  }
  const credit: DueCredit = {
    paidAhead,
    broughtForward,
    used,
    refunded,
    carriedForward,
    left,
    overdrawn,
    from: [...new Set(ins.map((c) => c.from))],
  };
  const instalments: DueInstalment[] = list.map(({ position: _p, ...d }) => d);
  const next = instalments.find((d) => d.status !== "paid") ?? null;
  return {
    plan: x.plan ? x.plan.status : "none",
    newAdmission: s.newAdmission,
    instalments,
    totals: {
      payable: sum(instalments, (d) => d.payable),
      paid: sum(instalments, (d) => d.paid),
      balance: sum(instalments, (d) => d.balance),
      fineOwed: sum(instalments, (d) => d.fine.owed),
      overdue: sum(
        instalments.filter((d) => d.status === "overdue"),
        (d) => d.balance + d.fine.owed,
      ),
      due: sum(instalments, (d) => d.balance + d.fine.owed),
      advance: sum(instalments, (d) => d.advance),
      concession: sum(instalments, (d) => sum(d.lines, (l) => l.concession)),
    },
    credit,
    next: next ? { id: next.id, name: next.name, dueOn: next.dueOn, amount: next.balance + next.fine.owed, status: next.status } : null,
  };
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export type Place = {
  sectionId: string;
  section: string;
  classId: string;
  className: string;
  classPosition: number;
  rollNo: number | null;
};
export type StudentDuesRow = {
  student: { id: string; name: string; admissionNo: string; status: string };
  place: Place;
  dues: StudentDues;
};
export type SessionRow = { id: string; name: string; startsOn: Date; endsOn: Date };

/** The school's late-fine rule (none until it sets one). */
export async function lateFineOf(tx: Tx, schoolId: string): Promise<LateFineRule> {
  const s = await tx.feeSettings.findUnique({ where: { schoolId }, select: { lateFine: true } });
  const r = LateFineRule.safeParse(s?.lateFine ?? {});
  return r.success ? r.data : NO_LATE_FINE;
}

export async function headsOf(tx: Tx, schoolId: string): Promise<Map<string, HeadRow>> {
  const rows = await tx.feeHead.findMany({ where: { schoolId }, select: { id: true, name: true, kind: true, applies: true, position: true } });
  return new Map(rows.map((h) => [h.id, h]));
}

/** A class's plan as the engine reads it. */
export async function planOf(tx: Tx, schoolId: string, classId: string): Promise<PlanInput | null> {
  const p = await tx.feePlan.findFirst({
    where: { schoolId, classId },
    select: {
      status: true,
      instalments: { select: { id: true, name: true, dueOn: true, position: true, amounts: { select: { headId: true, amount: true } } } },
    },
  });
  return p ? { status: p.status, instalments: p.instalments.map((i) => ({ ...i, dueOn: isoDay(i.dueOn)! })) } : null;
}

export type DuesFilter = { studentIds?: string[]; classId?: string; sectionId?: string };

/**
 * Dues for many students of one year at once (lists, reminders, reports):
 * everyone enrolled that year (those who left too, while they still owe).
 */
export async function loadDues(
  tx: Tx,
  schoolId: string,
  session: SessionRow,
  filter: DuesFilter,
  today: string,
  opts: { includeDraft?: boolean } = {},
): Promise<StudentDuesRow[]> {
  if (filter.studentIds && !filter.studentIds.length) return [];
  const enrolments = await tx.enrolment.findMany({
    where: {
      schoolId,
      sessionId: session.id,
      ...(filter.studentIds ? { studentId: { in: filter.studentIds } } : {}),
      ...(filter.sectionId ? { sectionId: filter.sectionId } : {}),
      ...(filter.classId ? { section: { classId: filter.classId } } : {}),
    },
    select: {
      studentId: true,
      rollNo: true,
      sectionId: true,
      section: { select: { name: true, classId: true, class: { select: { name: true, position: true } } } },
      student: { select: { id: true, name: true, admissionNo: true, status: true, admissionDate: true, leftOn: true } },
    },
  });
  if (!enrolments.length) return [];
  const ids = enrolments.map((e) => e.studentId);
  const classIds = [...new Set(enrolments.map((e) => e.section.classId))];
  const startsOn = isoDay(session.startsOn)!;
  const endsOn = isoDay(session.endsOn)!;

  const [heads, rule, plans, earlier, opted, concessions, paid] = await Promise.all([
    headsOf(tx, schoolId),
    lateFineOf(tx, schoolId),
    tx.feePlan.findMany({
      where: { schoolId, classId: { in: classIds } },
      select: {
        classId: true,
        status: true,
        instalments: { select: { id: true, name: true, dueOn: true, position: true, amounts: { select: { headId: true, amount: true } } } },
      },
    }),
    // anyone enrolled in an earlier year is not a new admission
    tx.enrolment.findMany({
      where: { schoolId, studentId: { in: ids }, session: { startsOn: { lt: session.startsOn } } },
      select: { studentId: true },
      distinct: ["studentId"],
    }),
    tx.feeStudentHead.findMany({ where: { schoolId, sessionId: session.id, studentId: { in: ids } }, select: { studentId: true, headId: true, amount: true } }),
    tx.feeStudentConcession.findMany({
      where: { schoolId, sessionId: session.id, studentId: { in: ids } },
      select: { studentId: true, concession: { select: { mode: true, value: true, headIds: true } } },
    }),
    tx.feeReceiptLine.findMany({
      where: { schoolId, receipt: { sessionId: session.id, status: "paid", studentId: { in: ids } } },
      select: { instalmentId: true, headId: true, amount: true, receipt: { select: { studentId: true, paidOn: true } } },
      orderBy: [{ receipt: { paidOn: "asc" } }, { receipt: { createdAt: "asc" } }],
    }),
  ]);
  const planByClass = new Map(plans.map((p) => [p.classId, { status: p.status, instalments: p.instalments.map((i) => ({ ...i, dueOn: isoDay(i.dueOn)! })) }]));
  const planInst = new Set(plans.flatMap((p) => p.instalments.map((i) => i.id)));
  const outside = [...new Set(paid.map((l) => l.instalmentId).filter((id) => !planInst.has(id)))];
  const [others, waivers, credits] = await Promise.all([
    outside.length
      ? tx.feeInstalment.findMany({ where: { schoolId, id: { in: outside } }, select: { id: true, name: true, dueOn: true, position: true } })
      : [],
    tx.feeWaiver.findMany({ where: { schoolId, studentId: { in: ids } }, select: { studentId: true, instalmentId: true, amount: true } }),
    // refunds and carry-overs out of this year, and money carried into it
    tx.feeCredit.findMany({
      where: { schoolId, studentId: { in: ids }, cancelledAt: null, OR: [{ sessionId: session.id }, { toSessionId: session.id }] },
      select: { studentId: true, kind: true, amount: true, sessionId: true, toSessionId: true, on: true, session: { select: { name: true } } },
      orderBy: { on: "asc" },
    }),
  ]);
  const otherById = new Map(others.map((i) => [i.id, { ...i, dueOn: isoDay(i.dueOn)! }]));
  const old = new Set(earlier.map((e) => e.studentId));
  const group = <T extends { studentId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.studentId, [...(m.get(r.studentId) ?? []), r]);
    return m;
  };
  const optedBy = group(opted);
  const concBy = group(concessions);
  const waivedBy = group(waivers);
  const creditBy = group(credits);
  const paidBy = group(
    paid.map((l) => ({ studentId: l.receipt.studentId, instalmentId: l.instalmentId, headId: l.headId, amount: l.amount, paidOn: isoDay(l.receipt.paidOn)! })),
  );

  return enrolments.map((e) => {
    const plan = planByClass.get(e.section.classId) ?? null;
    const joined = isoDay(e.student.admissionDate);
    const mine = paidBy.get(e.studentId) ?? [];
    const waived = new Map<string, number>();
    for (const w of waivedBy.get(e.studentId) ?? []) waived.set(w.instalmentId, (waived.get(w.instalmentId) ?? 0) + w.amount);
    const dues = computeDues({
      heads,
      plan,
      session: { startsOn, endsOn },
      student: {
        joinedOn: joined && joined > startsOn ? joined : null,
        leftOn: e.student.status === "active" ? null : isoDay(e.student.leftOn),
        newAdmission: !old.has(e.studentId),
        opted: new Map((optedBy.get(e.studentId) ?? []).map((o) => [o.headId, o.amount])),
        concessions: (concBy.get(e.studentId) ?? []).map((c) => c.concession),
        paid: mine,
        otherInstalments: [...new Set(mine.map((p) => p.instalmentId))].map((id) => otherById.get(id)).filter((i) => i !== undefined),
        waived,
        credits: creditsOf(creditBy.get(e.studentId) ?? [], session.id),
      },
      rule,
      today,
      includeDraft: opts.includeDraft,
    });
    return {
      student: { id: e.student.id, name: e.student.name, admissionNo: e.student.admissionNo, status: e.student.status },
      place: {
        sectionId: e.sectionId,
        section: sectionLabel(e.section.class.name, e.section.name),
        classId: e.section.classId,
        className: e.section.class.name,
        classPosition: e.section.class.position,
        rollNo: e.rollNo,
      },
      dues,
    };
  });
}

type CreditLoad = { kind: "refund" | "carry"; amount: number; sessionId: string; toSessionId: string | null; on: Date; session: { name: string } };

/** A year's refunds and carry-overs as the engine reads them. */
export function creditsOf(rows: CreditLoad[], sessionId: string): NonNullable<DuesInput["student"]["credits"]> {
  const out = rows.filter((r) => r.sessionId === sessionId);
  return {
    in: rows.filter((r) => r.toSessionId === sessionId).map((r) => ({ amount: r.amount, on: isoDay(r.on)!, from: r.session.name })),
    refunded: sum(
      out.filter((r) => r.kind === "refund"),
      (r) => r.amount,
    ),
    carriedOut: sum(
      out.filter((r) => r.kind === "carry"),
      (r) => r.amount,
    ),
  };
}

/** One student's dues for a year, or null when they weren't enrolled. */
export async function studentDues(tx: Tx, schoolId: string, session: SessionRow, studentId: string, today: string, opts: { includeDraft?: boolean } = {}) {
  return (await loadDues(tx, schoolId, session, { studentIds: [studentId] }, today, opts))[0] ?? null;
}
