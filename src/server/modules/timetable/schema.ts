import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { academicSessions, sections, subjects } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";

/**
 * A bell schedule belongs to one session. A school usually has one; schools with a
 * junior and a senior wing keep one per wing. Classes listed in `classIds` use it;
 * every other class uses the default schedule.
 */
export const bellSchedules = pgTable(
  "bell_schedules",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    name: text().notNull(),
    isDefault: boolean().notNull().default(false),
    /** classes (not sections) that follow this schedule; empty on the default one */
    classIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    /** ISO weekdays the timetable runs on (1 = Monday … 6 = Saturday) */
    days: integer().array().notNull().default(sql`'{1,2,3,4,5,6}'::int[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("bell_schedules_school_id_uq").on(t.schoolId, t.id),
    unique("bell_schedules_name_uq").on(t.sessionId, t.name),
    index("bell_schedules_session_idx").on(t.schoolId, t.sessionId),
    tenantFk("fk_bell_schedules_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
  ],
);

/**
 * The rows of a bell schedule, in order: teaching periods (numbered 1, 2, 3…) and
 * breaks between them (assembly, short break, lunch). Times are "HH:MM", school time.
 */
export const bellPeriods = pgTable(
  "bell_periods",
  {
    id: id(),
    schoolId: uuid().notNull(),
    scheduleId: uuid().notNull(),
    position: integer().notNull(),
    kind: text({ enum: ["period", "break"] }).notNull(),
    /** 1-based number of a teaching period; null for a break */
    periodNo: integer(),
    label: text(),
    startTime: text().notNull(),
    endTime: text().notNull(),
  },
  (t) => [
    unique("bell_periods_position_uq").on(t.scheduleId, t.position),
    check("bell_periods_kind_ck", sql`(${t.kind} = 'period') = (${t.periodNo} IS NOT NULL)`),
    check("bell_periods_time_ck", sql`${t.endTime} > ${t.startTime}`),
    tenantFk("fk_bell_periods_schedule", t.schoolId, t.scheduleId, bellSchedules.schoolId, bellSchedules.id),
  ],
);

/**
 * One cell of a section's weekly timetable: which subject, and who teaches it, in
 * period N on a weekday. A free period has neither; an activity ("Games", "Library")
 * has a label. The rule that a teacher can't be in two places at once is checked in
 * the service, by time, so it also holds across wings with different bell times.
 */
export const timetableSlots = pgTable(
  "timetable_slots",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    sectionId: uuid().notNull(),
    day: integer().notNull(),
    periodNo: integer().notNull(),
    subjectId: uuid(),
    staffId: uuid(),
    label: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("timetable_slots_school_id_uq").on(t.schoolId, t.id),
    unique("timetable_slots_cell_uq").on(t.sectionId, t.day, t.periodNo),
    index("timetable_slots_teacher_idx").on(t.schoolId, t.sessionId, t.staffId, t.day),
    check("timetable_slots_day_ck", sql`${t.day} BETWEEN 1 AND 7`),
    tenantFk("fk_timetable_slots_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_timetable_slots_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_timetable_slots_subject", t.schoolId, t.subjectId, subjects.schoolId, subjects.id),
    tenantFk("fk_timetable_slots_staff", t.schoolId, t.staffId, staff.schoolId, staff.id),
  ],
);
