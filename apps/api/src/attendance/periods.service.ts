import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  ABSENCE_ALERT_GRACE_MIN,
  ATTENDANCE_LABEL,
  type AttendanceStatus,
  type PeriodRoll,
  type PeriodRollStudent,
  type PeriodSlot,
  SavePeriodRoll,
  type SectionPeriods,
  clock,
  periodList,
  sectionLabel,
  toHhmm,
  todayIn,
} from "@erp/contracts";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { NotifyService } from "../notify/notify.service";
import { type SchoolCalendar, type Session, loadCalendar } from "../timetable/calendar";
import { AttendanceService, type SectionInfo, dayCounts, firstName, shortDay, tally } from "./attendance.service";
import { type DaySlot, sectionSlotsOn, takerOf } from "./periods";

type Ctx = { session: Session; cal: SchoolCalendar; s: SectionInfo; slots: DaySlot[] };

/**
 * Attendance every period, for the classes the school chooses (the design's
 * "period-wise attendance can be added later"). The morning register stays
 * the day's attendance. Each period's teacher (or the colleague covering it)
 * takes a roll call that starts from the morning register; a child who was
 * there in the morning but not in a period is "missed", and the parents hear
 * of it a few minutes later, once. The same day the roll can be changed by
 * whoever takes it; after that only "Correct past days" can, and every
 * correction is in the audit log.
 */
@Injectable()
export class PeriodsService implements OnModuleInit {
  private readonly log = new Logger("Periods");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly attendance: AttendanceService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    this.attendance.alsoEveryMinute(() => this.sendAlerts());
  }

  // -------------------------------------------------------------------------
  // Who may see and take which rolls
  // -------------------------------------------------------------------------

  /** Today: the colleague covering the period, else its teacher; and anyone who marks every class. */
  private mayTake(c: SchoolCtx, ctx: Ctx, slot: DaySlot, date: string) {
    if (ctx.cal.state(ctx.s.classId, date).state !== "open") return false;
    if (date !== ctx.cal.today) return can(c.who, "attendance.edit_past");
    const scope = scopeOf(c.who, "attendance.mark");
    return scope === "all" || can(c.who, "attendance.edit_past") || (!!scope && takerOf(slot) === c.who.membershipId);
  }

  /**
   * A section's day as rolls see it. Those who may read the section's
   * register may read it; a teacher who takes one of its periods today may
   * read that period too.
   */
  private async load(tx: Tx, c: SchoolCtx, sectionId: string, date: string, periodNo?: number): Promise<Ctx> {
    this.attendance.checkDate(date);
    if (!UUID.test(sectionId)) throw Errors.notFound("Section");
    const session = await currentSession(tx, c.who.schoolId);
    const cal = await loadCalendar(tx, c.who.schoolId, session);
    let s: SectionInfo;
    try {
      s = await this.attendance.section(tx, c, session, sectionId);
    } catch (e) {
      // not one of their sections: still theirs to read if they take this period today
      if (periodNo === undefined || date !== cal.today) throw e;
      const row = await tx.section.findFirst({
        where: { id: sectionId, schoolId: c.who.schoolId, class: { sessionId: session.id } },
        include: { class: { select: { name: true, periodAttendance: true } } },
      });
      if (!row) throw e;
      const slot = (await sectionSlotsOn(tx, c.who.schoolId, cal, row, date)).find((x) => x.periodNo === periodNo);
      if (!slot || takerOf(slot) !== c.who.membershipId) throw e;
      s = {
        id: row.id,
        classId: row.classId,
        label: sectionLabel(row.class.name, row.name),
        classTeacher: null,
        classTeacherIds: [],
        coverIds: [],
        periodAttendance: row.class.periodAttendance,
      };
    }
    if (!s.periodAttendance) {
      const k = await tx.schoolClass.findUniqueOrThrow({ where: { id: s.classId }, select: { name: true } });
      throw Errors.conflict(
        "PERIODS_OFF",
        `${s.label} takes attendance once a day. Turn on attendance every period for ${k.name} in Classes & sections first.`,
      );
    }
    const slots = await sectionSlotsOn(tx, c.who.schoolId, cal, s, date);
    return { session, cal, s, slots };
  }

  private slotOf(ctx: Ctx, periodNo: number) {
    const slot = ctx.slots.find((x) => x.periodNo === periodNo);
    if (!slot) throw Errors.notFound(`Period ${periodNo} in ${ctx.s.label}'s timetable for that day`);
    return slot;
  }

  // -------------------------------------------------------------------------
  // One period's roll
  // -------------------------------------------------------------------------

  roll(c: SchoolCtx, sectionId: string, date: string, periodNo: number): Promise<PeriodRoll> {
    return this.attendance.run(c, async (tx) => {
      const ctx = await this.load(tx, c, sectionId, date, periodNo);
      return this.rollIn(tx, c, ctx, date, this.slotOf(ctx, periodNo));
    });
  }

  private async rollIn(tx: Tx, c: SchoolCtx, ctx: Ctx, date: string, slot: DaySlot): Promise<PeriodRoll> {
    const schoolId = c.who.schoolId;
    const on = dayDate(date)!;
    const { state, reason } = ctx.cal.state(ctx.s.classId, date);
    const [roll, day] = await Promise.all([
      tx.periodRoll.findUnique({
        where: { schoolId_sectionId_date_periodNo: { schoolId, sectionId: ctx.s.id, date: on, periodNo: slot.periodNo } },
        include: { marks: true },
      }),
      tx.attendanceDay.findUnique({ where: { schoolId_sectionId_date: { schoolId, sectionId: ctx.s.id, date: on } }, include: { records: true } }),
    ]);
    const morning = new Map((day?.records ?? []).map((r) => [r.studentId, r.status]));
    const markOf = new Map((roll?.marks ?? []).map((m) => [m.studentId, m]));
    const pupils = await this.attendance.pupils(tx, schoolId, ctx.session.id, ctx.s.id, date, [...new Set([...markOf.keys(), ...morning.keys()])]);
    const leaves = new Set(
      (
        await tx.attendanceLeave.findMany({
          where: { schoolId, studentId: { in: pupils.map((p) => p.id) }, fromDate: { lte: on }, toDate: { gte: on } },
          select: { studentId: true },
        })
      ).map((l) => l.studentId),
    );
    const students = await Promise.all(
      pupils.map(async (p): Promise<PeriodRollStudent> => {
        const m = morning.get(p.id) ?? null;
        const start: AttendanceStatus = m === "absent" ? "absent" : m === "leave" || (!m && leaves.has(p.id)) ? "leave" : "present";
        const mark = markOf.get(p.id);
        return {
          studentId: p.id,
          name: p.name,
          rollNo: p.rollNo,
          admissionNo: p.admissionNo,
          photoUrl: await this.attendance.photoUrl(p.photoKey),
          morning: m,
          status: roll ? (mark?.status ?? "present") : null,
          start,
          alerted: !!mark?.alertedAt && mark.status === "absent",
        };
      }),
    );
    const canTake = this.mayTake(c, ctx, slot, date);
    return {
      section: { id: ctx.s.id, label: ctx.s.label },
      date,
      today: ctx.cal.today,
      state,
      reason,
      period: this.slotView(slot, roll, canTake, students.length, tally(students.map((x) => x.start))),
      correcting: canTake && date < ctx.cal.today,
      registerMarked: !!day,
      students,
    };
  }

  private slotView(
    slot: DaySlot,
    roll: { present: number; absent: number; late: number; leave: number; takenByName: string | null; takenAt: Date; changedAt: Date | null } | null,
    canTake: boolean,
    size: number,
    start?: ReturnType<typeof tally>,
  ): PeriodSlot {
    return {
      periodNo: slot.periodNo,
      starts: slot.starts,
      ends: slot.ends,
      subject: slot.subject,
      teacher: slot.teacher,
      cover: slot.cover,
      taken: roll ? { by: roll.takenByName, at: roll.takenAt.toISOString(), changedAt: roll.changedAt?.toISOString() ?? null } : null,
      counts: roll ? dayCounts(roll) : (start ?? { present: size, absent: 0, late: 0, leave: 0, total: size }),
      canTake,
    };
  }

  /**
   * Save a period's roll: the students listed were absent, late or on leave
   * for the period, and everyone else on the roll was there.
   */
  save(c: SchoolCtx, sectionId: string, date: string, periodNo: number, input: z.output<typeof SavePeriodRoll>): Promise<PeriodRoll> {
    let corrections: string[][] = [];
    return this.attendance
      .run(c, async (tx) => {
        const schoolId = c.who.schoolId;
        const ctx = await this.load(tx, c, sectionId, date, periodNo);
        const slot = this.slotOf(ctx, periodNo);
        const { state, reason } = ctx.cal.state(ctx.s.classId, date);
        if (state !== "open") throw Errors.conflict("DAY_CLOSED", `Attendance can't be taken on this day: ${reason}.`);
        const past = date < ctx.cal.today;
        if (past && !can(c.who, "attendance.edit_past")) throw Errors.forbidden("correct a past day's attendance");
        if (!past && !this.mayTake(c, ctx, slot, date))
          throw Errors.forbidden(`take the roll for period ${periodNo} in ${ctx.s.label} (only the teacher taking it today can)`);

        const want = new Map<string, AttendanceStatus>();
        for (const m of input.marks) {
          if (want.has(m.studentId)) throw Errors.validation("Mark each student once.");
          want.set(m.studentId, m.status);
        }
        const on = dayDate(date)!;
        const user = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
        const key = { schoolId_sectionId_date_periodNo: { schoolId, sectionId: ctx.s.id, date: on, periodNo } };
        let roll = await tx.periodRoll.findUnique({ where: key });
        const fresh = !roll;
        roll ??= await tx.periodRoll.create({
          data: { schoolId, sectionId: ctx.s.id, date: on, periodNo, subject: slot.subject, takenBy: c.who.userId, takenByName: user.name },
        });
        // two people saving the same roll at once: the second waits here and then sees the first's marks
        await tx.$queryRaw`select id from period_rolls where id = ${roll.id}::uuid and school_id = ${schoolId}::uuid for update`;
        const existing = new Map((await tx.periodMark.findMany({ where: { schoolId, rollId: roll.id } })).map((m) => [m.studentId, m]));
        const morning = await tx.attendanceRecord.findMany({ where: { schoolId, sectionId: ctx.s.id, date: on }, select: { studentId: true } });
        const pupils = await this.attendance.pupils(tx, schoolId, ctx.session.id, ctx.s.id, date, [
          ...new Set([...existing.keys(), ...morning.map((r) => r.studentId)]),
        ]);
        const onRoll = new Set(pupils.map((p) => p.id));
        for (const id of want.keys()) if (!onRoll.has(id)) throw Errors.validation(`A student marked isn't on ${ctx.s.label}'s roll for this day.`);

        const now = new Date();
        const before: Record<string, string> = {};
        const after: Record<string, string> = {};
        const takenBack: { id: string; name: string; status: AttendanceStatus }[] = [];
        const final: AttendanceStatus[] = [];
        for (const p of pupils) {
          const w = want.get(p.id) ?? "present";
          final.push(w);
          const m = existing.get(p.id);
          const was: AttendanceStatus = m?.status ?? "present";
          if (was === w) continue;
          if (!fresh) {
            before[`${p.name} (${p.admissionNo})`] = ATTENDANCE_LABEL[was];
            after[`${p.name} (${p.admissionNo})`] = ATTENDANCE_LABEL[w];
          }
          if (m?.status === "absent" && m.alertedAt && !past) takenBack.push({ id: p.id, name: p.name, status: w });
          if (w === "present") await tx.periodMark.delete({ where: { id: m!.id } });
          else if (m) await tx.periodMark.update({ where: { id: m.id }, data: { status: w, markedAt: now, alertedAt: null } });
          else await tx.periodMark.create({ data: { schoolId, rollId: roll.id, studentId: p.id, date: on, periodNo, status: w, markedAt: now } });
        }
        const counts = tally(final);
        const changed = Object.keys(after).length > 0;
        await tx.periodRoll.update({
          where: { id: roll.id },
          data: {
            present: counts.present,
            absent: counts.absent,
            late: counts.late,
            leave: counts.leave,
            ...(!fresh && changed ? { changedAt: now } : {}),
          },
        });
        if (past && (fresh || changed)) {
          await auditBy(tx, c, {
            action: "attendance.period_correct",
            entity: "period_roll",
            entityId: roll.id,
            subject: `${ctx.s.label}, period ${periodNo}, ${shortDay(date)}`,
            before: fresh ? { roll: "Not taken" } : before,
            after: fresh ? { present: counts.present, absent: counts.absent, late: counts.late, leave: counts.leave } : after,
          });
        }
        if (takenBack.length) corrections = await this.correctionsIn(tx, schoolId, ctx.s, slot, takenBack);
        return this.rollIn(tx, c, ctx, date, slot);
      })
      .then(async (view) => {
        for (const ids of corrections) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: ids, kind: "attendance" });
        return view;
      });
  }

  /** "In the period after all": to the parents already told, in the app. */
  private async correctionsIn(tx: Tx, schoolId: string, s: SectionInfo, slot: DaySlot, list: { id: string; name: string; status: AttendanceStatus }[]) {
    const parents = await this.attendance.parentsOf(
      tx,
      schoolId,
      list.map((x) => x.id),
    );
    const out: string[][] = [];
    for (const x of list) {
      const to = parents.get(x.id) ?? [];
      if (!to.length) continue;
      const what = slot.subject ? `period ${slot.periodNo} (${slot.subject})` : `period ${slot.periodNo}`;
      out.push(
        await this.notify.inbox(
          tx,
          schoolId,
          to.map((userId) => ({
            userId,
            category: "attendance",
            title: `${firstName(x.name)} was in ${what} after all`,
            body: `${x.name} (${s.label}) is now marked ${ATTENDANCE_LABEL[x.status].toLowerCase()} for ${what} today. Please ignore the earlier message.`,
            data: { studentId: x.id, kind: "period_withdrawn" },
          })),
        ),
      );
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // A section's day, period by period
  // -------------------------------------------------------------------------

  day(c: SchoolCtx, sectionId: string, date: string): Promise<SectionPeriods> {
    return this.attendance.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const ctx = await this.load(tx, c, sectionId, date);
      const on = dayDate(date)!;
      const { state, reason } = ctx.cal.state(ctx.s.classId, date);
      const [rolls, day] = await Promise.all([
        tx.periodRoll.findMany({ where: { schoolId, sectionId: ctx.s.id, date: on }, include: { marks: true } }),
        tx.attendanceDay.findUnique({ where: { schoolId_sectionId_date: { schoolId, sectionId: ctx.s.id, date: on } }, include: { records: true } }),
      ]);
      const morning = new Map((day?.records ?? []).map((r) => [r.studentId, r.status]));
      const rollOf = new Map(rolls.map((r) => [r.periodNo, r]));
      const marked = [...new Set([...morning.keys(), ...rolls.flatMap((r) => r.marks.map((m) => m.studentId))])];
      const pupils = await this.attendance.pupils(tx, schoolId, ctx.session.id, ctx.s.id, date, marked);
      return {
        section: { id: ctx.s.id, label: ctx.s.label },
        date,
        today: ctx.cal.today,
        state,
        reason,
        periods: ctx.slots.map((slot) => this.slotView(slot, rollOf.get(slot.periodNo) ?? null, this.mayTake(c, ctx, slot, date), pupils.length)),
        students: pupils.map((p) => {
          const m = morning.get(p.id) ?? null;
          const periods = ctx.slots.map((slot) => {
            const r = rollOf.get(slot.periodNo);
            return r ? (r.marks.find((x) => x.studentId === p.id)?.status ?? "present") : null;
          });
          return {
            studentId: p.id,
            name: p.name,
            rollNo: p.rollNo,
            morning: m,
            periods,
            missed: m === "present" || m === "late" ? periods.filter((x) => x === "absent").length : 0,
          };
        }),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Missed-period alerts
  // -------------------------------------------------------------------------

  /** The sweep: schools with a period missed (after the morning register) a few minutes ago that no one has been told of. */
  async sendAlerts(): Promise<number> {
    const due = await this.report.query<{ school_id: string }>(
      `select distinct m.school_id from period_marks m
         join attendance_records r on r.school_id = m.school_id and r.student_id = m.student_id and r.date = m.date
        where m.status = 'absent' and m.alerted_at is null and m.date >= current_date - 1
          and m.marked_at < now() - make_interval(mins => $1) and r.status in ('present', 'late')`,
      [ABSENCE_ALERT_GRACE_MIN],
    );
    let sent = 0;
    for (const row of due) {
      try {
        sent += await this.alertSchool(row.school_id);
      } catch (e) {
        this.log.error(`school ${row.school_id}: missed-period alerts not sent: ${(e as Error).message}`);
      }
    }
    return sent;
  }

  /** Tell the parents, once, of each period a child missed today after the morning register; one message per child per sweep. */
  async alertSchool(schoolId: string): Promise<number> {
    const jobs: string[][] = [];
    await this.db.school(schoolId, async (tx) => {
      const sc = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, status: true } });
      if (sc.status === "suspended" || sc.status === "archived") return;
      const today = todayIn(sc.timezone);
      const claimed = await tx.$queryRaw<{ student_id: string; roll_id: string; period_no: number }[]>`
        update period_marks m set alerted_at = now()
          from attendance_records r
         where m.school_id = ${schoolId}::uuid and m.date = ${today}::date and m.status = 'absent' and m.alerted_at is null
           and m.marked_at < now() - make_interval(mins => ${ABSENCE_ALERT_GRACE_MIN}::int)
           and r.school_id = m.school_id and r.student_id = m.student_id and r.date = m.date and r.status in ('present', 'late')
        returning m.student_id, m.roll_id, m.period_no`;
      if (!claimed.length) return;
      const ids = [...new Set(claimed.map((r) => r.student_id))];
      const [students, rolls, parents, cal] = await Promise.all([
        tx.student.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true } }),
        tx.periodRoll.findMany({
          where: { schoolId, id: { in: [...new Set(claimed.map((r) => r.roll_id))] } },
          select: { id: true, subject: true, section: { select: { name: true, classId: true, class: { select: { name: true } } } } },
        }),
        this.attendance.parentsOf(tx, schoolId, ids),
        loadCalendar(tx, schoolId),
      ]);
      const rollOf = new Map(rolls.map((r) => [r.id, r]));
      for (const st of students) {
        const to = parents.get(st.id) ?? [];
        const mine = claimed.filter((r) => r.student_id === st.id).sort((a, b) => a.period_no - b.period_no);
        if (!to.length || !mine.length) continue;
        const first = rollOf.get(mine[0]!.roll_id)!;
        const label = sectionLabel(first.section.class.name, first.section.name);
        const times = cal.wingOf(first.section.classId)?.times;
        const parts = mine.map((r) => {
          const subject = rollOf.get(r.roll_id)?.subject;
          const t = times?.get(r.period_no);
          const at = t ? clock(toHhmm(t.start)) : null;
          return [subject, at].filter(Boolean).join(" at ");
        });
        const detail = mine.length === 1 ? (parts[0] ?? "") : parts.filter(Boolean).join(", ");
        const where = periodList(mine.map((r) => r.period_no));
        jobs.push(
          await this.notify.inbox(
            tx,
            schoolId,
            to.map((userId) => ({
              userId,
              category: "attendance",
              title: mine.length === 1 ? `${firstName(st.name)} missed a period today` : `${firstName(st.name)} missed ${mine.length} periods today`,
              body: detail
                ? `${st.name} (${label}) was at school this morning but wasn't in ${where} (${detail}) today, ${shortDay(today)}. If you didn't know, please call the school.`
                : `${st.name} (${label}) was at school this morning but wasn't in ${where} today, ${shortDay(today)}. If you didn't know, please call the school.`,
              data: { studentId: st.id, date: today, kind: "period" },
            })),
          ),
        );
      }
    });
    for (const ids of jobs) await this.notify.queue({ schoolId, notificationIds: ids, kind: "attendance" });
    if (jobs.length) this.log.log(`school ${schoolId}: ${jobs.length} missed-period alert(s) sent`);
    return jobs.length;
  }
}
