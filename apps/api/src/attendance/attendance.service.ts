import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  ABSENCE_ALERT_GRACE_MIN,
  ATTENDANCE_LABEL,
  ATTENDANCE_LETTER,
  ATTENDANCE_SHORT_OF,
  type Absentee,
  type AttendanceReport,
  type AttendanceStatus,
  type AttendanceToday,
  type Counts,
  IsoDate,
  Month,
  type MonthDay,
  type MonthStudent,
  type MyAttendance,
  type Register,
  type RegisterStudent,
  type ReportSection,
  SaveRegister,
  type SectionDay,
  type SectionMonth,
  attendancePercent,
  sectionLabel,
  todayIn,
} from "@erp/contracts";
import type { z } from "zod";
import { assignedSectionIds, currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { FILE_STORE, type FileStore } from "../files/store";
import { processor } from "../jobs/processors";
import { NotifyService } from "../notify/notify.service";
import { listWorkbook } from "../people/excel";
import { registersCovered } from "../cover/cover.service";
import { type SchoolCalendar, type Session, addDays, loadCalendar } from "../timetable/calendar";
import { familyYear } from "../timetable/family";
import { missedByDay, missedOn, sectionSlotsOn } from "./periods";

/** Every minute: tell parents of absences that have settled for a few minutes. */
export const ABSENCE_ALERTS_JOB = "attendance-alerts";

/** coverIds: who marks it today for an absent class teacher; periodAttendance: the class also takes every period */
export type SectionInfo = {
  id: string;
  classId: string;
  label: string;
  classTeacher: string | null;
  classTeacherIds: string[];
  coverIds: string[];
  periodAttendance: boolean;
};
export type Pupil = { id: string; name: string; admissionNo: string; rollNo: number | null; photoKey: string | null };
type Mark = { status: AttendanceStatus; note: string | null };

export const zero = (): Counts => ({ present: 0, absent: 0, late: 0, leave: 0, total: 0 });
export const tally = (statuses: Iterable<AttendanceStatus>): Counts => {
  const c = zero();
  for (const s of statuses) {
    c[s] += 1;
    c.total += 1;
  }
  return c;
};
export const dayCounts = (d: { present: number; absent: number; late: number; leave: number }): Counts => ({
  present: d.present,
  absent: d.absent,
  late: d.late,
  leave: d.leave,
  total: d.present + d.absent + d.late + d.leave,
});
const byRoll = (a: Pupil, b: Pupil) => (a.rollNo ?? 1e9) - (b.rollNo ?? 1e9) || a.name.localeCompare(b.name);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
/** "Wed, 16 Dec" */
export const shortDay = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const lastOfMonth = (month: string) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};

/**
 * Daily attendance (Module 7). A register starts with everyone present; the
 * class teacher marks the few who aren't. The same day it can be changed by
 * whoever may mark it; after that only "Correct past days" can, and every
 * correction is in the audit log. Parents hear of an absence a few minutes
 * after it is marked (if it is still an absence then), and hear again if it
 * is taken back the same day.
 */
@Injectable()
export class AttendanceService implements OnModuleInit {
  private readonly log = new Logger("Attendance");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly notify: NotifyService,
  ) {}

  /** Other alerts that go out on the same minute's sweep (missed periods). */
  private readonly sweeps: (() => Promise<number>)[] = [];

  onModuleInit() {
    processor("platform", ABSENCE_ALERTS_JOB, () => this.sendAlerts());
  }

  alsoEveryMinute(fn: () => Promise<number>) {
    this.sweeps.push(fn);
  }

  run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  // -------------------------------------------------------------------------
  // Who may see and mark which registers
  // -------------------------------------------------------------------------

  async schoolToday(tx: Tx, schoolId: string) {
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
    return todayIn(school.timezone);
  }

  /** null: every section; otherwise the sections this member teaches, and any register they mark today as cover. */
  async readable(tx: Tx, c: SchoolCtx): Promise<string[] | null> {
    if (scopeOf(c.who, "attendance.view") === "all" || scopeOf(c.who, "attendance.mark") === "all" || can(c.who, "attendance.edit_past")) return null;
    const [taught, covered] = await Promise.all([
      assignedSectionIds(tx, c.who.schoolId, c.who.membershipId),
      registersCovered(tx, c.who.schoolId, c.who.membershipId, await this.schoolToday(tx, c.who.schoolId)),
    ]);
    return [...new Set([...taught, ...covered])];
  }

  /** Today's register: anyone who marks every class, this section's class teacher, or the colleague covering for them today. */
  private marksToday(c: SchoolCtx, s: SectionInfo) {
    const scope = scopeOf(c.who, "attendance.mark");
    return (
      scope === "all" ||
      (scope === "assigned" && s.classTeacherIds.includes(c.who.membershipId)) ||
      s.coverIds.includes(c.who.membershipId) ||
      can(c.who, "attendance.edit_past")
    );
  }

  private mayEdit(c: SchoolCtx, s: SectionInfo, cal: SchoolCalendar, date: string) {
    if (cal.state(s.classId, date).state !== "open") return false;
    return date === cal.today ? this.marksToday(c, s) : can(c.who, "attendance.edit_past");
  }

  async section(tx: Tx, c: SchoolCtx, session: Session, id: string): Promise<SectionInfo> {
    if (!UUID.test(id)) throw Errors.notFound("Section");
    const today = await this.schoolToday(tx, c.who.schoolId);
    const s = await tx.section.findFirst({
      where: { id, schoolId: c.who.schoolId, class: { sessionId: session.id } },
      include: {
        class: { select: { name: true, periodAttendance: true } },
        assignments: { where: { kind: "class_teacher" }, include: { membership: { select: { id: true, user: { select: { name: true } } } } } },
        covers: { where: { periodNo: 0, date: dayDate(today)! }, select: { coverId: true } },
      },
    });
    const allowed = await this.readable(tx, c);
    if (!s || (allowed && !allowed.includes(s.id))) throw Errors.notFound("Section");
    return {
      id: s.id,
      classId: s.classId,
      label: sectionLabel(s.class.name, s.name),
      classTeacher: s.assignments[0]?.membership.user.name ?? null,
      classTeacherIds: s.assignments.map((a) => a.membership.id),
      coverIds: s.covers.map((x) => x.coverId),
      periodAttendance: s.class.periodAttendance,
    };
  }

  /**
   * Who is on a section's register on a day: this year's students of the
   * section who had joined by then, and anyone already marked in it that day
   * (a student who has since moved section or left).
   */
  async pupils(tx: Tx, schoolId: string, sessionId: string, sectionId: string, date: string, marked: string[]): Promise<Pupil[]> {
    const on = dayDate(date)!;
    const enrolled = await tx.enrolment.findMany({
      where: {
        schoolId,
        sessionId,
        sectionId,
        status: { not: "left" },
        student: { status: "active", OR: [{ admissionDate: null }, { admissionDate: { lte: on } }] },
      },
      select: { rollNo: true, student: { select: { id: true, name: true, admissionNo: true, photo: { select: { key: true } } } } },
    });
    const out: Pupil[] = enrolled.map((e) => ({
      id: e.student.id,
      name: e.student.name,
      admissionNo: e.student.admissionNo,
      rollNo: e.rollNo,
      photoKey: e.student.photo?.key ?? null,
    }));
    const missing = marked.filter((id) => !out.some((p) => p.id === id));
    if (missing.length) {
      const others = await tx.student.findMany({
        where: { schoolId, id: { in: missing } },
        select: { id: true, name: true, admissionNo: true, photo: { select: { key: true } } },
      });
      out.push(...others.map((s) => ({ id: s.id, name: s.name, admissionNo: s.admissionNo, rollNo: null, photoKey: s.photo?.key ?? null })));
    }
    return out.sort(byRoll);
  }

  photoUrl(key: string | null) {
    return key ? this.store.signDownload(key, { inline: true, expiresInSec: 15 * 60 }) : Promise.resolve(null);
  }

  checkDate(date: string) {
    if (!IsoDate.safeParse(date).success) throw Errors.validation("Use a date like 2026-12-16.");
  }

  // -------------------------------------------------------------------------
  // A section's register for a day
  // -------------------------------------------------------------------------

  register(c: SchoolCtx, sectionId: string, date: string): Promise<Register> {
    this.checkDate(date);
    return this.run(c, async (tx) => {
      const session = await currentSession(tx, c.who.schoolId);
      const s = await this.section(tx, c, session, sectionId);
      return this.registerIn(tx, c, session, s, date);
    });
  }

  private async registerIn(tx: Tx, c: SchoolCtx, session: Session, s: SectionInfo, date: string): Promise<Register> {
    const schoolId = c.who.schoolId;
    const cal = await loadCalendar(tx, schoolId, session);
    const { state, reason } = cal.state(s.classId, date);
    const day = await tx.attendanceDay.findUnique({
      where: { schoolId_sectionId_date: { schoolId, sectionId: s.id, date: dayDate(date)! } },
      include: { records: true },
    });
    const rec = new Map((day?.records ?? []).map((r) => [r.studentId, r]));
    const pupils = await this.pupils(tx, schoolId, session.id, s.id, date, [...rec.keys()]);
    const canEdit = this.mayEdit(c, s, cal, date);
    const on = dayDate(date)!;
    const leaves = await tx.attendanceLeave.findMany({
      where: { schoolId, studentId: { in: pupils.map((p) => p.id) }, fromDate: { lte: on }, toDate: { gte: on } },
      select: { studentId: true, reason: true },
    });
    const leaveOf = new Map(leaves.map((l) => [l.studentId, l]));
    return {
      section: { id: s.id, label: s.label, classTeacher: s.classTeacher, periodAttendance: s.periodAttendance },
      date,
      today: cal.today,
      state,
      reason,
      canEdit,
      correcting: canEdit && date < cal.today,
      marked: day ? { by: day.markedByName, at: day.markedAt.toISOString(), changedAt: day.changedAt?.toISOString() ?? null } : null,
      counts: day ? dayCounts(day) : { ...zero(), total: pupils.length },
      students: await Promise.all(
        pupils.map(async (p): Promise<RegisterStudent> => {
          const r = rec.get(p.id);
          return {
            studentId: p.id,
            name: p.name,
            rollNo: p.rollNo,
            admissionNo: p.admissionNo,
            photoUrl: await this.photoUrl(p.photoKey),
            status: r?.status ?? null,
            note: r?.note ?? null,
            alerted: !!r?.alertedAt && r.status === "absent",
            onLeave: leaveOf.has(p.id) ? { reason: leaveOf.get(p.id)!.reason } : null,
          };
        }),
      ),
    };
  }

  /**
   * Save a register: the students listed are absent, late or on leave, and
   * everyone else on it is present. Saving again replaces the day's marks.
   */
  save(c: SchoolCtx, sectionId: string, date: string, input: z.output<typeof SaveRegister>): Promise<Register> {
    this.checkDate(date);
    let corrections: { ids: string[] }[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const s = await this.section(tx, c, session, sectionId);
      const cal = await loadCalendar(tx, schoolId, session);
      const { state, reason } = cal.state(s.classId, date);
      if (state !== "open") throw Errors.conflict("DAY_CLOSED", `Attendance can't be marked on this day: ${reason}.`);
      const past = date < cal.today;
      if (past && !can(c.who, "attendance.edit_past")) throw Errors.forbidden("correct a past day's attendance");
      if (!past && !this.marksToday(c, s)) throw Errors.forbidden(`mark ${s.label}'s attendance (only its class teacher can)`);

      const want = new Map<string, Mark>();
      for (const m of input.marks) {
        if (want.has(m.studentId)) throw Errors.validation("Mark each student once.");
        want.set(m.studentId, { status: m.status, note: m.note?.trim() || null });
      }

      const on = dayDate(date)!;
      const user = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      let day = await tx.attendanceDay.findUnique({ where: { schoolId_sectionId_date: { schoolId, sectionId: s.id, date: on } } });
      const fresh = !day;
      day ??= await tx.attendanceDay.create({ data: { schoolId, sectionId: s.id, date: on, markedBy: c.who.userId, markedByName: user.name } });
      // two people saving the same register at once: the second waits here and then sees the first's marks
      await tx.$queryRaw`select id from attendance_days where id = ${day.id}::uuid and school_id = ${schoolId}::uuid for update`;
      const existing = new Map((await tx.attendanceRecord.findMany({ where: { schoolId, dayId: day.id } })).map((r) => [r.studentId, r]));
      const pupils = await this.pupils(tx, schoolId, session.id, s.id, date, [...existing.keys()]);
      const onRegister = new Set(pupils.map((p) => p.id));
      for (const id of want.keys()) if (!onRegister.has(id)) throw Errors.validation(`A student marked isn't on ${s.label}'s register for this day.`);

      const now = new Date();
      const before: Record<string, string> = {};
      const after: Record<string, string> = {};
      const takenBack: { pupil: Pupil; status: AttendanceStatus }[] = [];
      const final: AttendanceStatus[] = [];
      for (const p of pupils) {
        const w = want.get(p.id) ?? { status: "present", note: null };
        final.push(w.status);
        const r = existing.get(p.id);
        if (!r) {
          await tx.attendanceRecord.create({
            data: { schoolId, dayId: day.id, sectionId: s.id, studentId: p.id, date: on, status: w.status, note: w.note, markedAt: now },
          });
          if (!fresh) {
            before[`${p.name} (${p.admissionNo})`] = "Not marked";
            after[`${p.name} (${p.admissionNo})`] = ATTENDANCE_LABEL[w.status];
          }
          continue;
        }
        if (r.status === w.status && r.note === w.note) continue;
        const statusChanged = r.status !== w.status;
        const wasAlerted = r.status === "absent" && !!r.alertedAt && statusChanged;
        await tx.attendanceRecord.update({
          where: { id: r.id },
          data: { status: w.status, note: w.note, ...(statusChanged ? { markedAt: now, alertedAt: null } : {}) },
        });
        if (statusChanged) {
          before[`${p.name} (${p.admissionNo})`] = ATTENDANCE_LABEL[r.status];
          after[`${p.name} (${p.admissionNo})`] = ATTENDANCE_LABEL[w.status];
        }
        if (wasAlerted && !past) takenBack.push({ pupil: p, status: w.status });
      }
      const counts = tally(final);
      const changed = Object.keys(after).length > 0;
      await tx.attendanceDay.update({
        where: { id: day.id },
        data: {
          present: counts.present,
          absent: counts.absent,
          late: counts.late,
          leave: counts.leave,
          ...(!fresh && changed ? { changedBy: c.who.userId, changedAt: now } : {}),
        },
      });
      if (past && (fresh || changed)) {
        await auditBy(tx, c, {
          action: "attendance.correct",
          entity: "attendance_day",
          entityId: day.id,
          subject: `${s.label}, ${shortDay(date)}`,
          before: fresh ? { register: "Not marked" } : before,
          after: fresh ? { present: counts.present, absent: counts.absent, late: counts.late, leave: counts.leave } : after,
        });
      }
      if (takenBack.length) corrections = await this.correctionsIn(tx, schoolId, s, date, takenBack);
      return this.registerIn(tx, c, session, s, date);
    }).then(async (view) => {
      for (const k of corrections) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: k.ids, kind: "attendance" });
      return view;
    });
  }

  /**
   * Approved leave (from a parent's request): the student's registers start
   * at Leave on those days, and absences already marked on them become Leave.
   * Runs inside the caller's transaction. Returns the days changed.
   */
  async applyLeave(
    tx: Tx,
    schoolId: string,
    leave: { studentId: string; from: string; to: string; reason: string | null; requestId: string },
  ): Promise<string[]> {
    const fromDate = dayDate(leave.from)!;
    const toDate = dayDate(leave.to)!;
    await tx.attendanceLeave.upsert({
      where: { schoolId_requestId: { schoolId, requestId: leave.requestId } },
      create: { schoolId, studentId: leave.studentId, fromDate, toDate, reason: leave.reason, requestId: leave.requestId },
      update: {},
    });
    const absences = await tx.attendanceRecord.findMany({
      where: { schoolId, studentId: leave.studentId, date: { gte: fromDate, lte: toDate }, status: "absent" },
      select: { id: true, dayId: true, date: true },
    });
    for (const r of absences) {
      await tx.attendanceRecord.update({ where: { id: r.id }, data: { status: "leave", note: leave.reason?.slice(0, 120) ?? null } });
      await tx.attendanceDay.update({ where: { id: r.dayId }, data: { absent: { decrement: 1 }, leave: { increment: 1 } } });
    }
    return absences.map((r) => isoDay(r.date)!).sort();
  }

  /** "Not absent after all": to the parents already told, in the app only (an SMS needs its own DLT template). */
  private async correctionsIn(tx: Tx, schoolId: string, s: SectionInfo, date: string, list: { pupil: Pupil; status: AttendanceStatus }[]) {
    const out: { ids: string[] }[] = [];
    const parents = await this.parentsOf(
      tx,
      schoolId,
      list.map((x) => x.pupil.id),
    );
    for (const { pupil, status } of list) {
      const to = parents.get(pupil.id) ?? [];
      if (!to.length) continue;
      const ids = await this.notify.inbox(
        tx,
        schoolId,
        to.map((userId) => ({
          userId,
          category: "attendance",
          title: `${firstName(pupil.name)} is not absent today`,
          body: `${pupil.name} (${s.label}) is now marked ${ATTENDANCE_LABEL[status].toLowerCase()} for today, ${shortDay(date)}. Please ignore the earlier absence message.`,
          data: { studentId: pupil.id, date, kind: "absence_withdrawn" },
        })),
      );
      out.push({ ids });
    }
    return out;
  }

  /** Each student's guardians who can sign in to the school (their membership works). */
  async parentsOf(tx: Tx, schoolId: string, studentIds: string[]) {
    const links = await tx.studentGuardian.findMany({ where: { schoolId, studentId: { in: studentIds } }, select: { studentId: true, userId: true } });
    const working = new Set(
      (
        await tx.membership.findMany({
          where: { schoolId, userId: { in: [...new Set(links.map((l) => l.userId))] }, status: "active", user: { active: true } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    const out = new Map<string, string[]>();
    for (const l of links) if (working.has(l.userId)) out.set(l.studentId, [...(out.get(l.studentId) ?? []), l.userId]);
    return out;
  }

  // -------------------------------------------------------------------------
  // Absence alerts
  // -------------------------------------------------------------------------

  /** The sweep: each school with absences marked over five minutes ago that no one has been told of. */
  async sendAlerts() {
    const due = await this.report.query<{ school_id: string }>(
      `select distinct school_id from attendance_records
        where status = 'absent' and alerted_at is null and date >= current_date - 1
          and marked_at < now() - make_interval(mins => $1)`,
      [ABSENCE_ALERT_GRACE_MIN],
    );
    let sent = 0;
    for (const row of due) {
      try {
        sent += await this.alertSchool(row.school_id);
      } catch (e) {
        this.log.error(`school ${row.school_id}: absence alerts not sent: ${(e as Error).message}`);
      }
    }
    for (const sweep of this.sweeps) {
      try {
        sent += await sweep();
      } catch (e) {
        this.log.error(`missed-period alerts not sent: ${(e as Error).message}`);
      }
    }
    return { schools: due.length, sent };
  }

  /** Tell the parents of today's settled absences in one school; each absence is claimed once. */
  async alertSchool(schoolId: string): Promise<number> {
    const jobs: { ids: string[]; child: string; date: string }[] = [];
    const school = await this.db.school(schoolId, async (tx) => {
      const sc = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, timezone: true, status: true } });
      if (sc.status === "suspended" || sc.status === "archived") return sc;
      const today = todayIn(sc.timezone);
      const claimed = await tx.$queryRaw<{ student_id: string; section_id: string }[]>`
        update attendance_records set alerted_at = now()
         where school_id = ${schoolId}::uuid and date = ${today}::date and status = 'absent' and alerted_at is null
           and marked_at < now() - make_interval(mins => ${ABSENCE_ALERT_GRACE_MIN}::int)
        returning student_id, section_id`;
      if (!claimed.length) return sc;
      const ids = claimed.map((r) => r.student_id);
      const [students, sections, parents] = await Promise.all([
        tx.student.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true } }),
        tx.section.findMany({
          where: { schoolId, id: { in: [...new Set(claimed.map((r) => r.section_id))] } },
          select: { id: true, name: true, class: { select: { name: true } } },
        }),
        this.parentsOf(tx, schoolId, ids),
      ]);
      const nameOf = new Map(students.map((s) => [s.id, s.name]));
      const labelOf = new Map(sections.map((s) => [s.id, sectionLabel(s.class.name, s.name)]));
      for (const r of claimed) {
        const to = parents.get(r.student_id) ?? [];
        const name = nameOf.get(r.student_id) ?? "Your child";
        if (!to.length) continue;
        const label = labelOf.get(r.section_id) ?? "class";
        const notificationIds = await this.notify.inbox(
          tx,
          schoolId,
          to.map((userId) => ({
            userId,
            category: "attendance",
            title: `${firstName(name)} is absent today`,
            body: `${name} (${label}) was marked absent today, ${shortDay(today)}. If you didn't know, please call the school.`,
            data: { studentId: r.student_id, date: today, kind: "absence" },
          })),
        );
        jobs.push({ ids: notificationIds, child: name, date: today });
      }
      return sc;
    });
    for (const j of jobs) {
      const day = shortDay(j.date).replace(/^\w+, /, "");
      await this.notify.queue({
        schoolId,
        notificationIds: j.ids,
        kind: "attendance",
        sms: {
          text: `${j.child} was marked absent at ${school.name} today (${day}). Call the school if this is unexpected.`,
          dltTemplateId: env().SMS_DLT_ABSENCE_TEMPLATE_ID,
        },
        whatsapp: { template: env().WHATSAPP_ABSENCE_TEMPLATE, params: [j.child, school.name, day] },
      });
    }
    if (jobs.length) this.log.log(`school ${schoolId}: ${jobs.length} absence alert(s) sent`);
    return jobs.length;
  }

  // -------------------------------------------------------------------------
  // The school's day
  // -------------------------------------------------------------------------

  /** Every section's register for a day (today by default), with who is away. */
  today(c: SchoolCtx, date?: string): Promise<AttendanceToday> {
    if (date) this.checkDate(date);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const cal = await loadCalendar(tx, schoolId, session);
      const on = date ?? cal.today;
      const allowed = await this.readable(tx, c);
      const sections = await tx.section.findMany({
        where: { schoolId, class: { sessionId: session.id }, ...(allowed ? { id: { in: allowed } } : {}) },
        include: {
          class: { select: { name: true, position: true, periodAttendance: true } },
          assignments: { where: { kind: "class_teacher" }, include: { membership: { select: { id: true, user: { select: { name: true } } } } } },
          covers: { where: { periodNo: 0, date: dayDate(cal.today)! }, select: { coverId: true } },
        },
        orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
      });
      const ids = sections.map((s) => s.id);
      const [days, sizes, away] = await Promise.all([
        tx.attendanceDay.findMany({ where: { schoolId, date: dayDate(on)!, sectionId: { in: ids } } }),
        tx.enrolment.groupBy({
          by: ["sectionId"],
          where: { schoolId, sessionId: session.id, sectionId: { in: ids }, status: { not: "left" }, student: { status: "active" } },
          _count: { _all: true },
        }),
        tx.attendanceRecord.findMany({
          where: { schoolId, date: dayDate(on)!, sectionId: { in: ids }, status: { not: "present" } },
          include: { student: { select: { name: true } } },
          orderBy: { student: { name: "asc" } },
        }),
      ]);
      const dayOf = new Map(days.map((d) => [d.sectionId, d]));
      const sizeOf = new Map(sizes.map((g) => [g.sectionId, g._count._all]));
      const info = new Map(
        sections.map((s): [string, SectionInfo] => [
          s.id,
          {
            id: s.id,
            classId: s.classId,
            label: sectionLabel(s.class.name, s.name),
            classTeacher: s.assignments[0]?.membership.user.name ?? null,
            classTeacherIds: s.assignments.map((a) => a.membership.id),
            coverIds: on === cal.today ? s.covers.map((x) => x.coverId) : [],
            periodAttendance: s.class.periodAttendance,
          },
        ]),
      );
      // classes that take every period: the day's periods and the rolls taken
      const periodWise = sections.filter((s) => s.class.periodAttendance && cal.state(s.classId, on).state === "open");
      const periodsOf = new Map<string, { taken: number; total: number }>();
      if (periodWise.length) {
        const rolls = await tx.periodRoll.groupBy({
          by: ["sectionId"],
          where: { schoolId, date: dayDate(on)!, sectionId: { in: periodWise.map((s) => s.id) } },
          _count: { _all: true },
        });
        for (const s of periodWise) {
          const slots = await sectionSlotsOn(tx, schoolId, cal, s, on);
          periodsOf.set(s.id, { taken: rolls.find((r) => r.sectionId === s.id)?._count._all ?? 0, total: slots.length });
        }
      }
      const totals = { ...zero(), sections: sections.length, marked: 0, open: 0 };
      const rows = sections.map((sec): SectionDay => {
        const s = info.get(sec.id)!;
        const d = dayOf.get(sec.id);
        const { state, reason } = cal.state(s.classId, on);
        const counts = d ? dayCounts(d) : { ...zero(), total: sizeOf.get(sec.id) ?? 0 };
        // registers to mark: open sections with students (an empty section has nothing to mark)
        if (state === "open" && (d || counts.total > 0)) totals.open += 1;
        if (d) {
          totals.marked += 1;
          for (const k of ["present", "absent", "late", "leave", "total"] as const) totals[k] += counts[k];
        }
        return {
          section: { id: s.id, label: s.label },
          classTeacher: s.classTeacher,
          state,
          reason,
          marked: !!d,
          markedAt: d?.markedAt.toISOString() ?? null,
          markedBy: d?.markedByName ?? null,
          counts,
          canMark: this.mayEdit(c, s, cal, on),
          periods: periodsOf.get(sec.id) ?? null,
        };
      });
      const streaks = await this.streaks(
        tx,
        schoolId,
        cal,
        on,
        away.filter((r) => r.status === "absent").map((r) => ({ studentId: r.studentId, classId: info.get(r.sectionId)!.classId })),
      );
      const absentees = away.map((r): Absentee => ({
        studentId: r.studentId,
        name: r.student.name,
        section: info.get(r.sectionId)!.label,
        sectionId: r.sectionId,
        status: r.status as Absentee["status"],
        note: r.note,
        streak: streaks.get(r.studentId) ?? 0,
        alerted: r.status === "absent" && !!r.alertedAt,
      }));
      const missed = periodWise.length
        ? await missedOn(
            tx,
            schoolId,
            on,
            periodWise.map((s) => s.id),
          )
        : [];
      return { date: on, today: cal.today, sections: rows, totals, absentees, missed };
    });
  }

  /** School days in a row each student has been absent, up to and including a day. */
  private async streaks(tx: Tx, schoolId: string, cal: SchoolCalendar, on: string, list: { studentId: string; classId: string }[]) {
    const out = new Map<string, number>();
    if (!list.length) return out;
    const from = addDays(on, -60);
    const rows = await tx.attendanceRecord.findMany({
      where: { schoolId, studentId: { in: list.map((x) => x.studentId) }, status: "absent", date: { gte: dayDate(from)!, lte: dayDate(on)! } },
      select: { studentId: true, date: true },
    });
    const absent = new Set(rows.map((r) => `${r.studentId}:${isoDay(r.date)}`));
    for (const { studentId, classId } of list) {
      let n = 0;
      for (const d of cal.openDays(classId, from, on).reverse()) {
        if (!absent.has(`${studentId}:${d}`)) break;
        n += 1;
      }
      out.set(studentId, n);
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Months
  // -------------------------------------------------------------------------

  private monthDays(cal: SchoolCalendar, classId: string, month: string) {
    const out: { date: string; state: MonthDay["state"]; reason: string | null }[] = [];
    for (let d = `${month}-01`, end = lastOfMonth(month); d <= end; d = addDays(d, 1)) out.push({ date: d, ...cal.state(classId, d) });
    return out;
  }

  private checkMonth(month: string) {
    if (!Month.safeParse(month).success) throw Errors.validation("Use a month like 2026-12.");
  }

  /** A section's month: each student's marks day by day, and their totals over the month's school days. */
  month(c: SchoolCtx, sectionId: string, month: string): Promise<SectionMonth> {
    this.checkMonth(month);
    return this.run(c, (tx) => this.monthIn(tx, c, sectionId, month));
  }

  private async monthIn(tx: Tx, c: SchoolCtx, sectionId: string, month: string): Promise<SectionMonth> {
    const schoolId = c.who.schoolId;
    const session = await currentSession(tx, schoolId);
    const s = await this.section(tx, c, session, sectionId);
    const cal = await loadCalendar(tx, schoolId, session);
    const days = this.monthDays(cal, s.classId, month);
    const range = { gte: dayDate(days[0]!.date)!, lte: dayDate(days[days.length - 1]!.date)! };
    const [registers, records] = await Promise.all([
      tx.attendanceDay.findMany({ where: { schoolId, sectionId: s.id, date: range }, select: { date: true } }),
      tx.attendanceRecord.findMany({ where: { schoolId, sectionId: s.id, date: range }, select: { studentId: true, date: true, status: true } }),
    ]);
    const markedOn = new Set(registers.map((r) => isoDay(r.date)!));
    const open = new Set(days.filter((d) => d.state === "open").map((d) => d.date));
    const last = days[days.length - 1]!.date < cal.today ? days[days.length - 1]!.date : cal.today;
    const pupils = await this.pupils(tx, schoolId, session.id, s.id, last, [...new Set(records.map((r) => r.studentId))]);
    const mark = new Map(records.map((r) => [`${r.studentId}:${isoDay(r.date)}`, r.status]));
    const all = zero();
    const students = pupils.map((p): MonthStudent => {
      const marks = days.map((d) => {
        const st = mark.get(`${p.id}:${d.date}`);
        return st ? ATTENDANCE_LETTER[st] : "";
      });
      const counted = tally(days.flatMap((d) => (open.has(d.date) && mark.has(`${p.id}:${d.date}`) ? [mark.get(`${p.id}:${d.date}`)!] : [])));
      for (const k of ["present", "absent", "late", "leave", "total"] as const) all[k] += counted[k];
      return {
        studentId: p.id,
        name: p.name,
        rollNo: p.rollNo,
        marks,
        present: counted.present,
        absent: counted.absent,
        late: counted.late,
        leave: counted.leave,
        percent: attendancePercent(counted),
      };
    });
    return {
      section: { id: s.id, label: s.label },
      month,
      days: days.map((d) => ({ ...d, marked: markedOn.has(d.date) })),
      students,
      schoolDays: open.size,
      markedDays: [...open].filter((d) => markedOn.has(d)).length,
      percent: attendancePercent(all),
    };
  }

  /** The month as a spreadsheet: a row per student, a column per day, totals at the end. */
  exportMonth(c: SchoolCtx, sectionId: string, month: string) {
    this.checkMonth(month);
    return this.run(c, async (tx) => {
      const m = await this.monthIn(tx, c, sectionId, month);
      const school = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true } });
      const blank = (d: (typeof m.days)[number]) => (d.state === "holiday" ? "H" : d.state === "off" ? "-" : "");
      const data = await listWorkbook({
        sheet: `${m.section.label} ${month}`,
        school: school.name,
        columns: [
          { header: "Roll no.", width: 8 },
          { header: "Name", width: 26 },
          ...m.days.map((d) => ({ header: String(Number(d.date.slice(8))), width: 4 })),
          { header: "Present", width: 9, type: "number" as const },
          { header: "Absent", width: 9, type: "number" as const },
          { header: "Late", width: 7, type: "number" as const },
          { header: "Leave", width: 8, type: "number" as const },
          { header: "Attendance %", width: 14, type: "number" as const },
        ],
        rows: m.students.map((st) => [
          st.rollNo,
          st.name,
          ...st.marks.map((x, i) => x || blank(m.days[i]!)),
          st.present,
          st.absent,
          st.late,
          st.leave,
          st.percent,
        ]),
        note: `${m.section.label}, ${monthName(month)}: P present, A absent, L late, LV on leave, H holiday, - not a school day. ${m.markedDays} of ${m.schoolDays} school days marked. Late counts as attended; leave is left out of the percentage.`,
      });
      return { data, fileName: `Attendance ${m.section.label} ${monthName(month)}.xlsx` };
    });
  }

  // -------------------------------------------------------------------------
  // The school's month (the design's attendance "Reports")
  // -------------------------------------------------------------------------

  /** Every section the person may read, for a month: its school days, registers marked, percentage and students short; then the students short, lowest first. */
  monthReport(c: SchoolCtx, month: string): Promise<AttendanceReport> {
    this.checkMonth(month);
    return this.run(c, (tx) => this.monthReportIn(tx, c, month));
  }

  private async monthReportIn(tx: Tx, c: SchoolCtx, month: string): Promise<AttendanceReport> {
    const schoolId = c.who.schoolId;
    const session = await currentSession(tx, schoolId);
    const cal = await loadCalendar(tx, schoolId, session);
    const allowed = await this.readable(tx, c);
    const sections = await tx.section.findMany({
      where: { schoolId, class: { sessionId: session.id }, ...(allowed ? { id: { in: allowed } } : {}) },
      include: {
        class: { select: { name: true } },
        assignments: { where: { kind: "class_teacher" }, select: { membership: { select: { user: { select: { name: true } } } } } },
      },
      orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
    });
    const ids = sections.map((s) => s.id);
    const range = { gte: dayDate(`${month}-01`)!, lte: dayDate(lastOfMonth(month))! };
    const [days, records, sizes] = await Promise.all([
      tx.attendanceDay.findMany({
        where: { schoolId, sectionId: { in: ids }, date: range },
        select: { sectionId: true, date: true, present: true, absent: true, late: true, leave: true },
      }),
      tx.attendanceRecord.findMany({
        where: { schoolId, sectionId: { in: ids }, date: range },
        select: { studentId: true, sectionId: true, date: true, status: true },
      }),
      tx.enrolment.groupBy({
        by: ["sectionId"],
        where: { schoolId, sessionId: session.id, sectionId: { in: ids }, status: { not: "left" }, student: { status: "active" } },
        _count: { _all: true },
      }),
    ]);
    const sizeOf = new Map(sizes.map((g) => [g.sectionId, g._count._all]));
    // each section's school days this month up to today (its wing's calendar)
    const openOf = new Map(
      sections.map((s) => [
        s.id,
        new Set(
          this.monthDays(cal, s.classId, month)
            .filter((d) => d.state === "open")
            .map((d) => d.date),
        ),
      ]),
    );
    const daysOf = new Map<string, typeof days>();
    for (const d of days) daysOf.set(d.sectionId, [...(daysOf.get(d.sectionId) ?? []), d]);
    // each student's marks on their section's school days
    const marksOf = new Map<string, { sectionId: string; statuses: AttendanceStatus[] }>();
    for (const r of records) {
      if (!openOf.get(r.sectionId)?.has(isoDay(r.date)!)) continue;
      const m = marksOf.get(r.studentId) ?? { sectionId: r.sectionId, statuses: [] };
      m.sectionId = r.sectionId;
      m.statuses.push(r.status);
      marksOf.set(r.studentId, m);
    }
    const tallies = [...marksOf.entries()].map(([studentId, m]) => ({ studentId, sectionId: m.sectionId, ...tally(m.statuses) }));
    const shortRows = tallies
      .map((t) => ({ ...t, percent: attendancePercent(t) }))
      .filter((t): t is typeof t & { percent: number } => t.percent !== null && t.percent < ATTENDANCE_SHORT_OF);
    const people = shortRows.length
      ? await tx.student.findMany({
          where: { schoolId, id: { in: shortRows.map((t) => t.studentId) }, status: "active" },
          select: { id: true, name: true, admissionNo: true },
        })
      : [];
    const personOf = new Map(people.map((p) => [p.id, p]));
    const labelOf = new Map(sections.map((s) => [s.id, sectionLabel(s.class.name, s.name)]));

    const totals = { ...zero(), percent: null as number | null, registers: 0, marked: 0, short: 0 };
    const rows = sections.map((s): ReportSection => {
      const open = openOf.get(s.id)!;
      const students = sizeOf.get(s.id) ?? 0;
      const marked = (daysOf.get(s.id) ?? []).filter((d) => open.has(isoDay(d.date)!));
      const counts = zero();
      for (const d of marked) for (const k of ["present", "absent", "late", "leave"] as const) counts[k] += d[k];
      counts.total = counts.present + counts.absent + counts.late + counts.leave;
      for (const k of ["present", "absent", "late", "leave", "total"] as const) totals[k] += counts[k];
      // an empty section has no registers to mark
      if (students > 0 || marked.length > 0) {
        totals.registers += open.size;
        totals.marked += marked.length;
      }
      const short = shortRows.filter((t) => t.sectionId === s.id && personOf.has(t.studentId)).length;
      return {
        section: { id: s.id, label: labelOf.get(s.id)! },
        classTeacher: s.assignments[0]?.membership.user.name ?? null,
        students,
        schoolDays: open.size,
        markedDays: marked.length,
        counts,
        percent: attendancePercent(counts),
        short,
      };
    });
    const short = shortRows
      .filter((t) => personOf.has(t.studentId))
      .map((t) => ({
        studentId: t.studentId,
        name: personOf.get(t.studentId)!.name,
        admissionNo: personOf.get(t.studentId)!.admissionNo,
        section: labelOf.get(t.sectionId)!,
        sectionId: t.sectionId,
        present: t.present,
        absent: t.absent,
        late: t.late,
        leave: t.leave,
        percent: t.percent,
      }))
      .sort((a, b) => a.percent - b.percent || a.section.localeCompare(b.section, "en", { numeric: true }) || a.name.localeCompare(b.name));
    totals.percent = attendancePercent(totals);
    totals.short = short.length;
    return { month, today: cal.today, shortOf: ATTENDANCE_SHORT_OF, totals, sections: rows, short };
  }

  /** The school's month as a spreadsheet: a sheet of sections and a sheet of the students short. */
  exportReport(c: SchoolCtx, month: string) {
    this.checkMonth(month);
    return this.run(c, async (tx) => {
      const r = await this.monthReportIn(tx, c, month);
      const school = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true } });
      const data = await listWorkbook({
        sheet: `Sections ${month}`,
        school: school.name,
        columns: [
          { header: "Section", width: 10 },
          { header: "Class teacher", width: 24 },
          { header: "Students", width: 10, type: "number" as const },
          { header: "School days", width: 12, type: "number" as const },
          { header: "Days marked", width: 12, type: "number" as const },
          { header: "Present", width: 9, type: "number" as const },
          { header: "Absent", width: 9, type: "number" as const },
          { header: "Late", width: 7, type: "number" as const },
          { header: "Leave", width: 8, type: "number" as const },
          { header: "Attendance %", width: 14, type: "number" as const },
          { header: `Below ${r.shortOf}%`, width: 11, type: "number" as const },
        ],
        rows: r.sections.map((s) => [
          s.section.label,
          s.classTeacher,
          s.students,
          s.schoolDays,
          s.markedDays,
          s.counts.present,
          s.counts.absent,
          s.counts.late,
          s.counts.leave,
          s.percent,
          s.short,
        ]),
        note: `${monthName(month)}: ${r.totals.marked} of ${r.totals.registers} registers marked, ${r.totals.percent ?? "-"}% attendance. Late counts as attended; leave is left out of the percentage.`,
        more: [
          {
            sheet: `Below ${r.shortOf}%`,
            columns: [
              { header: "Admission no.", width: 14 },
              { header: "Name", width: 26 },
              { header: "Section", width: 10 },
              { header: "Present", width: 9, type: "number" as const },
              { header: "Absent", width: 9, type: "number" as const },
              { header: "Late", width: 7, type: "number" as const },
              { header: "Leave", width: 8, type: "number" as const },
              { header: "Attendance %", width: 14, type: "number" as const },
            ],
            rows: r.short.map((st) => [st.admissionNo, st.name, st.section, st.present, st.absent, st.late, st.leave, st.percent]),
          },
        ],
      });
      return { data, fileName: `Attendance report ${monthName(month)}.xlsx` };
    });
  }

  /** A child's month in the app: each day's mark, the month's and the year's totals. */
  /** The section's class tests and the papers of sent date sheets in a month, by day (the design's calendar). */
  private async monthEvents(c: SchoolCtx, tx: Tx, sessionId: string, section: { id: string; classId: string }, month: string) {
    const out = new Map<string, { kind: "test" | "exam"; title: string }[]>();
    if (!c.who.modules.includes("exams")) return out;
    const from = dayDate(`${month}-01`)!;
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0));
    const schoolId = c.who.schoolId;
    const [tests, papers] = await Promise.all([
      tx.classTest.findMany({
        where: { schoolId, sessionId, sectionId: section.id, date: { gte: from, lte: to } },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        select: { date: true, name: true, subject: { select: { name: true } } },
      }),
      tx.examPaper.findMany({
        where: { schoolId, classId: section.classId, date: { gte: from, lte: to }, exam: { sessionId, datesheetSentAt: { not: null } } },
        orderBy: [{ date: "asc" }, { startsAt: "asc" }],
        select: { date: true, exam: { select: { name: true } }, subject: { select: { name: true } } },
      }),
    ]);
    const add = (d: Date, e: { kind: "test" | "exam"; title: string }) => {
      const k = isoDay(d)!;
      out.set(k, [...(out.get(k) ?? []), e]);
    };
    for (const p of papers) add(p.date, { kind: "exam", title: `${p.exam.name}: ${p.subject.name}` });
    for (const t of tests) add(t.date, { kind: "test", title: `${t.subject.name}: ${t.name}` });
    return out;
  }

  /** A child's month (this year, a year they were here before, or a leaver's last year, read-only). */
  mine(c: SchoolCtx, studentId?: string, month?: string, year?: string): Promise<MyAttendance> {
    if (!c.who.modules.includes("attendance")) throw Errors.moduleOff("Attendance");
    if (month) this.checkMonth(month);
    // staff have no child here: "not found" whatever id they send
    if (c.who.audience === "staff") throw Errors.notFound("Student");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, child: me, year: shown } = await familyYear(tx, c, studentId, year);
      if (!me.section) throw Errors.notFound("This year's class");
      const cal = await loadCalendar(tx, schoolId, session);
      const from = cal.startsOn.slice(0, 7);
      // a leaver's months end with the month they left
      const leftMonth = me.left && me.left.on <= cal.endsOn ? me.left.on.slice(0, 7) : null;
      const to = leftMonth && leftMonth < cal.endsOn.slice(0, 7) ? leftMonth : cal.endsOn.slice(0, 7);
      const now = cal.today.slice(0, 7);
      const m = month ?? (now < from ? from : now > to ? to : now);
      if (m < from || m > to) throw Errors.validation(`Pick a month in the ${session.name} year.`);
      const records = await tx.attendanceRecord.findMany({
        where: { schoolId, studentId: me.id, date: { gte: dayDate(cal.startsOn)!, lte: dayDate(cal.endsOn)! } },
        select: { date: true, status: true, note: true },
      });
      const rec = new Map(records.map((r) => [isoDay(r.date)!, r]));
      const counts = (dates: string[]) => {
        const c2 = tally(dates.flatMap((d) => (rec.has(d) ? [rec.get(d)!.status] : [])));
        return { ...c2, percent: attendancePercent(c2) };
      };
      const days = this.monthDays(cal, me.section.classId, m);
      const events = await this.monthEvents(c, tx, session.id, me.section, m);
      const missed = await missedByDay(tx, schoolId, me.id, `${m}-01`, lastOfMonth(m));
      const openInMonth = days.filter((d) => d.state === "open").map((d) => d.date);
      const yearOpen = [...rec.keys()].filter((d) => cal.state(me.section!.classId, d).state === "open");
      return {
        student: { id: me.id, name: me.name, section: me.section.label },
        session: shown,
        leftOn: me.left?.on ?? null,
        month: m,
        days: days.map((d) => {
          const r = rec.get(d.date);
          // nothing new after a leaver's last day
          const after = !!me.left && d.date > me.left.on;
          return {
            ...d,
            marked: !!r,
            status: r?.status ?? null,
            note: r?.note ?? null,
            events: after ? [] : (events.get(d.date) ?? []),
            missed: missed.get(d.date) ?? [],
          };
        }),
        summary: counts(openInMonth),
        year: counts(yearOpen),
        from,
        to,
      };
    });
  }
}
