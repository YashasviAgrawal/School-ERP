import { date, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { id } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { academicSessions, sections } from "@/server/core/academics/schema";
import { staff, students } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";

export const ATTENDANCE_STATUSES = ["present", "absent", "late", "leave"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/**
 * "Attendance was taken for this section on this day" — once per section per day.
 * Holds the counts so dashboards don't scan every record, and who marked / last changed it.
 */
export const attendanceDays = pgTable(
  "attendance_days",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    sectionId: uuid().notNull(),
    date: date().notNull(),
    present: integer().notNull().default(0),
    absent: integer().notNull().default(0),
    late: integer().notNull().default(0),
    leave: integer().notNull().default(0),
    markedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    markedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("attendance_days_school_id_uq").on(t.schoolId, t.id),
    unique("attendance_days_section_date_uq").on(t.sectionId, t.date),
    index("attendance_days_school_date_idx").on(t.schoolId, t.date),
    tenantFk("fk_attendance_days_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_attendance_days_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
  ],
);

/**
 * One status per student per day (doc: section, student, date unique together).
 * `source = 'leave'` rows are written ahead of time by an approved leave request and
 * show up pre-filled as Leave when the teacher opens the register.
 */
export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    sectionId: uuid().notNull(),
    studentId: uuid().notNull(),
    date: date().notNull(),
    status: text({ enum: ATTENDANCE_STATUSES }).notNull(),
    source: text({ enum: ["marked", "leave"] }).notNull().default("marked"),
    note: text(),
    markedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    markedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** when the family was told about an absence (so an edit never alerts twice) */
    alertedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("attendance_records_school_id_uq").on(t.schoolId, t.id),
    unique("attendance_records_student_date_uq").on(t.studentId, t.date),
    index("attendance_records_section_date_idx").on(t.sectionId, t.date),
    index("attendance_records_student_idx").on(t.schoolId, t.sessionId, t.studentId),
    tenantFk("fk_attendance_records_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_attendance_records_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_attendance_records_student", t.schoolId, t.studentId, students.schoolId, students.id),
  ],
);

/**
 * Who takes a section's register on one day when its class teacher is away (Timetable →
 * Substitutions). The cover marks that day's register as the class teacher would, and
 * nothing else of the class.
 */
export const attendanceCovers = pgTable(
  "attendance_covers",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    sectionId: uuid().notNull(),
    date: date().notNull(),
    staffId: uuid().notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("attendance_covers_school_id_uq").on(t.schoolId, t.id),
    unique("attendance_covers_section_date_uq").on(t.sectionId, t.date),
    index("attendance_covers_staff_idx").on(t.schoolId, t.staffId, t.date),
    tenantFk("fk_attendance_covers_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_attendance_covers_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_attendance_covers_staff", t.schoolId, t.staffId, staff.schoolId, staff.id),
  ],
);
