import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, numeric, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { academicSessions, classes, sections, subjects } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";

/** marks → grade: the first band whose `min` (a percentage) the score reaches, highest first */
export type GradeBand = { min: number; grade: string; remark?: string | null };

/** Doc: "Each school sets its grading scale (marks to grade)." One scale per school. */
export const gradingScales = pgTable(
  "grading_scales",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    bands: jsonb().$type<GradeBand[]>().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("grading_scales_school_uq").on(t.schoolId)],
);

export const EXAM_STATUS = ["draft", "scheduled", "results_out"] as const;
export type ExamStatus = (typeof EXAM_STATUS)[number];

/**
 * A school-wide term exam (Half-yearly, Annual): the classes it covers and its weight in
 * the final result. `scheduled` once the date sheet is published, `results_out` once
 * every covered section's results are published.
 */
export const exams = pgTable(
  "exams",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    name: text().notNull(),
    classIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    /** share of the final result, in percent */
    weight: integer().notNull().default(0),
    status: text({ enum: EXAM_STATUS }).notNull().default("draft"),
    dateSheetPublishedAt: timestamp({ withTimezone: true }),
    resultsPublishedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("exams_school_id_uq").on(t.schoolId, t.id),
    unique("exams_name_uq").on(t.sessionId, t.name),
    check("exams_weight_ck", sql`${t.weight} BETWEEN 0 AND 100`),
    tenantFk("fk_exams_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
  ],
);

/** One row of a date sheet: a class's paper in one subject. Sections get their own assessment. */
export const examPapers = pgTable(
  "exam_papers",
  {
    id: id(),
    schoolId: uuid().notNull(),
    examId: uuid().notNull(),
    classId: uuid().notNull(),
    subjectId: uuid().notNull(),
    date: date().notNull(),
    startTime: text(),
    endTime: text(),
    maxMarks: numeric({ precision: 6, scale: 2, mode: "number" }).notNull(),
    passingMarks: numeric({ precision: 6, scale: 2, mode: "number" }),
    syllabus: text(),
  },
  (t) => [
    unique("exam_papers_school_id_uq").on(t.schoolId, t.id),
    unique("exam_papers_uq").on(t.examId, t.classId, t.subjectId),
    check("exam_papers_marks_ck", sql`${t.maxMarks} > 0 AND (${t.passingMarks} IS NULL OR ${t.passingMarks} <= ${t.maxMarks})`),
    tenantFk("fk_exam_papers_exam", t.schoolId, t.examId, exams.schoolId, exams.id),
    tenantFk("fk_exam_papers_class", t.schoolId, t.classId, classes.schoolId, classes.id),
    tenantFk("fk_exam_papers_subject", t.schoolId, t.subjectId, subjects.schoolId, subjects.id),
  ],
);

export const ASSESSMENT_KINDS = ["test", "exam_paper"] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];

/**
 * The marks sheet moves as a whole: `open` (being entered) → `submitted` → `verified`
 * (only when the school has a check step) → `published`. Sent back = `open` again.
 */
export const SHEET_STATUS = ["open", "submitted", "verified", "published"] as const;
export type SheetStatus = (typeof SHEET_STATUS)[number];

/**
 * Doc: "every mark points to an assessment, which is either a test or an exam paper."
 * A test is created by a teacher for one section and subject; an exam paper is the
 * date-sheet row for one section.
 */
export const assessments = pgTable(
  "assessments",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    kind: text({ enum: ASSESSMENT_KINDS }).notNull(),
    examId: uuid(),
    paperId: uuid(),
    sectionId: uuid().notNull(),
    subjectId: uuid().notNull(),
    title: text().notNull(),
    date: date().notNull(),
    startTime: text(),
    endTime: text(),
    maxMarks: numeric({ precision: 6, scale: 2, mode: "number" }).notNull(),
    passingMarks: numeric({ precision: 6, scale: 2, mode: "number" }),
    syllabus: text(),
    status: text({ enum: SHEET_STATUS }).notNull().default("open"),
    /** why a checker sent the sheet back */
    returnNote: text(),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    submittedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    submittedAt: timestamp({ withTimezone: true }),
    verifiedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp({ withTimezone: true }),
    publishedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    publishedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("assessments_school_id_uq").on(t.schoolId, t.id),
    unique("assessments_paper_section_uq").on(t.paperId, t.sectionId),
    index("assessments_section_date_idx").on(t.schoolId, t.sectionId, t.date),
    index("assessments_exam_idx").on(t.schoolId, t.examId),
    check("assessments_kind_ck", sql`(${t.kind} = 'test') = (${t.examId} IS NULL AND ${t.paperId} IS NULL)`),
    check("assessments_marks_ck", sql`${t.maxMarks} > 0 AND (${t.passingMarks} IS NULL OR ${t.passingMarks} <= ${t.maxMarks})`),
    tenantFk("fk_assessments_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_assessments_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_assessments_subject", t.schoolId, t.subjectId, subjects.schoolId, subjects.id),
    tenantFk("fk_assessments_exam", t.schoolId, t.examId, exams.schoolId, exams.id),
    tenantFk("fk_assessments_paper", t.schoolId, t.paperId, examPapers.schoolId, examPapers.id),
  ],
);

export const MARK_FLAGS = ["AB", "EX"] as const;
export type MarkFlag = (typeof MARK_FLAGS)[number];

/** One student's mark on one assessment: a number, or AB (absent) / EX (exempt). */
export const marks = pgTable(
  "marks",
  {
    id: id(),
    schoolId: uuid().notNull(),
    assessmentId: uuid().notNull(),
    studentId: uuid().notNull(),
    value: numeric({ precision: 6, scale: 2, mode: "number" }),
    flag: text({ enum: MARK_FLAGS }),
    enteredBy: uuid().references(() => users.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("marks_uq").on(t.assessmentId, t.studentId),
    check("marks_value_or_flag_ck", sql`${t.value} IS NULL OR ${t.flag} IS NULL`),
    check("marks_value_ck", sql`${t.value} IS NULL OR ${t.value} >= 0`),
    tenantFk("fk_marks_assessment", t.schoolId, t.assessmentId, assessments.schoolId, assessments.id),
    tenantFk("fk_marks_student", t.schoolId, t.studentId, students.schoolId, students.id),
  ],
);
