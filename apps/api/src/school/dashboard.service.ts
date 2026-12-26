import { HttpException, Inject, Injectable } from "@nestjs/common";
import type { DashboardAttendance, DashboardDay, DashboardView, Permission } from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import { AttendanceService } from "../attendance/attendance.service";
import { can, scopeOf } from "../auth/access";
import { CalendarService } from "../calendar/calendar.service";
import { dayDate, type SchoolCtx } from "../common/school-ctx";
import { CoverService } from "../cover/cover.service";
import { FeesService } from "../fees/fees.service";
import { RecoveryService } from "../fees/recovery.service";
import { DB, type Db, type Tx } from "../db/db.module";
import { NoticesService } from "../notices/notices.service";
import { RequestsService } from "../requests/requests.service";
import { addDays, loadCalendar, type SchoolCalendar } from "../timetable/calendar";

/** How many school days the attendance bars go back, today included. */
const WEEK = 6;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" });
/** How many school days the fee bars go back, today included. */
const FEE_DAYS = 10;

/**
 * The principal's first screen (docs/simple-panel.md): today's attendance,
 * the fees taken today and this month, the students and staff, who is away,
 * the parents' requests waiting, the latest notices and what is coming up.
 * The numbers come from the same services as the pages behind them, so the
 * dashboard and those pages always agree. Each block is filled only for
 * someone whose role opens that page; the rest are null.
 */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly attendance: AttendanceService,
    private readonly requests: RequestsService,
    private readonly notices: NoticesService,
    private readonly calendar: CalendarService,
    private readonly cover: CoverService,
    private readonly fees: FeesService,
    private readonly recovery: RecoveryService,
  ) {}

  async view(c: SchoolCtx): Promise<DashboardView> {
    const any = (...p: Permission[]) => p.some((x) => can(c.who, x));
    const whole = (p: Permission) => scopeOf(c.who, p) === "all";
    const base = await this.base(c, { students: whole("students.view"), staff: any("staff.view"), fees: any("fees.view"), week: whole("attendance.view") });

    const [today, requests, notices, events, away, receipts, recovery] = await Promise.all([
      any("attendance.view") ? soft(this.attendance.today(c)) : null,
      any("requests.handle") ? soft(this.requests.list(c, { status: "open", limit: 3 })) : null,
      any("notices.send_school") ? soft(this.notices.list(c, { status: "sent", limit: 3 })) : null,
      any("calendar.view", "calendar.manage") ? soft(this.calendar.view(c, { from: base.today, to: addDays(base.today, 21) })) : null,
      any("timetable.substitute") ? soft(this.cover.view(c)) : null,
      base.fees ? soft(this.fees.receipts(c, { status: "paid", limit: 5 })) : null,
      any("recovery.view") ? soft(this.recovery.recovery(c)) : null,
    ]);
    const month = recovery?.trend.find((m) => m.month === base.today.slice(0, 7));

    let attendance: DashboardAttendance | null = null;
    if (today) {
      const t = today.totals;
      // registers to mark: open sections with students, as the attendance page counts them
      const open = today.sections.filter((s) => s.state === "open" && (s.marked || s.counts.total > 0));
      attendance = {
        percent: pct(t.present + t.late, t.present + t.late + t.absent),
        present: t.present,
        absent: t.absent,
        late: t.late,
        leave: t.leave,
        sections: open.length,
        marked: open.filter((s) => s.marked).length,
        waiting: open
          .filter((s) => !s.marked)
          .slice(0, 6)
          .map((s) => ({ id: s.section.id, label: s.section.label, classTeacher: s.classTeacher })),
        week: base.week,
      };
    }

    return {
      today: base.today,
      day: base.day,
      session: base.session,
      attendance,
      fees: base.fees && { ...base.fees, latest: receipts?.items ?? [] },
      recovery: recovery && {
        month: MONTH.format(new Date(`${base.today.slice(0, 7)}-01T00:00:00Z`)),
        monthDue: month?.due ?? 0,
        monthCollected: month?.collected ?? 0,
        expected: recovery.totals.expected,
        collected: recovery.totals.collected,
        outstanding: recovery.totals.outstanding,
        defaulters: recovery.totals.defaulters,
      },
      students: base.students,
      staff: base.staff && { ...base.staff, away: away ? away.away.map((a) => ({ name: a.teacher.name, covered: a.covered, periods: a.total })) : null },
      requests: requests && {
        open: requests.counts.open,
        overdue: requests.counts.overdue,
        latest: requests.items.map((r) => ({
          id: r.id,
          kind: r.kind,
          student: r.student.name,
          section: r.student.section,
          raisedBy: r.raisedBy,
          raisedAt: r.raisedAt,
          details: r.details,
        })),
      },
      notices: notices && {
        scheduled: notices.statusCounts.scheduled ?? 0,
        drafts: notices.statusCounts.draft ?? 0,
        latest: notices.items.map((n) => ({
          id: n.id,
          title: n.title,
          urgent: n.urgent,
          audience: n.audienceLabel,
          sentAt: n.sentAt,
          read: n.counts.read,
          total: n.counts.total,
        })),
      },
      comingUp: events
        ? events.items
            .filter((e) => e.endsOn >= base.today)
            .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
            .slice(0, 8)
            .map((e) => ({ key: e.key, kind: e.kind, title: e.title, startsOn: e.startsOn, endsOn: e.endsOn, appliesTo: e.appliesTo }))
        : null,
    };
  }

  /** What the other services don't already work out: the day, counts, fees and the week's attendance. */
  private base(c: SchoolCtx, want: { students: boolean; staff: boolean; fees: boolean; week: boolean }) {
    const schoolId = c.who.schoolId;
    return this.db.school(
      schoolId,
      async (tx) => {
        const year = await currentSession(tx, schoolId);
        const cal = await loadCalendar(tx, schoolId, year);
        const today = cal.today;
        const monthStart = `${today.slice(0, 8)}01`;
        const classes = await tx.schoolClass.findMany({
          where: { schoolId, sessionId: year.id },
          select: { id: true, _count: { select: { sections: true } } },
        });
        const classIds = classes.map((k) => k.id);

        const [students, newThisMonth, staff, assignments, paidToday, paidMonth, onlineMonth] = await Promise.all([
          want.students ? tx.enrolment.count({ where: { schoolId, sessionId: year.id, student: { status: "active" } } }) : 0,
          want.students
            ? tx.enrolment.count({
                where: { schoolId, sessionId: year.id, student: { status: "active", admissionDate: { gte: dayDate(monthStart)!, lte: dayDate(today)! } } },
              })
            : 0,
          want.staff
            ? tx.membership.findMany({
                where: { schoolId, status: "active", role: { audience: "staff" } },
                select: { id: true, role: { select: { key: true } } },
              })
            : [],
          want.staff
            ? tx.teacherAssignment.findMany({
                where: { schoolId, section: { class: { sessionId: year.id } } },
                select: { membershipId: true },
                distinct: ["membershipId"],
              })
            : [],
          want.fees ? tx.feeReceipt.aggregate({ where: { schoolId, status: "paid", paidOn: dayDate(today)! }, _sum: { amount: true }, _count: true }) : null,
          want.fees
            ? tx.feeReceipt.aggregate({
                where: { schoolId, status: "paid", paidOn: { gte: dayDate(monthStart)!, lte: dayDate(today)! } },
                _sum: { amount: true },
              })
            : null,
          want.fees
            ? tx.feeReceipt.aggregate({
                where: { schoolId, status: "paid", mode: "online", paidOn: { gte: dayDate(monthStart)!, lte: dayDate(today)! } },
                _sum: { amount: true },
              })
            : null,
        ]);

        const teaching = new Set(assignments.map((a) => a.membershipId));
        const feeDays = want.fees ? await this.feeDays(tx, schoolId, cal, classIds) : [];
        return {
          today,
          session: { id: year.id, name: year.name },
          day: dayOf(cal, classIds, today),
          week: want.week ? await this.week(tx, schoolId, cal, classIds) : [],
          students: want.students
            ? { total: students, newThisMonth, classes: classes.length, sections: classes.reduce((n, k) => n + k._count.sections, 0) }
            : null,
          staff: want.staff ? { total: staff.length, teachers: staff.filter((m) => m.role.key === "teacher" || teaching.has(m.id)).length } : null,
          fees:
            paidToday && paidMonth && onlineMonth
              ? {
                  today: paidToday._sum.amount ?? 0,
                  receiptsToday: paidToday._count,
                  month: paidMonth._sum.amount ?? 0,
                  onlineMonth: onlineMonth._sum.amount ?? 0,
                  days: feeDays,
                  latest: [],
                }
              : null,
        };
      },
      { userId: c.who.userId },
    );
  }

  /** The last school days up to today and the rupees received on each (cancelled receipts left out). */
  private async feeDays(tx: Tx, schoolId: string, cal: SchoolCalendar, classIds: string[]) {
    const days: string[] = [];
    for (let d = cal.today, back = 0; days.length < FEE_DAYS && back < 40; d = addDays(d, -1), back++) {
      if (d === cal.today || classIds.some((k) => cal.state(k, d).state === "open")) days.unshift(d);
    }
    const rows = await tx.feeReceipt.groupBy({
      by: ["paidOn"],
      where: { schoolId, status: "paid", paidOn: { gte: dayDate(days[0])!, lte: dayDate(cal.today)! } },
      _sum: { amount: true },
    });
    const by = new Map(rows.map((r) => [r.paidOn.toISOString().slice(0, 10), r._sum.amount ?? 0]));
    return days.map((date) => ({ date, amount: by.get(date) ?? 0 }));
  }

  /** The last few school days up to today: of the students in the registers marked, how many came (late counts as came, leave is left out). */
  private async week(tx: Tx, schoolId: string, cal: SchoolCalendar, classIds: string[]) {
    const days: string[] = [];
    for (let d = cal.today, back = 0; days.length < WEEK && back < 28; d = addDays(d, -1), back++) {
      if (classIds.some((k) => cal.state(k, d).state === "open")) days.unshift(d);
    }
    if (days.length === 0) return [];
    const sectionIds = (await tx.section.findMany({ where: { schoolId, classId: { in: classIds } }, select: { id: true } })).map((x) => x.id);
    const rows = await tx.attendanceRecord.groupBy({
      by: ["date", "status"],
      where: { schoolId, date: { gte: dayDate(days[0])!, lte: dayDate(days[days.length - 1])! }, sectionId: { in: sectionIds } },
      _count: { _all: true },
    });
    return days.map((date) => {
      const on = rows.filter((r) => r.date.toISOString().slice(0, 10) === date);
      const n = (s: string) => on.find((r) => r.status === s)?._count._all ?? 0;
      return { date, percent: pct(n("present") + n("late"), n("present") + n("late") + n("absent")) };
    });
  }
}

/** Today for the school as a whole: a school day if any class is open; otherwise why not. */
function dayOf(cal: SchoolCalendar, classIds: string[], today: string): DashboardDay {
  if (classIds.length === 0) return { kind: "school", reason: null };
  const states = classIds.map((k) => cal.state(k, today));
  if (states.some((s) => s.state === "open")) return { kind: "school", reason: null };
  const first = states.find((s) => s.state === "holiday") ?? states.find((s) => s.state === "off") ?? states[0];
  return { kind: first.state === "holiday" ? "holiday" : first.state === "off" ? "off" : "outside", reason: first.reason };
}

/** A block this person's scope doesn't open (a 403 or 404 from the service behind it) is left out, not an error. */
async function soft<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof HttpException && [403, 404].includes(e.getStatus())) return null;
    throw e;
  }
}
