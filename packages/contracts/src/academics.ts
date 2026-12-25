import { z } from "zod";
import { IsoDate } from "./common";

/*
 * Module 5: the academic structure. A school has academic years; each year
 * has classes in the school's order, each class has sections and subjects,
 * and teachers are assigned to sections (class teacher) or to a subject in a
 * section (subject teacher). "Own classes only" permissions follow those
 * assignments in the current year.
 */

/** The Indian academic year a date falls in: April to March, named "2026-27". */
export function academicYearOf(date: Date | string) {
  const d = typeof date === "string" ? new Date(`${date.slice(0, 10)}T00:00:00Z`) : date;
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { name: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, startsOn: `${y}-04-01`, endsOn: `${y + 1}-03-31` };
}

/** Today's date (YYYY-MM-DD) where the school is, so a year or a day turns over at its midnight. */
export function todayIn(timeZone = "Asia/Kolkata", now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The usual classes of an Indian school, in order, for the quick set-up. */
export const STANDARD_CLASSES = ["Nursery", "LKG", "UKG", ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`)] as const;
/** Subjects most schools start from; the school edits the list. */
export const STANDARD_SUBJECTS = [
  "English",
  "Hindi",
  "Mathematics",
  "Environmental Studies",
  "Science",
  "Social Science",
  "Sanskrit",
  "Computer Science",
  "General Knowledge",
  "Art",
  "Music",
  "Physical Education",
] as const;

const Name = (what: string, max = 40) => z.string().trim().min(1, `Enter the ${what}.`).max(max, `Keep the ${what} under ${max} characters.`);

export const SessionStatus = z.enum(["upcoming", "current", "closed"]);
export type SessionStatus = z.infer<typeof SessionStatus>;

export const SessionView = z.object({
  id: z.uuid(),
  name: z.string(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  status: SessionStatus,
  classes: z.number().int(),
  students: z.number().int(),
});
export type SessionView = z.infer<typeof SessionView>;

export const CreateSession = z
  .object({
    name: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, "Name the year like 2027-28."),
    startsOn: IsoDate,
    endsOn: IsoDate,
  })
  .refine((v) => v.endsOn > v.startsOn, { message: "The year must end after it starts.", path: ["endsOn"] });
export type CreateSession = z.infer<typeof CreateSession>;

export const SubjectKind = z.enum(["scholastic", "co_scholastic"]);
export type SubjectKind = z.infer<typeof SubjectKind>;
export const SUBJECT_KIND_LABEL: Record<SubjectKind, string> = { scholastic: "Marks subject", co_scholastic: "Grade-only activity" };

export const SubjectView = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string().nullable(),
  kind: SubjectKind,
  active: z.boolean(),
  /** classes that teach it this year */
  classes: z.number().int(),
});
export type SubjectView = z.infer<typeof SubjectView>;

export const CreateSubject = z.object({
  name: Name("subject name", 60),
  code: z
    .string()
    .trim()
    .max(12, "Keep the code under 12 characters.")
    .transform((v) => v.toUpperCase() || null)
    .nullable()
    .optional(),
  kind: SubjectKind.default("scholastic"),
});
export type CreateSubject = z.input<typeof CreateSubject>;
export const UpdateSubject = z.object({
  name: Name("subject name", 60).optional(),
  code: CreateSubject.shape.code,
  kind: SubjectKind.optional(),
  active: z.boolean().optional(),
});
export type UpdateSubject = z.input<typeof UpdateSubject>;

export const PersonBrief = z.object({ membershipId: z.uuid(), name: z.string() });
export type PersonBrief = z.infer<typeof PersonBrief>;

export const SectionView = z.object({
  id: z.uuid(),
  name: z.string(),
  room: z.string().nullable(),
  capacity: z.number().int().nullable(),
  students: z.number().int(),
  classTeacher: PersonBrief.nullable(),
  /** subject id → its teacher in this section */
  subjectTeachers: z.record(z.string(), PersonBrief),
});
export type SectionView = z.infer<typeof SectionView>;

export const ClassSubjectView = z.object({ subjectId: z.uuid(), name: z.string(), kind: SubjectKind, periodsPerWeek: z.number().int().nullable() });
export type ClassSubjectView = z.infer<typeof ClassSubjectView>;

export const ClassView = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  /** attendance is taken every period as well as the morning register */
  periodAttendance: z.boolean(),
  sections: z.array(SectionView),
  subjects: z.array(ClassSubjectView),
});
export type ClassView = z.infer<typeof ClassView>;

/** Everything the set-up screens show for one year, in one answer. */
export const Structure = z.object({
  session: SessionView,
  classes: z.array(ClassView),
  subjects: z.array(SubjectView),
});
export type Structure = z.infer<typeof Structure>;

const SectionName = z
  .string()
  .trim()
  .min(1, "Enter the section name.")
  .max(20, "Keep the section name under 20 characters.")
  .transform((v) => (v.length <= 2 ? v.toUpperCase() : v));

export const CreateClass = z.object({
  sessionId: z.uuid().optional(),
  name: Name("class name"),
  /** section names to add at once, e.g. ["A", "B"] */
  sections: z.array(SectionName).max(26).default(["A"]),
  subjectIds: z.array(z.uuid()).max(40).default([]),
});
export type CreateClass = z.input<typeof CreateClass>;
export const UpdateClass = z.object({
  name: Name("class name").optional(),
  position: z.number().int().min(0).max(1000).optional(),
  /** take attendance every period as well as the morning register */
  periodAttendance: z.boolean().optional(),
});
export type UpdateClass = z.infer<typeof UpdateClass>;
export const ReorderClasses = z.object({ classIds: z.array(z.uuid()).min(1).max(100) });
export type ReorderClasses = z.infer<typeof ReorderClasses>;

export const CreateSection = z.object({
  name: SectionName,
  room: z.string().trim().max(30).nullable().optional(),
  capacity: z.number().int().min(1).max(500).nullable().optional(),
});
export type CreateSection = z.input<typeof CreateSection>;
export const UpdateSection = CreateSection.partial();
export type UpdateSection = z.input<typeof UpdateSection>;

export const SetClassSubjects = z.object({
  subjects: z.array(z.object({ subjectId: z.uuid(), periodsPerWeek: z.number().int().min(0).max(60).nullable().optional() })).max(40),
});
export type SetClassSubjects = z.input<typeof SetClassSubjects>;

/** A new school's classes, sections and subjects in one go. */
export const QuickSetup = z.object({
  sessionId: z.uuid().optional(),
  classes: z.array(Name("class name")).min(1, "Pick at least one class.").max(30),
  sections: z.array(SectionName).min(1, "Add at least one section.").max(10),
  subjects: z.array(Name("subject name", 60)).max(30).default([]),
});
export type QuickSetup = z.input<typeof QuickSetup>;
export const QuickSetupResult = z.object({ classes: z.number().int(), sections: z.number().int(), subjects: z.number().int(), skipped: z.array(z.string()) });
export type QuickSetupResult = z.infer<typeof QuickSetupResult>;

/** Staff who can be given classes: everyone with a staff role. */
export const TeacherOption = z.object({
  membershipId: z.uuid(),
  name: z.string(),
  role: z.string(),
  roleColor: z.string(),
  classTeacherOf: z.array(z.string()),
  subjects: z.number().int(),
});
export type TeacherOption = z.infer<typeof TeacherOption>;

export const SetTeacher = z.object({ membershipId: z.uuid().nullable() });
export type SetTeacher = z.infer<typeof SetTeacher>;

export const AssignmentKind = z.enum(["class_teacher", "subject_teacher"]);
export type AssignmentKind = z.infer<typeof AssignmentKind>;

/** One of a teacher's classes: "Class teacher of 6 A" or "Mathematics in 7 B". */
export const MyClass = z.object({
  sectionId: z.uuid(),
  classId: z.uuid(),
  label: z.string(),
  kind: AssignmentKind,
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  students: z.number().int(),
});
export type MyClass = z.infer<typeof MyClass>;

/** "Class 6" + "A" → "6 A"; "UKG" + "A" → "UKG A". */
export function sectionLabel(className: string, sectionName: string) {
  return `${className.replace(/^Class\s+/i, "")} ${sectionName}`;
}

/* ------------------------------------------------------------ rollover */

/*
 * Year rollover, in three steps the school takes at its own pace:
 *   1. set up next year: its classes, sections and subjects copied from this
 *      year (and the teachers, if wanted); anything already there is kept
 *   2. decide for every student: promote to the next class, keep in the same
 *      class (detain), or leave (the last class leaves by default)
 *   3. close the year: next year becomes current, leavers are marked as left
 * Until the year is closed, any decision can be changed.
 */

export const RolloverAction = z.enum(["promote", "detain", "leave"]);
export type RolloverAction = z.infer<typeof RolloverAction>;
export const ROLLOVER_ACTION_LABEL: Record<RolloverAction, string> = { promote: "Promote", detain: "Keep in the same class", leave: "Leaves the school" };

const SectionRef = z.object({ sectionId: z.uuid(), label: z.string() });

export const RolloverStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  rollNo: z.number().int().nullable(),
  /** what has been decided; null while still to decide */
  decision: RolloverAction.nullable(),
  /** where they go next year (promote and detain) */
  to: SectionRef.nullable(),
});
export type RolloverStudent = z.infer<typeof RolloverStudent>;

export const RolloverSection = z.object({
  sectionId: z.uuid(),
  label: z.string(),
  className: z.string(),
  /** where "promote" and "keep" send this section's students by default; null for promote from the last class (they leave) */
  promoteTo: SectionRef.nullable(),
  detainTo: SectionRef.nullable(),
  students: z.array(RolloverStudent),
});
export type RolloverSection = z.infer<typeof RolloverSection>;

export const RolloverPlan = z.object({
  from: SessionView,
  /** next year; null until it is set up */
  to: SessionView.nullable(),
  /** next year's sections, to send a student somewhere other than the default */
  nextSections: z.array(SectionRef.extend({ className: z.string() })),
  sections: z.array(RolloverSection),
  counts: z.object({ students: z.number().int(), promote: z.number().int(), detain: z.number().int(), leave: z.number().int(), pending: z.number().int() }),
});
export type RolloverPlan = z.infer<typeof RolloverPlan>;

export const PrepareRollover = z.object({
  /** also give next year's sections the same class and subject teachers */
  copyTeachers: z.boolean().default(true),
  /** also copy each class's fee plan into next year as a draft, due dates a year on (needs fees.manage) */
  copyFees: z.boolean().default(true),
  /** also copy each class's syllabi, question bank and paper blueprints (needs syllabus.manage, papers.manage) */
  copyTeaching: z.boolean().default(true),
});
export type PrepareRollover = z.input<typeof PrepareRollover>;

export const RolloverMoves = z.object({
  moves: z
    .array(
      z.object({
        studentId: z.uuid(),
        action: RolloverAction,
        /** a section of next year; left out, the default for the action */
        sectionId: z.uuid().optional(),
      }),
    )
    .min(1, "Pick at least one student.")
    .max(3000),
});
export type RolloverMoves = z.infer<typeof RolloverMoves>;

/** Take a decision back (the student is "to decide" again). */
export const UndoRolloverMoves = z.object({ studentIds: z.array(z.uuid()).min(1).max(3000) });
export type UndoRolloverMoves = z.infer<typeof UndoRolloverMoves>;

export const RolloverResult = z.object({
  closed: SessionView,
  current: SessionView,
  promoted: z.number().int(),
  detained: z.number().int(),
  left: z.number().int(),
});
export type RolloverResult = z.infer<typeof RolloverResult>;
