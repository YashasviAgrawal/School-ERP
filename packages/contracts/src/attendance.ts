import { z } from "zod";
import { FamilyYear, IsoDate, IsoDateTime } from "./common";
import { Hhmm } from "./timetable";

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
  section: z.object({
    id: z.uuid(),
    label: z.string(),
    classTeacher: z.string().nullable(),
    /** the class also takes attendance every period */
    periodAttendance: z.boolean().default(false),
  }),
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
  /** a class that takes attendance every period: the day's periods and how many rolls are taken */
  periods: z.object({ taken: z.number().int(), total: z.number().int() }).nullable().default(null),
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
  /** present at the morning register but missing from a period since */
  missed: z.array(z.lazy(() => MissedPeriods)).default([]),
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

/** Below this attendance a student is short (the usual board rule), shown in red and listed on the report. */
export const ATTENDANCE_SHORT_OF = 75;

/** One section's month on the school-wide report. */
export const ReportSection = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  classTeacher: z.string().nullable(),
  /** on the roll now */
  students: z.number().int(),
  /** school days in the month up to today, and how many were marked */
  schoolDays: z.number().int(),
  markedDays: z.number().int(),
  counts: Counts,
  percent: z.number().nullable(),
  /** students below the line */
  short: z.number().int(),
});
export type ReportSection = z.infer<typeof ReportSection>;

export const ShortStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  section: z.string(),
  sectionId: z.uuid(),
  present: z.number().int(),
  absent: z.number().int(),
  late: z.number().int(),
  leave: z.number().int(),
  percent: z.number(),
});
export type ShortStudent = z.infer<typeof ShortStudent>;

/** The design's attendance "Reports" in the admin panel: the whole school's month, section by section, and who is short. */
export const AttendanceReport = z.object({
  month: Month,
  today: IsoDate,
  shortOf: z.number().int(),
  totals: Counts.extend({
    percent: z.number().nullable(),
    /** registers due in the month so far (open school days times sections with students) and those marked */
    registers: z.number().int(),
    marked: z.number().int(),
    short: z.number().int(),
  }),
  sections: z.array(ReportSection),
  /** lowest first */
  short: z.array(ShortStudent),
});
export type AttendanceReport = z.infer<typeof AttendanceReport>;

/** A child's month for the app: each day's mark and why a day had none. */
export const MyAttendance = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string() }),
  /** the year shown (this year unless another was picked, or a leaver's last year) */
  session: FamilyYear.nullable().default(null),
  /** the child has left: the leaving day; nothing after it is shown */
  leftOn: IsoDate.nullable().default(null),
  month: Month,
  days: z.array(
    MonthDay.extend({
      status: AttendanceStatus.nullable(),
      note: z.string().nullable(),
      /** the section's class tests and the papers of sent date sheets on that day (where the school has exams) */
      events: z.array(z.object({ kind: z.enum(["test", "exam"]), title: z.string() })),
      /** periods missed that day after being marked present in the morning (classes that take every period) */
      missed: z.array(z.object({ periodNo: z.number().int(), subject: z.string().nullable() })).default([]),
    }),
  ),
  summary: Counts.extend({ percent: z.number().nullable() }),
  year: Counts.extend({ percent: z.number().nullable() }),
  /** the first and last months of the year, for the month picker */
  from: Month,
  to: Month,
});
export type MyAttendance = z.infer<typeof MyAttendance>;

/* ------------------------------------------------------------- every period */

/*
 * In a class that takes attendance every period, the morning register stays
 * the day's attendance (the month, the percentage, the absence alert). Each
 * period's teacher also takes a roll call, which starts from the morning
 * register: a child absent or on leave this morning starts the same, everyone
 * else present. A child who was there in the morning but not in a period is
 * "missed", and their parents hear of it a few minutes later, once.
 */

/** A period of a section's day, as the timetable has it, and its roll. */
export const PeriodSlot = z.object({
  periodNo: z.number().int(),
  starts: Hhmm.nullable(),
  ends: Hhmm.nullable(),
  /** the subject, or the period's label ("Library") */
  subject: z.string().nullable(),
  /** the teacher the timetable gives the period */
  teacher: z.string().nullable(),
  /** a colleague covering it today for an absent teacher */
  cover: z.string().nullable(),
  taken: z.object({ by: z.string().nullable(), at: IsoDateTime, changedAt: IsoDateTime.nullable() }).nullable(),
  counts: Counts,
  /** this person may take or change this roll now */
  canTake: z.boolean(),
});
export type PeriodSlot = z.infer<typeof PeriodSlot>;

export const PeriodRollStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  rollNo: z.number().int().nullable(),
  admissionNo: z.string(),
  photoUrl: z.string().nullable(),
  /** the morning register's mark (null: not marked yet) */
  morning: AttendanceStatus.nullable(),
  /** this period's mark; null until the roll is taken */
  status: AttendanceStatus.nullable(),
  /** where the roll starts for this child before it is taken */
  start: AttendanceStatus,
  /** the parents were told the child missed this period */
  alerted: z.boolean(),
});
export type PeriodRollStudent = z.infer<typeof PeriodRollStudent>;

/** One period's roll call. */
export const PeriodRoll = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  date: IsoDate,
  today: IsoDate,
  state: DayState,
  reason: z.string().nullable(),
  period: PeriodSlot,
  /** a correction of a past day: saving it is written to the audit log */
  correcting: z.boolean(),
  /** the morning register has been marked */
  registerMarked: z.boolean(),
  students: z.array(PeriodRollStudent),
});
export type PeriodRoll = z.infer<typeof PeriodRoll>;

/** Everyone not listed was there for the period. */
export const SavePeriodRoll = z.object({
  marks: z.array(z.object({ studentId: z.uuid(), status: z.enum(["absent", "late", "leave"]) })).max(200),
});
export type SavePeriodRoll = z.input<typeof SavePeriodRoll>;

/** A section's day, period by period: who was where. */
export const SectionPeriods = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  date: IsoDate,
  today: IsoDate,
  state: DayState,
  reason: z.string().nullable(),
  periods: z.array(PeriodSlot),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      morning: AttendanceStatus.nullable(),
      /** one per period, in the order of periods; null where the roll isn't taken */
      periods: z.array(AttendanceStatus.nullable()),
      /** periods missed after being there in the morning */
      missed: z.number().int(),
    }),
  ),
});
export type SectionPeriods = z.infer<typeof SectionPeriods>;

/** A child who was at the morning register but missing from one or more periods. */
export const MissedPeriods = z.object({
  studentId: z.uuid(),
  name: z.string(),
  section: z.string(),
  sectionId: z.uuid(),
  periods: z.array(z.object({ periodNo: z.number().int(), subject: z.string().nullable() })),
  /** the parents have been told */
  alerted: z.boolean(),
});
export type MissedPeriods = z.infer<typeof MissedPeriods>;

/** A teacher's roll for a period of theirs today, in a class that takes every period. */
export const RollState = z.object({ sectionId: z.uuid(), periodNo: z.number().int(), taken: z.boolean(), missing: z.number().int() });
export type RollState = z.infer<typeof RollState>;

/** "period 5" / "periods 4 and 5" / "periods 2, 4 and 5" */
export function periodList(nos: number[]) {
  const s = [...nos].sort((a, b) => a - b).map(String);
  if (s.length <= 1) return `period ${s[0] ?? ""}`.trim();
  return `periods ${s.slice(0, -1).join(", ")} and ${s[s.length - 1]}`;
}
