import { and, eq, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { enrollments, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { calendarEvents } from "@/server/core/calendar/schema";
import { attendanceDays, attendanceRecords } from "@/server/modules/attendance/schema";
import { isWeeklyOff } from "@/server/core/calendar";
import { addDays, todayISO } from "@/lib/dates";
import { rng } from "./data";
import type { SeededSchool } from "./core";

type Item = { type: "holiday" | "event" | "ptm"; title: string; start: string; end?: string; time?: [string, string]; description?: string; sections?: string[] };

/** The 2026-27 calendar both demo schools share (dates are the usual North-India ones). */
const CALENDAR: Item[] = [
  { type: "holiday", title: "Independence Day", start: "2026-08-15" },
  { type: "holiday", title: "Janmashtami", start: "2026-09-04" },
  { type: "holiday", title: "Gandhi Jayanti", start: "2026-10-02" },
  { type: "ptm", title: "First-term PTM", start: "2026-10-10", time: ["09:00", "12:00"], description: "Meet the class teacher to discuss the first-term results." },
  { type: "holiday", title: "Dussehra", start: "2026-10-20" },
  { type: "holiday", title: "Diwali break", start: "2026-11-07", end: "2026-11-11", description: "School reopens on Thursday, 12 November." },
  { type: "holiday", title: "Guru Nanak Jayanti", start: "2026-11-24" },
  { type: "event", title: "Science exhibition", start: "2026-12-12", time: ["10:00", "13:00"], description: "Students of classes 6–10 show their projects. Parents are welcome." },
  { type: "event", title: "Planetarium field trip", start: "2026-12-15", time: ["08:30", "14:00"], description: "Bring a packed lunch and the signed consent slip.", sections: ["7-A", "7-B"] },
  { type: "event", title: "Annual Sports Day", start: "2026-12-18", time: ["08:00", "13:00"], description: "Sports uniform. Parents can watch the finals from 11 AM." },
  { type: "ptm", title: "Mid-year PTM", start: "2026-12-19", time: ["09:00", "12:30"], description: "Collect the progress report and meet subject teachers." },
  { type: "event", title: "Christmas celebration", start: "2026-12-24", time: ["10:00", "12:00"] },
  { type: "holiday", title: "Christmas", start: "2026-12-25" },
  { type: "holiday", title: "Winter break", start: "2026-12-28", end: "2027-01-02", description: "School reopens on Monday, 4 January." },
  { type: "event", title: "Annual Day", start: "2027-01-23", time: ["17:00", "20:00"], description: "Cultural programme in the school auditorium." },
  { type: "holiday", title: "Republic Day", start: "2027-01-26" },
  { type: "holiday", title: "Holi", start: "2027-03-22", end: "2027-03-23" },
];

async function seedCalendar(tx: Tx, school: SeededSchool, createdBy: string) {
  await tx.insert(calendarEvents).values(
    CALENDAR.map((c) => ({
      schoolId: school.id,
      sessionId: school.currentSessionId,
      type: c.type,
      title: c.title,
      description: c.description ?? null,
      startDate: c.start,
      endDate: c.end ?? c.start,
      startTime: c.time?.[0] ?? null,
      endTime: c.time?.[1] ?? null,
      sectionIds: c.sections ? c.sections.map((l) => school.sectionsByLabel.get(l)?.id).filter((x): x is string => !!x) : null,
      createdBy,
    })),
  );
}

function holidaySet() {
  const out = new Set<string>();
  for (const c of CALENDAR) if (c.type === "holiday") for (let d = c.start; d <= (c.end ?? c.start); d = addDays(d, 1)) out.add(d);
  return out;
}

/**
 * About five weeks of registers before today, in every section, by each class teacher.
 * A few students miss school often so the defaulters list has someone in it. Today is
 * taken in most sections but left open in 7-B, so the demo teacher can mark it herself.
 */
async function seedHistory(tx: Tx, school: SeededSchool, opts: { days: number; leaveTodayOpen: string[]; chronic: number; seed: number }) {
  const today = todayISO();
  const rand = rng(opts.seed);
  const holidays = holidaySet();
  const dates: string[] = [];
  for (let d = addDays(today, -1); dates.length < opts.days && d >= "2026-04-01"; d = addDays(d, -1)) {
    if (!holidays.has(d) && !isWeeklyOff(d, "sun")) dates.unshift(d);
  }
  const todayOpen = !holidays.has(today) && !isWeeklyOff(today, "sun");

  const cts = await tx
    .select({ sectionId: teacherAssignments.sectionId, userId: staff.userId })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .where(and(eq(teacherAssignments.schoolId, school.id), eq(teacherAssignments.sessionId, school.currentSessionId), isNull(teacherAssignments.subjectId)));
  const ctOf = new Map(cts.map((c) => [c.sectionId, c.userId]));
  const roster = await tx
    .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId, fromDate: enrollments.fromDate })
    .from(enrollments)
    .where(and(eq(enrollments.schoolId, school.id), eq(enrollments.sessionId, school.currentSessionId), eq(enrollments.status, "active")));
  const bySection = new Map<string, typeof roster>();
  for (const r of roster) bySection.set(r.sectionId, [...(bySection.get(r.sectionId) ?? []), r]);

  // how likely each student is to be away on a given day
  const risk = new Map<string, number>();
  for (const r of roster) risk.set(r.studentId, rand() < opts.chronic ? 0.2 + rand() * 0.15 : 0.01 + rand() * 0.04);

  const open = new Set(opts.leaveTodayOpen.map((l) => school.sectionsByLabel.get(l)?.id).filter(Boolean));
  const days: (typeof attendanceDays.$inferInsert)[] = [];
  const records: (typeof attendanceRecords.$inferInsert)[] = [];
  for (const [sectionId, kids] of bySection) {
    const teacher = ctOf.get(sectionId) ?? null;
    const sectionDates = todayOpen && !open.has(sectionId) ? [...dates, today] : dates;
    for (const date of sectionDates) {
      const c = { present: 0, absent: 0, late: 0, leave: 0 };
      const minute = 5 + Math.floor(rand() * 40);
      const at = new Date(`${date}T09:${String(minute).padStart(2, "0")}:00+05:30`);
      for (const k of kids) {
        if (k.fromDate > date) continue;
        const r = rand();
        const p = risk.get(k.studentId)!;
        const status = r < p ? "absent" : r < p + 0.02 ? "late" : r < p + 0.03 ? "leave" : "present";
        c[status]++;
        records.push({ schoolId: school.id, sessionId: school.currentSessionId, sectionId, studentId: k.studentId, date, status, source: "marked", markedBy: teacher, markedAt: at });
      }
      days.push({ schoolId: school.id, sessionId: school.currentSessionId, sectionId, date, ...c, markedBy: teacher, markedAt: at });
    }
  }
  for (let i = 0; i < days.length; i += 1000) await tx.insert(attendanceDays).values(days.slice(i, i + 1000));
  for (let i = 0; i < records.length; i += 2000) await tx.insert(attendanceRecords).values(records.slice(i, i + 2000));
  return { days: days.length, records: records.length };
}

export async function seedCalendarAndAttendance(tx: Tx, a: SeededSchool, b: SeededSchool) {
  await seedCalendar(tx, a, a.staffByEmp.get("EMP001")!.userId);
  await seedCalendar(tx, b, b.staffByEmp.values().next().value!.userId);
  const ra = await seedHistory(tx, a, { days: 24, leaveTodayOpen: ["7-B", "9-A", "10-B"], chronic: 0.04, seed: 707 });
  const rb = await seedHistory(tx, b, { days: 10, leaveTodayOpen: [], chronic: 0.03, seed: 708 });
  console.log(`  attendance: ${ra.days + rb.days} registers, ${ra.records + rb.records} marks`);
}
