import { z } from "zod";
import { IsoDate, IsoDateTime } from "./common";

/*
 * Module 7: daily attendance. A section's register for a day starts with
 * everyone present; the class teacher taps the few who are absent, late or
 * on leave. They can change it until the school day ends; after that only
 * someone who may correct past days can, and every correction is audited.
 * Parents hear of an absence the same day, a few minutes after the register
 * settles, so a slip of the finger is fixed before anyone is told.
 */

export const AttendanceStatus = z.enum(["present", "absent", "late", "leave"]);
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { present: "Present", absent: "Absent", late: "Late", leave: "On leave" };
/** One letter for registers and exports. */
export const ATTENDANCE_LETTER: Record<AttendanceStatus, string> = { present: "P", absent: "A", late: "L", leave: "LV" };
/** Minutes a register settles before parents are told of an absence. */
export const ABSENCE_ALERT_GRACE_MIN = 5;

/** Present and late count as attended; leave days are left out of the percentage. */
export function attendancePercent(c: { present: number; absent: number; late: number; leave?: number }) {
  const days = c.present + c.late + c.absent;
  return days ? Math.round(((c.present + c.late) / days) * 1000) / 10 : null;
}

/**
 * The state of a day for a section: open to mark; a holiday or a day off
 * (not a school day for its wing); in the future; outside the academic year.
 */
export const DayState = z.enum(["open", "holiday", "off", "future", "outside"]);
export type DayState = z.infer<typeof DayState>;

export const Counts = z.object({
  present: z.number().int(),
  absent: z.number().int(),
  late: z.number().int(),
  leave: z.number().int(),
  total: z.number().int(),
});
export type Counts = z.infer<typeof Counts>;

export const RegisterStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  rollNo: z.number().int().nullable(),
  admissionNo: z.string(),
  photoUrl: z.string().nullable(),
  /** null: the register isn't marked yet (shown as present) */
  status: AttendanceStatus.nullable(),
  note: z.string().nullable(),
  /** the parents have been told of this absence */
  alerted: z.boolean(),
  /** approved leave covers this day: an unmarked register starts the student at Leave */
  onLeave: z.object({ reason: z.string().nullable() }).nullable(),
});
export type RegisterStudent = z.infer<typeof RegisterStudent>;

export const Register = z.object({
  section: z.object({ id: z.uuid(), label: z.string(), classTeacher: z.string().nullable() }),
  date: IsoDate,
  today: IsoDate,
  state: DayState,
  /** why it can't be marked: the holiday's name, "Sunday is not a school day", … */
  reason: z.string().nullable(),
  /** this person may save it now */
  canEdit: z.boolean(),
  /** a correction of a past day: saving it is written to the audit log */
  correcting: z.boolean(),
  marked: z.object({ by: z.string().nullable(), at: IsoDateTime, changedAt: IsoDateTime.nullable() }).nullable(),
  counts: Counts,
  students: z.array(RegisterStudent),
});
export type Register = z.infer<typeof Register>;

/** Everyone not listed is present. */
export const SaveRegister = z.object({
  marks: z
    .array(
      z.object({
        studentId: z.uuid(),
        status: z.enum(["absent", "late", "leave"]),
        note: z.string().trim().max(120, "Keep the note under 120 characters.").nullish(),
      }),
    )
    .max(200),
});
export type SaveRegister = z.input<typeof SaveRegister>;

/* ------------------------------------------------------------- today */

export const SectionDay = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  classTeacher: z.string().nullable(),
  state: DayState,
  reason: z.string().nullable(),
  marked: z.boolean(),
  markedAt: IsoDateTime.nullable(),
  markedBy: z.string().nullable(),
  counts: Counts,
  /** this person may mark it (the class teacher, or anyone who marks every class) */
  canMark: z.boolean(),
});
export type SectionDay = z.infer<typeof SectionDay>;

export const Absentee = z.object({
  studentId: z.uuid(),
  name: z.string(),
  section: z.string(),
  sectionId: z.uuid(),
  status: z.enum(["absent", "late", "leave"]),
  note: z.string().nullable(),
  /** school days in a row absent, today included */
  streak: z.number().int(),
  alerted: z.boolean(),
});
export type Absentee = z.infer<typeof Absentee>;

export const AttendanceToday = z.object({
  date: IsoDate,
  today: IsoDate,
  sections: z.array(SectionDay),
  totals: Counts.extend({ sections: z.number().int(), marked: z.number().int(), open: z.number().int() }),
  absentees: z.array(Absentee),
});
export type AttendanceToday = z.infer<typeof AttendanceToday>;

/* ------------------------------------------------------------- month views */

export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month like 2026-12.");

export const MonthDay = z.object({ date: IsoDate, state: DayState, reason: z.string().nullable(), marked: z.boolean() });
export type MonthDay = z.infer<typeof MonthDay>;

export const MonthStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  rollNo: z.number().int().nullable(),
  /** one per day of the month: P, A, L, LV, or "" for no mark */
  marks: z.array(z.string()),
  present: z.number().int(),
  absent: z.number().int(),
  late: z.number().int(),
  leave: z.number().int(),
  percent: z.number().nullable(),
});
export type MonthStudent = z.infer<typeof MonthStudent>;

export const SectionMonth = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  month: Month,
  days: z.array(MonthDay),
  students: z.array(MonthStudent),
  /** school days in the month up to today, and how many were marked */
  schoolDays: z.number().int(),
  markedDays: z.number().int(),
  percent: z.number().nullable(),
});
export type SectionMonth = z.infer<typeof SectionMonth>;

/** A child's month for the app: each day's mark and why a day had none. */
export const MyAttendance = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string() }),
  month: Month,
  days: z.array(
    MonthDay.extend({
      status: AttendanceStatus.nullable(),
      note: z.string().nullable(),
      /** the section's class tests and the papers of sent date sheets on that day (where the school has exams) */
      events: z.array(z.object({ kind: z.enum(["test", "exam"]), title: z.string() })),
    }),
  ),
  summary: Counts.extend({ percent: z.number().nullable() }),
  year: Counts.extend({ percent: z.number().nullable() }),
  /** the first and last months of the year, for the month picker */
  from: Month,
  to: Month,
});
export type MyAttendance = z.infer<typeof MyAttendance>;
