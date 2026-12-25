import { type MissedPeriods, type RollState, dayOfWeek, sectionLabel, toHhmm } from "@erp/contracts";
import { dayDate, isoDay } from "../common/school-ctx";
import type { Tx } from "../db/db.module";
import type { SchoolCalendar } from "../timetable/calendar";

/*
 * Attendance every period: what the timetable gives a section on a day, and
 * who missed a period after being there in the morning. Shared by the
 * registers, the school's day, the teacher's Today and the family's month.
 */

/** A section's period on a day: the timetable's subject and teacher, its times, and who covers it today. */
export type DaySlot = {
  periodNo: number;
  starts: string | null;
  ends: string | null;
  subject: string | null;
  teacherId: string | null;
  teacher: string | null;
  coverId: string | null;
  cover: string | null;
};

/** The periods a section has on a day (filled cells of its timetable, in order), with their bell times and covers. */
export async function sectionSlotsOn(
  tx: Tx,
  schoolId: string,
  cal: SchoolCalendar,
  section: { id: string; classId: string },
  date: string,
): Promise<DaySlot[]> {
  const [slots, covers] = await Promise.all([
    tx.timetableSlot.findMany({
      where: { schoolId, sectionId: section.id, day: dayOfWeek(date) },
      include: { subject: { select: { name: true } }, membership: { select: { user: { select: { name: true } } } } },
      orderBy: { periodNo: "asc" },
    }),
    tx.periodCover.findMany({
      where: { schoolId, sectionId: section.id, date: dayDate(date)!, periodNo: { gt: 0 } },
      include: { cover: { select: { user: { select: { name: true } } } } },
    }),
  ]);
  const times = cal.wingOf(section.classId)?.times;
  const coverOf = new Map(covers.map((c) => [c.periodNo, c]));
  return slots
    .filter((s) => s.subjectId || s.label || s.membershipId)
    .map((s) => {
      const t = times?.get(s.periodNo);
      const cv = coverOf.get(s.periodNo);
      return {
        periodNo: s.periodNo,
        starts: t ? toHhmm(t.start) : null,
        ends: t ? toHhmm(t.end) : null,
        subject: s.subject?.name ?? s.label ?? null,
        teacherId: s.membershipId,
        teacher: s.membership?.user.name ?? null,
        coverId: cv?.coverId ?? null,
        cover: cv?.cover.user.name ?? null,
      };
    });
}

/** Who takes a period's roll today: the colleague covering it, else the timetable's teacher. */
export const takerOf = (s: DaySlot) => s.coverId ?? s.teacherId;

/**
 * Children marked absent in a period on a day who were present (or late) at
 * the morning register, one row per child with the periods they missed.
 */
export async function missedOn(tx: Tx, schoolId: string, date: string, sectionIds?: string[]): Promise<MissedPeriods[]> {
  const on = dayDate(date)!;
  const marks = await tx.periodMark.findMany({
    where: { schoolId, date: on, status: "absent", ...(sectionIds ? { roll: { sectionId: { in: sectionIds } } } : {}) },
    include: { roll: { select: { sectionId: true, subject: true } }, student: { select: { name: true } } },
    orderBy: { periodNo: "asc" },
  });
  if (!marks.length) return [];
  const there = new Set(
    (
      await tx.attendanceRecord.findMany({
        where: { schoolId, date: on, studentId: { in: [...new Set(marks.map((m) => m.studentId))] }, status: { in: ["present", "late"] } },
        select: { studentId: true },
      })
    ).map((r) => r.studentId),
  );
  const missed = marks.filter((m) => there.has(m.studentId));
  if (!missed.length) return [];
  const sections = await tx.section.findMany({
    where: { schoolId, id: { in: [...new Set(missed.map((m) => m.roll.sectionId))] } },
    select: { id: true, name: true, class: { select: { name: true } } },
  });
  const labelOf = new Map(sections.map((s) => [s.id, sectionLabel(s.class.name, s.name)]));
  const out = new Map<string, MissedPeriods>();
  for (const m of missed) {
    const row = out.get(m.studentId) ?? {
      studentId: m.studentId,
      name: m.student.name,
      section: labelOf.get(m.roll.sectionId) ?? "",
      sectionId: m.roll.sectionId,
      periods: [],
      alerted: true,
    };
    row.periods.push({ periodNo: m.periodNo, subject: m.roll.subject });
    row.alerted &&= !!m.alertedAt;
    out.set(m.studentId, row);
  }
  return [...out.values()].sort((a, b) => a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
}

/** One child's missed periods over some days (present in the morning, absent in the period): date → periods. */
export async function missedByDay(tx: Tx, schoolId: string, studentId: string, from: string, to: string) {
  const where = { schoolId, studentId, date: { gte: dayDate(from)!, lte: dayDate(to)! } };
  const [marks, days] = await Promise.all([
    tx.periodMark.findMany({ where: { ...where, status: "absent" }, include: { roll: { select: { subject: true } } }, orderBy: { periodNo: "asc" } }),
    tx.attendanceRecord.findMany({ where: { ...where, status: { in: ["present", "late"] } }, select: { date: true } }),
  ]);
  const there = new Set(days.map((d) => isoDay(d.date)!));
  const out = new Map<string, { periodNo: number; subject: string | null }[]>();
  for (const m of marks) {
    const d = isoDay(m.date)!;
    if (!there.has(d)) continue;
    out.set(d, [...(out.get(d) ?? []), { periodNo: m.periodNo, subject: m.roll.subject }]);
  }
  return out;
}

/**
 * A teacher's rolls today: their own periods in classes that take every
 * period (unless a colleague covers it) and the periods they cover in them.
 */
export async function rollsToday(tx: Tx, schoolId: string, cal: SchoolCalendar, membershipId: string): Promise<RollState[]> {
  const on = dayDate(cal.today)!;
  const [own, covering] = await Promise.all([
    tx.timetableSlot.findMany({
      where: { schoolId, membershipId, day: dayOfWeek(cal.today), section: { class: { periodAttendance: true, sessionId: cal.session.id } } },
      select: {
        sectionId: true,
        periodNo: true,
        section: { select: { classId: true, covers: { where: { date: on }, select: { periodNo: true, coverId: true } } } },
      },
    }),
    tx.periodCover.findMany({
      where: { schoolId, coverId: membershipId, date: on, periodNo: { gt: 0 }, section: { class: { periodAttendance: true, sessionId: cal.session.id } } },
      select: { sectionId: true, periodNo: true, section: { select: { classId: true } } },
    }),
  ]);
  const mine = [...own.filter((s) => !s.section.covers.some((c) => c.periodNo === s.periodNo && c.coverId !== membershipId)), ...covering].filter(
    (s) => cal.state(s.section.classId, cal.today).state === "open",
  );
  if (!mine.length) return [];
  const rolls = await tx.periodRoll.findMany({
    where: { schoolId, date: on, sectionId: { in: [...new Set(mine.map((s) => s.sectionId))] } },
    select: { sectionId: true, periodNo: true, absent: true },
  });
  const seen = new Set<string>();
  return mine
    .filter((s) => {
      const k = `${s.sectionId}:${s.periodNo}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((s) => {
      const r = rolls.find((x) => x.sectionId === s.sectionId && x.periodNo === s.periodNo);
      return { sectionId: s.sectionId, periodNo: s.periodNo, taken: !!r, missing: r?.absent ?? 0 };
    })
    .sort((a, b) => a.periodNo - b.periodNo);
}
