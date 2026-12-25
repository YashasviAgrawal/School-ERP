import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  AGEING_BUCKETS,
  type DueInstalment,
  type FollowUpBody,
  type FollowUpView,
  PAYMENT_MODES,
  type PaymentMode,
  type RecoveryView,
  type RemindResult,
  type ReminderSettings,
  addDays,
  ageingOf,
  daysBetween,
  rupees,
  schoolModules,
} from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { processor } from "../jobs/processors";
import { NotifyService } from "../notify/notify.service";
import { dayMonth, firstName, parentsOf, schoolToday } from "./common";
import { type StudentDuesRow, loadDues } from "./dues";
import { FeesService } from "./fees.service";
import { remindersOf } from "./setup.service";

export const FEE_REMINDERS_JOB = "fee-reminders";

/** What a reminder says, worked out from a student's dues. */
type Reminder = {
  studentId: string;
  child: string;
  amount: number;
  /** "overdue since 10 Oct" or "due on 10 Jan" */
  when: string;
  overdue: boolean;
  rows: { instalmentId: string | null; kind: "before" | "overdue" | "manual"; stage: number }[];
};

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const rate = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const smsRupees = (n: number) => rupees(n).replace("₹", "Rs ");

/**
 * Fee recovery (Module 10): the principal's view of collected against due,
 * how old the dues are, class by class and month by month; reminders to
 * families before a due date and when overdue (by the worker, by WhatsApp
 * and SMS as the school chose), or by hand from the dues list, never more
 * than the school's limit per family; and the office's call notes.
 */
@Injectable()
export class RecoveryService implements OnModuleInit {
  private readonly log = new Logger("FeeRecovery");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly fees: FeesService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    processor("platform", FEE_REMINDERS_JOB, () => this.sweep());
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  // -------------------------------------------------------------------------
  // The recovery dashboard
  // -------------------------------------------------------------------------

  recovery(c: SchoolCtx): Promise<RecoveryView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const today = await schoolToday(tx, schoolId);
      const rows = (await loadDues(tx, schoolId, session, {}, today)).filter((r) => r.dues.plan === "published");
      const monthStart = `${today.slice(0, 7)}-01`;

      // what fell due up to today, and what came in against it
      const fell = (i: DueInstalment) => i.dueOn <= today;
      const totals = { expected: 0, collected: 0, yearPayable: 0, yearPaid: 0, fineOwed: 0, concession: 0, defaulters: 0 };
      const ageing = new Map<string, { amount: number; students: Set<string> }>(AGEING_BUCKETS.map((b) => [b.key, { amount: 0, students: new Set() }]));
      const classes = new Map<string, { name: string; position: number; students: number; expected: number; collected: number; defaulters: number }>();
      const dueByMonth = new Map<string, number>();
      for (const r of rows) {
        const k = classes.get(r.place.classId) ?? {
          name: r.place.className,
          position: r.place.classPosition,
          students: 0,
          expected: 0,
          collected: 0,
          defaulters: 0,
        };
        k.students += 1;
        let expected = 0;
        let collected = 0;
        for (const i of r.dues.instalments) {
          const month = i.dueOn.slice(0, 7);
          dueByMonth.set(month, (dueByMonth.get(month) ?? 0) + i.payable);
          if (!fell(i)) continue;
          expected += i.payable;
          collected += Math.min(i.paid, i.payable);
          if (i.status === "overdue") {
            const bucket = ageingOf(i.daysOverdue);
            const a = bucket ? ageing.get(bucket) : undefined;
            if (a) {
              a.amount += i.balance + i.fine.owed;
              a.students.add(r.student.id);
            }
          }
        }
        totals.expected += expected;
        totals.collected += collected;
        totals.yearPayable += r.dues.totals.payable;
        totals.yearPaid += r.dues.totals.paid;
        totals.fineOwed += r.dues.totals.fineOwed;
        totals.concession += r.dues.totals.concession;
        const defaulter = r.dues.totals.overdue > 0;
        if (defaulter) totals.defaulters += 1;
        k.expected += expected;
        k.collected += collected;
        if (defaulter) k.defaulters += 1;
        classes.set(r.place.classId, k);
      }

      // money in: today, this month, by mode and month by month (this year's receipts)
      const receipts = await tx.feeReceipt.findMany({
        where: { schoolId, sessionId: session.id, status: "paid" },
        select: { amount: true, mode: true, paidOn: true, source: true },
      });
      const money = { today: 0, month: 0, onlineMonth: 0, receiptsToday: 0 };
      const byMode = new Map<PaymentMode, { amount: number; count: number }>();
      const inByMonth = new Map<string, number>();
      for (const x of receipts) {
        const day = isoDay(x.paidOn)!;
        if (day === today) {
          money.today += x.amount;
          money.receiptsToday += 1;
        }
        if (day >= monthStart && day <= today) {
          money.month += x.amount;
          if (x.source === "online") money.onlineMonth += x.amount;
        }
        const m = byMode.get(x.mode) ?? { amount: 0, count: 0 };
        m.amount += x.amount;
        m.count += 1;
        byMode.set(x.mode, m);
        inByMonth.set(day.slice(0, 7), (inByMonth.get(day.slice(0, 7)) ?? 0) + x.amount);
      }
      const trend: RecoveryView["trend"] = [];
      for (let m = isoDay(session.startsOn)!.slice(0, 7); m <= today.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) {
        trend.push({ month: m, label: MONTH.format(new Date(`${m}-01T00:00:00Z`)), due: dueByMonth.get(m) ?? 0, collected: inByMonth.get(m) ?? 0 });
        if (trend.length > 24) break;
      }

      const since = new Date(Date.now() - 30 * 86_400_000);
      const [last30, promised, top] = await Promise.all([
        tx.feeReminder.count({ where: { schoolId, createdAt: { gte: since } } }),
        tx.feeFollowUp.count({ where: { schoolId, promisedOn: { gte: dayDate(today)! } } }),
        this.fees.duesRows(tx, c, session, today, { status: "overdue" }),
      ]);

      return {
        session: { id: session.id, name: session.name },
        today,
        totals: {
          expected: totals.expected,
          collected: totals.collected,
          outstanding: totals.expected - totals.collected,
          rate: rate(totals.collected, totals.expected),
          yearPayable: totals.yearPayable,
          yearPaid: totals.yearPaid,
          fineOwed: totals.fineOwed,
          concession: totals.concession,
          students: rows.length,
          defaulters: totals.defaulters,
        },
        money,
        ageing: AGEING_BUCKETS.map((b) => ({ key: b.key, label: b.label, amount: ageing.get(b.key)!.amount, students: ageing.get(b.key)!.students.size })),
        classes: [...classes.entries()]
          .sort(([, a], [, b]) => a.position - b.position || a.name.localeCompare(b.name, "en", { numeric: true }))
          .map(([id, k]) => ({
            class: { id, name: k.name },
            students: k.students,
            expected: k.expected,
            collected: k.collected,
            outstanding: k.expected - k.collected,
            rate: rate(k.collected, k.expected),
            defaulters: k.defaulters,
          })),
        trend,
        modes: PAYMENT_MODES.filter((m) => byMode.has(m)).map((m) => ({ mode: m, ...byMode.get(m)! })),
        reminders: { last30, promised },
        top: top.slice(0, 10),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Reminders
  // -------------------------------------------------------------------------

  /** The reminder a student's dues call for today: overdue first, then one coming up. */
  private static due(r: StudentDuesRow, today: string, rules: ReminderSettings, manual: boolean): Reminder | null {
    if (r.dues.plan !== "published" || r.dues.totals.due <= 0) return null;
    const overdue = r.dues.instalments.filter((i) => i.status === "overdue");
    const child = r.student.name;
    if (overdue.length) {
      const oldest = overdue[0]!;
      const rows: Reminder["rows"] = manual
        ? [{ instalmentId: null, kind: "manual", stage: 0 }]
        : overdue
            .map((i) => ({
              instalmentId: i.id,
              kind: "overdue" as const,
              stage: Math.min(rules.overdueMax, 1 + Math.floor((i.daysOverdue - 1) / Math.max(1, rules.overdueEvery))),
            }))
            .filter((x) => x.stage >= 1 && rules.overdueMax > 0);
      return rows.length
        ? { studentId: r.student.id, child, amount: r.dues.totals.overdue, when: `overdue since ${dayMonth(oldest.dueOn)}`, overdue: true, rows }
        : null;
    }
    const next = r.dues.instalments.find((i) => i.status === "due");
    if (!next) return null;
    if (!manual && (rules.beforeDays <= 0 || daysBetween(today, next.dueOn) > rules.beforeDays)) return null;
    return {
      studentId: r.student.id,
      child,
      amount: next.balance + next.fine.owed,
      when: `due on ${dayMonth(next.dueOn)}`,
      overdue: false,
      rows: [manual ? { instalmentId: null, kind: "manual", stage: 0 } : { instalmentId: next.id, kind: "before", stage: 0 }],
    };
  }

  /**
   * Send the reminders: a reminder row per instalment and stage (so the
   * worker never repeats one), the family's inbox message, then SMS and
   * WhatsApp as the school's settings say. Families already reminded the
   * school's monthly limit are left out.
   */
  private async send(tx: Tx, schoolId: string, list: Reminder[], rules: ReminderSettings, byName: string | null) {
    const skipped: RemindResult["skipped"] = [];
    const queued: { ids: string[]; text: string; params: string[] }[] = [];
    if (!list.length) return { sent: 0, families: 0, skipped, queued };
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } });
    const parents = await parentsOf(
      tx,
      schoolId,
      list.map((r) => r.studentId),
    );
    const everyone = [...new Set([...parents.values()].flat())];
    const since = new Date(Date.now() - 30 * 86_400_000);
    const recent = everyone.length
      ? await tx.notification.groupBy({
          by: ["userId"],
          where: { schoolId, userId: { in: everyone }, category: "fees", createdAt: { gte: since }, data: { path: ["kind"], equals: "fee_reminder" } },
          _count: { _all: true },
        })
      : [];
    const count = new Map(recent.map((x) => [x.userId, x._count._all]));
    const families = new Set<string>();
    let sent = 0;
    for (const r of list) {
      const to = parents.get(r.studentId) ?? [];
      if (!to.length) {
        skipped.push({ student: { id: r.studentId, name: r.child }, reason: "No parent or guardian on record" });
        continue;
      }
      if (to.every((u) => (count.get(u) ?? 0) >= rules.perFamilyMonthly)) {
        skipped.push({ student: { id: r.studentId, name: r.child }, reason: `Already reminded ${rules.perFamilyMonthly} times in 30 days` });
        continue;
      }
      // claim the stage: a reminder already sent for it is never sent again
      const made = await tx.feeReminder.createMany({
        data: r.rows.map((x) => ({
          schoolId,
          studentId: r.studentId,
          instalmentId: x.instalmentId,
          kind: x.kind,
          stage: x.stage,
          amount: r.amount,
          sentTo: to.length,
          sentByName: byName,
        })),
        skipDuplicates: true,
      });
      if (!made.count) continue;
      const first = firstName(r.child);
      const ids = await this.notify.inbox(
        tx,
        schoolId,
        to.map((userId) => ({
          userId,
          category: "fees",
          urgent: r.overdue,
          title: r.overdue ? `Fees overdue: ${rupees(r.amount)} for ${first}` : `Fees due soon: ${rupees(r.amount)} for ${first}`,
          body: `${rupees(r.amount)} for ${r.child} is ${r.when}. Pay in the app under Fees, or at the school office. Ignore this if you have just paid.`,
          data: { kind: "fee_reminder", studentId: r.studentId },
        })),
      );
      for (const u of to) count.set(u, (count.get(u) ?? 0) + 1);
      to.forEach((u) => families.add(u));
      sent += 1;
      queued.push({
        ids,
        text: `Fee of ${smsRupees(r.amount)} for ${r.child} at ${school.name} is ${r.when}. Pay in the school app or at the office.`,
        params: [r.child, rupees(r.amount), r.when, school.name],
      });
    }
    return { sent, families: families.size, skipped, queued };
  }

  private async deliver(schoolId: string, queued: { ids: string[]; text: string; params: string[] }[]) {
    for (const q of queued)
      await this.notify.queue({
        schoolId,
        notificationIds: q.ids,
        kind: "fees",
        sms: { text: q.text, dltTemplateId: env().SMS_DLT_FEE_TEMPLATE_ID },
        whatsapp: { template: env().WHATSAPP_FEE_TEMPLATE, params: q.params },
      });
  }

  /** Remind the families of the chosen students now (from the dues list). */
  async remind(c: SchoolCtx, studentIds: string[]): Promise<RemindResult> {
    const ids = [...new Set(studentIds)];
    if (ids.some((id) => !UUID.test(id))) throw Errors.notFound("Student");
    const out = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const today = await schoolToday(tx, schoolId);
      const settings = await tx.feeSettings.findUnique({ where: { schoolId }, select: { reminders: true } });
      const rules = remindersOf(settings?.reminders);
      const rows = await loadDues(tx, schoolId, session, { studentIds: ids }, today);
      if (rows.length !== ids.length) throw Errors.notFound("Student");
      const list: Reminder[] = [];
      const skipped: RemindResult["skipped"] = [];
      for (const r of rows) {
        const x = RecoveryService.due(r, today, rules, true);
        if (x) list.push(x);
        else
          skipped.push({
            student: { id: r.student.id, name: r.student.name },
            reason: r.dues.plan === "published" ? "Nothing is due" : "No fees published for the class",
          });
      }
      const me = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const done = await this.send(tx, schoolId, list, rules, me.name);
      if (done.sent)
        await auditBy(tx, c, {
          action: "fees.remind",
          entity: "school",
          entityId: schoolId,
          after: {
            students: done.sent,
            families: done.families,
            amount: rupees(list.filter((l) => !done.skipped.some((s) => s.student.id === l.studentId)).reduce((s, l) => s + l.amount, 0)),
          },
        });
      return { ...done, skipped: [...skipped, ...done.skipped] };
    });
    await this.deliver(c.who.schoolId, out.queued);
    return { sent: out.sent, families: out.families, skipped: out.skipped };
  }

  /** Every morning: the reminders each school's settings call for (before a due date, then every few days while overdue). */
  async sweep() {
    const schools = await this.report.query<{ school_id: string }>(
      `select distinct p.school_id from fee_plans p join schools s on s.id = p.school_id
        where p.status = 'published' and s.status in ('active', 'trial')`,
    );
    let sent = 0;
    for (const s of schools) {
      try {
        sent += await this.remindSchool(s.school_id);
      } catch (e) {
        this.log.error(`school ${s.school_id}: fee reminders not sent: ${(e as Error).message}`);
      }
    }
    return { schools: schools.length, sent };
  }

  async remindSchool(schoolId: string): Promise<number> {
    const on = await this.db.platform((tx) =>
      tx.school.findUnique({
        where: { id: schoolId },
        select: { customModules: true, plan: { select: { modules: { where: { module: "fee_recovery" }, select: { module: true } } } } },
      }),
    );
    // hand-picked features win over the plan's
    if (!on || !schoolModules(on.customModules, on.plan?.modules.map((m) => m.module) ?? []).includes("fee_recovery")) return 0;
    const out = await this.db.school(schoolId, async (tx) => {
      const session = await currentSession(tx, schoolId);
      const today = await schoolToday(tx, schoolId);
      const settings = await tx.feeSettings.findUnique({ where: { schoolId }, select: { reminders: true } });
      const rules = remindersOf(settings?.reminders);
      const rows = await loadDues(tx, schoolId, session, {}, today);
      const list: Reminder[] = [];
      for (const r of rows) {
        if (r.student.status !== "active") continue;
        const x = RecoveryService.due(r, today, rules, false);
        if (!x) continue;
        // leave out the stages already sent; nothing new, no message
        const sentBefore = await tx.feeReminder.findMany({
          where: { schoolId, studentId: r.student.id, instalmentId: { in: x.rows.map((y) => y.instalmentId!).filter(Boolean) } },
          select: { instalmentId: true, kind: true, stage: true },
        });
        const fresh = x.rows.filter((y) => !sentBefore.some((b) => b.instalmentId === y.instalmentId && b.kind === y.kind && b.stage === y.stage));
        if (fresh.length) list.push({ ...x, rows: fresh });
      }
      return this.send(tx, schoolId, list, rules, null);
    });
    await this.deliver(schoolId, out.queued);
    if (out.sent) this.log.log(`school ${schoolId}: ${out.sent} fee reminders`);
    return out.sent;
  }

  // -------------------------------------------------------------------------
  // Call notes
  // -------------------------------------------------------------------------

  followUp(c: SchoolCtx, studentId: string, b: FollowUpBody): Promise<FollowUpView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if (!UUID.test(studentId)) throw Errors.notFound("Student");
      const st = await tx.student.findFirst({ where: { id: studentId, schoolId }, select: { id: true, name: true } });
      if (!st) throw Errors.notFound("Student");
      const today = await schoolToday(tx, schoolId);
      if (b.promisedOn && (b.promisedOn < today || b.promisedOn > addDays(today, 180)))
        throw Errors.validation("Pick a promised date within the next six months.");
      const me = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const f = await tx.feeFollowUp.create({
        data: { schoolId, studentId: st.id, note: b.note.trim(), promisedOn: dayDate(b.promisedOn ?? null), byName: me.name },
      });
      await auditBy(tx, c, {
        action: "fees.follow_up",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        after: { note: f.note, promisedOn: b.promisedOn ?? null },
      });
      return { id: f.id, note: f.note, promisedOn: isoDay(f.promisedOn), byName: f.byName, createdAt: f.createdAt.toISOString() };
    });
  }
}
