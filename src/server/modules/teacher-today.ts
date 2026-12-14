import type { Tx } from "@/server/db/client";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { dayInfo } from "@/server/core/calendar";
import { coveredRegisters, todayForSections } from "@/server/modules/attendance/service";
import { teacherWeek } from "@/server/modules/timetable/service";
import { awayDay, coversFor } from "@/server/modules/timetable/substitution";
import { diaryGaps } from "@/server/modules/diary/service";
import { teacherSheets } from "@/server/modules/assessments/results";
import { todayISO } from "@/lib/dates";
import { isoDay, nowMinutes, toMinutes, type BellRow, type Period } from "@/lib/timetable";

export type TodayInput = {
  schoolId: string;
  timeZone: string;
  session: { id: string; startDate: string; endDate: string } | null;
  staffId: string | null;
  perms: PermissionSet;
  /** sections they are class teacher of (attendance falls to them) */
  classTeacherOf: string[];
};

/** A period in a teacher's day: their own lesson, or one they cover for an absent colleague. */
export type TodayPeriod = Period & {
  section: { id: string; label: string };
  /** a lesson this teacher covers today */
  cover: { forName: string; note: string | null } | null;
  /** the teacher is away today, and this colleague takes the lesson */
  coveredBy: string | null;
};

export type PendingTask =
  | { type: "attendance"; sectionId: string; label: string }
  | { type: "diary"; sectionId: string; label: string; subjectId: string; subject: string; after: string }
  | { type: "marks"; assessmentId: string; sectionId: string; label: string; subject: string; title: string; date: string; left: number; returned: boolean }
  | { type: "check"; assessmentId: string; sectionId: string; label: string; subject: string; title: string; date: string };

/**
 * A teacher's day in one call (home screen and GET /me/today): the periods they teach
 * today in time order, and what still needs them — registers not taken, lessons with
 * nothing in the diary yet.
 */
export async function teacherToday(tx: Tx, t: TodayInput, now = new Date()) {
  const date = todayISO(t.timeZone, now);
  const day = t.session ? await dayInfo(tx, t.schoolId, date, null, t.session) : { date, kind: "outside_session" as const };
  const working = day.kind === "working";

  let periods: TodayPeriod[] = [];
  let rows: BellRow[] = [];
  let away: { reason: string; label: string; labelHi: string; note: string | null } | null = null;
  if (t.session && t.staffId && t.perms.moduleEnabled("timetable")) {
    const week = await teacherWeek(tx, t.schoolId, t.session.id, t.staffId);
    const own = working ? (week.plan.find((p) => p.day === isoDay(date))?.periods ?? []) : [];
    rows = week.schedule?.rows ?? [];
    const off = working ? await awayDay(tx, t.schoolId, t.staffId, date) : null;
    if (off) away = { reason: off.reason, label: off.label, labelHi: off.labelHi, note: off.note };
    const covers = working ? await coversFor(tx, t.schoolId, t.staffId, date, date) : [];
    periods = [
      ...own.map((p) => ({ ...p, cover: null, coveredBy: off?.coveredBy.get(`${p.section.id}:${p.periodNo}`) ?? null })),
      ...covers.map((c) => ({ periodNo: c.periodNo, start: c.start, end: c.end, subject: c.subject, teacher: null, label: null, section: c.section, cover: { forName: c.forName, note: c.note }, coveredBy: null })),
    ].sort((a, b) => a.start.localeCompare(b.start));
  }

  const pending: PendingTask[] = [];
  if (t.perms.moduleEnabled("attendance")) {
    const mark = t.perms.sections("attendance.mark");
    // registers handed to this teacher for the day count too (an absent class teacher's class)
    const covered = t.perms.has("attendance.mark") ? await coveredRegisters(tx, t.schoolId, t.staffId, date) : [];
    const ids = [...new Set([...(mark === "all" ? t.classTeacherOf : mark), ...covered])];
    for (const r of await todayForSections(tx, t.schoolId, ids, date)) if (r.day.kind === "working" && !r.done) pending.push({ type: "attendance", sectionId: r.sectionId, label: r.label });
  }
  if (working && t.perms.moduleEnabled("diary")) {
    // only lessons that have started: nobody posts homework for a lesson not yet taught
    const minute = nowMinutes(t.timeZone, now);
    const lessons = periods
      .filter((p) => p.subject && !p.cover && !p.coveredBy && toMinutes(p.start) <= minute && t.perms.can("diary.post", { sectionId: p.section.id, subjectId: p.subject.id }))
      .map((p) => ({ sectionId: p.section.id, label: p.section.label, subjectId: p.subject!.id, subject: p.subject!.name, after: p.end }));
    for (const g of await diaryGaps(tx, t.schoolId, lessons, date)) pending.push({ type: "diary", ...g });
  }
  if (t.session && t.perms.moduleEnabled("marks")) {
    const sheets = await teacherSheets(tx, t.schoolId, t.session.id, t.perms, date);
    for (const r of sheets.toEnter)
      pending.push({ type: "marks", assessmentId: r.id, sectionId: r.sectionId, label: r.sectionLabel, subject: r.subject, title: r.title, date: r.date, left: Math.max(0, r.strength - r.entered), returned: !!r.returnNote });
    for (const r of sheets.toCheck) pending.push({ type: "check", assessmentId: r.id, sectionId: r.sectionId, label: r.sectionLabel, subject: r.subject, title: r.title, date: r.date });
  }
  return { date, day, periods, rows, pending, away };
}
