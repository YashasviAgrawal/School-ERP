import type { Tx } from "@/server/db/client";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { dayInfo } from "@/server/core/calendar";
import { todayForSections } from "@/server/modules/attendance/service";
import { teacherWeek } from "@/server/modules/timetable/service";
import { diaryGaps } from "@/server/modules/diary/service";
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

export type PendingTask =
  | { type: "attendance"; sectionId: string; label: string }
  | { type: "diary"; sectionId: string; label: string; subjectId: string; subject: string; after: string };

/**
 * A teacher's day in one call (home screen and GET /me/today): the periods they teach
 * today in time order, and what still needs them — registers not taken, lessons with
 * nothing in the diary yet.
 */
export async function teacherToday(tx: Tx, t: TodayInput, now = new Date()) {
  const date = todayISO(t.timeZone, now);
  const day = t.session ? await dayInfo(tx, t.schoolId, date, null, t.session) : { date, kind: "outside_session" as const };
  const working = day.kind === "working";

  let periods: (Period & { section: { id: string; label: string } })[] = [];
  let rows: BellRow[] = [];
  if (t.session && t.staffId && t.perms.moduleEnabled("timetable")) {
    const week = await teacherWeek(tx, t.schoolId, t.session.id, t.staffId);
    periods = working ? (week.plan.find((p) => p.day === isoDay(date))?.periods ?? []) : [];
    rows = week.schedule?.rows ?? [];
  }

  const pending: PendingTask[] = [];
  if (t.perms.moduleEnabled("attendance")) {
    const mark = t.perms.sections("attendance.mark");
    const ids = mark === "all" ? t.classTeacherOf : mark;
    for (const r of await todayForSections(tx, t.schoolId, ids, date)) if (r.day.kind === "working" && !r.done) pending.push({ type: "attendance", sectionId: r.sectionId, label: r.label });
  }
  if (working && t.perms.moduleEnabled("diary")) {
    // only lessons that have started: nobody posts homework for a lesson not yet taught
    const minute = nowMinutes(t.timeZone, now);
    const lessons = periods
      .filter((p) => p.subject && toMinutes(p.start) <= minute && t.perms.can("diary.post", { sectionId: p.section.id, subjectId: p.subject.id }))
      .map((p) => ({ sectionId: p.section.id, label: p.section.label, subjectId: p.subject!.id, subject: p.subject!.name, after: p.end }));
    for (const g of await diaryGaps(tx, t.schoolId, lessons, date)) pending.push({ type: "diary", ...g });
  }
  return { date, day, periods, rows, pending };
}
