import { dayOfWeek } from "@erp/contracts";
import type { Tx } from "../db/db.module";
import { type SchoolCalendar, addDays } from "../timetable/calendar";

/** A section a teacher teaches: one subject, or every subject (its class teacher). */
export type Teaching = { sectionId: string; subjectId: string | null };

/**
 * What a member teaches this year: their class teacher and subject teacher
 * assignments, and every section and subject the timetable gives them.
 */
export async function teachingOf(tx: Tx, schoolId: string, sessionId: string, membershipId: string): Promise<Teaching[]> {
  const [assignments, slots] = await Promise.all([
    tx.teacherAssignment.findMany({
      where: { schoolId, membershipId, section: { class: { sessionId } } },
      select: { sectionId: true, kind: true, subjectId: true },
    }),
    tx.timetableSlot.findMany({
      where: { schoolId, membershipId, subjectId: { not: null }, section: { class: { sessionId } } },
      select: { sectionId: true, subjectId: true },
    }),
  ]);
  const out: Teaching[] = [];
  const seen = new Set<string>();
  const add = (sectionId: string, subjectId: string | null) => {
    const k = `${sectionId}:${subjectId ?? "*"}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ sectionId, subjectId });
    }
  };
  for (const a of assignments) add(a.sectionId, a.kind === "class_teacher" ? null : a.subjectId);
  for (const s of slots) add(s.sectionId, s.subjectId);
  return out;
}

/** Whether a teaching list covers a section (and a subject, when given). */
export function teaches(list: Teaching[], sectionId: string, subjectId?: string | null) {
  return list.some((t) => t.sectionId === sectionId && (t.subjectId === null || subjectId === undefined || t.subjectId === subjectId));
}

/** A day a class is taught, whatever today is: one of its wing's days, in the year, not a holiday. */
export function isTeachingDay(cal: SchoolCalendar, classId: string, date: string) {
  return date >= cal.startsOn && date <= cal.endsOn && cal.daysOf(classId).includes(dayOfWeek(date)) && !cal.holidayOn(classId, date);
}

/** The teaching days of a class from one date to another (inclusive), oldest first. */
export function teachingDays(cal: SchoolCalendar, classId: string, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isTeachingDay(cal, classId, d)) out.push(d);
  return out;
}

/**
 * The clock a syllabus is paced by: its start, the class's school days a
 * week, the teaching weeks already past (days before today) and the
 * teaching days left in the year, to place each chapter's "finished by".
 */
export function paceClock(cal: SchoolCalendar, classId: string, startsOn: string) {
  const start = startsOn < cal.startsOn ? cal.startsOn : startsOn;
  const perWeek = Math.max(1, cal.daysOf(classId).length);
  const yesterday = addDays(cal.today, -1);
  const days = teachingDays(cal, classId, start, cal.endsOn);
  const past = days.filter((d) => d <= yesterday).length;
  return {
    start,
    perWeek,
    elapsedWeeks: past / perWeek,
    weeksInYear: Math.round((days.length / perWeek) * 10) / 10,
    /** the school day by which this many planned weeks are taught; null when that is after the year */
    dayAfterWeeks: (weeks: number) => {
      const n = Math.ceil(weeks * perWeek - 1e-9);
      return n <= 0 ? start : (days[n - 1] ?? null);
    },
  };
}
