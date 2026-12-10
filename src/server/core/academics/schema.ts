import { sql } from "drizzle-orm";
import { boolean, date, index, integer, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { staff, students } from "@/server/core/people/schema";

/** The academic spine: school → session → class → section/subject → enrollment → assignment. */

export const academicSessions = pgTable(
  "academic_sessions",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    startDate: date().notNull(),
    endDate: date().notNull(),
    status: text({ enum: ["upcoming", "current", "closed"] }).notNull().default("upcoming"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("academic_sessions_school_id_uq").on(t.schoolId, t.id),
    unique("academic_sessions_name_uq").on(t.schoolId, t.name),
    uniqueIndex("academic_sessions_one_current").on(t.schoolId).where(sql`status = 'current'`),
  ],
);

/** Defined once per school and reused every year. */
export const classes = pgTable(
  "classes",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    shortName: text().notNull(),
    displayOrder: integer().notNull().default(0),
    wing: text({ enum: ["pre_primary", "primary", "middle", "secondary", "senior_secondary"] }),
    createdAt: createdAt(),
  },
  (t) => [unique("classes_school_id_uq").on(t.schoolId, t.id), unique("classes_name_uq").on(t.schoolId, t.name)],
);

/** Created per session, because sections can change each year. */
export const sections = pgTable(
  "sections",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    classId: uuid().notNull(),
    name: text().notNull(),
    room: text(),
    capacity: integer(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("sections_school_id_uq").on(t.schoolId, t.id),
    unique("sections_name_uq").on(t.sessionId, t.classId, t.name),
    tenantFk("fk_sections_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_sections_class", t.schoolId, t.classId, classes.schoolId, classes.id),
  ],
);

/** Set per class per session, because the curriculum can change. */
export const subjects = pgTable(
  "subjects",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    classId: uuid().notNull(),
    name: text().notNull(),
    code: text(),
    color: text().notNull().default("#6366f1"),
    isOptional: boolean().notNull().default(false),
    displayOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("subjects_school_id_uq").on(t.schoolId, t.id),
    unique("subjects_name_uq").on(t.sessionId, t.classId, t.name),
    tenantFk("fk_subjects_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_subjects_class", t.schoolId, t.classId, classes.schoolId, classes.id),
  ],
);

/** One student in one section for one session. One active enrollment per student per session. */
export const enrollments = pgTable(
  "enrollments",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    studentId: uuid().notNull(),
    sectionId: uuid().notNull(),
    rollNumber: integer(),
    fromDate: date().notNull(),
    toDate: date(),
    status: text({ enum: ["active", "transferred", "promoted", "detained", "left", "completed"] })
      .notNull()
      .default("active"),
    /**
     * Year-end decision recorded during rollover. The enrollment stays active
     * until the next session is made current, then closes with this status.
     */
    outcome: text({ enum: ["promoted", "detained", "left", "completed"] }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("enrollments_school_id_uq").on(t.schoolId, t.id),
    uniqueIndex("enrollments_one_active").on(t.studentId, t.sessionId).where(sql`status = 'active'`),
    index("enrollments_section_idx").on(t.sectionId, t.status),
    tenantFk("fk_enrollments_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_enrollments_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_enrollments_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
  ],
);

/** A teacher as class teacher of a section (subject NULL) or subject teacher of a subject in a section. */
export const teacherAssignments = pgTable(
  "teacher_assignments",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    staffId: uuid().notNull(),
    sectionId: uuid().notNull(),
    subjectId: uuid(),
    status: text({ enum: ["active", "draft"] }).notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ta_one_class_teacher")
      .on(t.sectionId)
      .where(sql`subject_id IS NULL AND status = 'active'`),
    uniqueIndex("ta_one_subject_teacher")
      .on(t.sectionId, t.subjectId)
      .where(sql`subject_id IS NOT NULL AND status = 'active'`),
    index("ta_staff_idx").on(t.staffId, t.sessionId),
    tenantFk("fk_ta_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_ta_staff", t.schoolId, t.staffId, staff.schoolId, staff.id),
    tenantFk("fk_ta_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_ta_subject", t.schoolId, t.subjectId, subjects.schoolId, subjects.id),
  ],
);
