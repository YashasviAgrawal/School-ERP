import { z } from "zod";
import { IsoDate } from "./common";

/*
 * Module 7: wings, bell timings, the weekly timetable and holidays. A wing
 * (bell schedule) says which days its classes come to school and when each
 * period and break starts; every class follows one wing. Clashes are found
 * by clock time, so a teacher can't be in a junior-wing period and an
 * overlapping senior-wing period on the same day.
 */

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
/** The day number (1 = Monday … 7 = Sunday) of a YYYY-MM-DD date. */
export const dayOfWeek = (date: string) => ((new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** Monday to Saturday: what a school without wings works. */
export const DEFAULT_DAYS = [1, 2, 3, 4, 5, 6];

/** "08:30" ⇄ minutes after midnight. */
export const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:30.");
export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** 08:30 → "8:30 am", 13:05 → "1:05 pm". */
export function clock(hhmm: string) {
  const m = toMinutes(hhmm);
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

const Name = (what: string, max = 40) => z.string().trim().min(1, `Enter the ${what}.`).max(max, `Keep the ${what} under ${max} characters.`);
const DayNo = z.number().int().min(1).max(7);

export const BellKind = z.enum(["period", "break", "assembly"]);
export type BellKind = z.infer<typeof BellKind>;
export const BELL_KIND_LABEL: Record<BellKind, string> = { period: "Period", break: "Break", assembly: "Assembly" };

export const BellRowInput = z.object({
  kind: BellKind,
  label: z.string().trim().max(30, "Keep the label under 30 characters.").nullish(),
  starts: Hhmm,
  ends: Hhmm,
});
export type BellRowInput = z.input<typeof BellRowInput>;

/** A wing as the office saves it: rows in order; periods are numbered 1, 2, 3… from the top. */
export const SaveBellSchedule = z
  .object({
    name: Name("wing's name", 40),
    days: z
      .array(DayNo)
      .min(1, "Pick at least one school day.")
      .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
    rows: z.array(BellRowInput).min(1, "Add at least one period.").max(20, "A day can have up to 20 rows."),
    classIds: z.array(z.uuid()).max(30).default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.rows.some((r) => r.kind === "period")) ctx.addIssue({ code: "custom", path: ["rows"], message: "Add at least one period." });
    v.rows.forEach((r, i) => {
      if (toMinutes(r.ends) <= toMinutes(r.starts)) ctx.addIssue({ code: "custom", path: ["rows", i, "ends"], message: "Ends before it starts." });
      const prev = v.rows[i - 1];
      if (prev && toMinutes(r.starts) < toMinutes(prev.ends))
        ctx.addIssue({ code: "custom", path: ["rows", i, "starts"], message: "Starts before the row above ends." });
    });
  });
export type SaveBellSchedule = z.input<typeof SaveBellSchedule>;

export const BellRow = z.object({ kind: BellKind, periodNo: z.number().int().nullable(), label: z.string().nullable(), starts: Hhmm, ends: Hhmm });
export type BellRow = z.infer<typeof BellRow>;

export const BellScheduleView = z.object({
  id: z.uuid(),
  name: z.string(),
  days: z.array(DayNo),
  rows: z.array(BellRow),
  periods: z.number().int(),
  classes: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type BellScheduleView = z.infer<typeof BellScheduleView>;

export const BellSetup = z.object({
  sessionId: z.uuid(),
  sessionName: z.string(),
  schedules: z.array(BellScheduleView),
  /** classes in no wing: they follow the first one */
  unassigned: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type BellSetup = z.infer<typeof BellSetup>;

/** A usual day to start from: assembly, eight 40-minute periods, a short break and lunch. */
export const STANDARD_BELLS: BellRowInput[] = [
  { kind: "assembly", label: "Assembly", starts: "07:50", ends: "08:10" },
  { kind: "period", starts: "08:10", ends: "08:50" },
  { kind: "period", starts: "08:50", ends: "09:30" },
  { kind: "period", starts: "09:30", ends: "10:10" },
  { kind: "break", label: "Short break", starts: "10:10", ends: "10:25" },
  { kind: "period", starts: "10:25", ends: "11:05" },
  { kind: "period", starts: "11:05", ends: "11:45" },
  { kind: "break", label: "Lunch", starts: "11:45", ends: "12:15" },
  { kind: "period", starts: "12:15", ends: "12:55" },
  { kind: "period", starts: "12:55", ends: "13:35" },
  { kind: "period", starts: "13:35", ends: "14:15" },
];

/* ------------------------------------------------------------- the grid */

/** Well-apart colours for the subjects most schools teach (order matters: Computer Science before Science). */
const SUBJECT_COLORS: [RegExp, string][] = [
  [/english/i, "#3a81d7"],
  [/hindi/i, "#ca5747"],
  [/math/i, "#8f68cb"],
  [/social|history|geography|civics/i, "#bf6600"],
  [/computer|coding|\bit\b/i, "#0099a3"],
  [/science|physics|chemistry|biology|evs|environment/i, "#25984d"],
  [/sanskrit|urdu|french|german|punjabi|tamil|telugu|marathi|bengali/i, "#b9579c"],
  [/art|drawing|craft/i, "#a37a00"],
  [/physical|sport|games|yoga/i, "#009c7b"],
  [/music|dance/i, "#6875d8"],
];
const OTHER_COLORS = ["#0090c3", "#768c00", "#c95463", "#a75fb7", "#607d8b", "#8a6d5a"];

/** A steady colour per subject (by name), so English looks the same in every section, every teacher's week and the app. */
export function subjectColor(name: string) {
  const known = SUBJECT_COLORS.find(([re]) => re.test(name));
  if (known) return known[1];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHER_COLORS[h % OTHER_COLORS.length]!;
}

export const SlotView = z.object({
  day: DayNo,
  periodNo: z.number().int(),
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  teacher: z.object({ membershipId: z.uuid(), name: z.string() }).nullable(),
  label: z.string().nullable(),
});
export type SlotView = z.infer<typeof SlotView>;

export const SubjectLoad = z.object({
  subjectId: z.uuid(),
  name: z.string(),
  /** periods a week the class plan asks for (null: not set) */
  wanted: z.number().int().nullable(),
  placed: z.number().int(),
  /** the section's subject teacher, offered first when the subject is picked */
  teacher: z.object({ membershipId: z.uuid(), name: z.string() }).nullable(),
});
export type SubjectLoad = z.infer<typeof SubjectLoad>;

export const SectionTimetable = z.object({
  section: z.object({ id: z.uuid(), label: z.string(), classId: z.uuid(), classTeacher: z.string().nullable() }),
  schedule: BellScheduleView.nullable(),
  days: z.array(DayNo),
  slots: z.array(SlotView),
  subjects: z.array(SubjectLoad),
});
export type SectionTimetable = z.infer<typeof SectionTimetable>;

/** One cell. Nothing in it (no subject, teacher or label) empties the cell. */
export const SetSlot = z.object({
  day: DayNo,
  periodNo: z.number().int().min(1).max(20),
  subjectId: z.uuid().nullish(),
  membershipId: z.uuid().nullish(),
  label: z.string().trim().max(30, "Keep the label under 30 characters.").nullish(),
});
export type SetSlot = z.input<typeof SetSlot>;

/** Copy a day's cells to other days (Monday's timetable for the whole week, then adjust). */
export const CopyDay = z.object({ from: DayNo, to: z.array(DayNo).min(1) });
export type CopyDay = z.input<typeof CopyDay>;
export const CopyDayResult = z.object({ timetable: SectionTimetable, copied: z.number().int(), skipped: z.array(z.string()) });
export type CopyDayResult = z.infer<typeof CopyDayResult>;

/** Two periods one teacher would have to be in at the same time (a wing's timings changed since). */
export const Clash = z.object({ teacher: z.string(), day: DayNo, message: z.string() });
export type Clash = z.infer<typeof Clash>;

/** One period of someone's week, with its clock time from the section's wing. */
export const WeekEntry = z.object({
  day: DayNo,
  periodNo: z.number().int(),
  starts: Hhmm,
  ends: Hhmm,
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.string().nullable(),
  teacher: z.string().nullable(),
  label: z.string().nullable(),
});
export type WeekEntry = z.infer<typeof WeekEntry>;

export const TeacherLoad = z.object({
  membershipId: z.uuid(),
  name: z.string(),
  role: z.string(),
  periods: z.number().int(),
  sections: z.number().int(),
});
export type TeacherLoad = z.infer<typeof TeacherLoad>;

export const TeacherWeek = z.object({
  teacher: z.object({ membershipId: z.uuid(), name: z.string() }),
  days: z.array(DayNo),
  entries: z.array(WeekEntry),
  periods: z.number().int(),
});
export type TeacherWeek = z.infer<typeof TeacherWeek>;

/** A period a teacher takes today for an absent colleague (period 0: the register). */
export const CoverEntry = z.object({
  periodNo: z.number().int(),
  starts: Hhmm.nullable(),
  ends: Hhmm.nullable(),
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.string().nullable(),
  label: z.string().nullable(),
  /** the absent teacher */
  for: z.string(),
});
export type CoverEntry = z.infer<typeof CoverEntry>;

/** The app's timetable: a student's section (with the bell rows) or a teacher's week. */
export const MyTimetable = z.object({
  kind: z.enum(["section", "teacher"]),
  title: z.string(),
  today: IsoDate,
  todayDay: DayNo,
  days: z.array(DayNo),
  /** the wing's rows (breaks included) for a section; empty for a teacher */
  rows: z.array(BellRow),
  entries: z.array(WeekEntry),
  /** today is a holiday or not a school day: why */
  closedToday: z.string().nullable(),
  /** a teacher: what they take today for absent colleagues */
  covers: z.array(CoverEntry).default([]),
  /** a teacher marked away today: how many of their periods are covered */
  awayToday: z.object({ reason: z.string().nullable(), covered: z.number().int(), periods: z.number().int() }).nullable().default(null),
  /** a teacher: today's periods (theirs and covers) in classes that take attendance every period, and their rolls */
  rolls: z.array(z.object({ sectionId: z.uuid(), periodNo: z.number().int(), taken: z.boolean(), missing: z.number().int() })).default([]),
});
export type MyTimetable = z.infer<typeof MyTimetable>;

/* ------------------------------------------------------------- holidays */

export const SaveHoliday = z
  .object({
    title: Name("holiday's name", 60),
    startsOn: IsoDate,
    endsOn: IsoDate,
    classIds: z.array(z.uuid()).max(30).default([]),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Ends before it starts." });
export type SaveHoliday = z.input<typeof SaveHoliday>;

export const HolidayView = z.object({
  id: z.uuid(),
  title: z.string(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  days: z.number().int(),
  classIds: z.array(z.uuid()),
  /** "Whole school" or the classes' names */
  appliesTo: z.string(),
});
export type HolidayView = z.infer<typeof HolidayView>;

export const HolidayList = z.object({ sessionId: z.uuid(), sessionName: z.string(), startsOn: IsoDate, endsOn: IsoDate, items: z.array(HolidayView) });
export type HolidayList = z.infer<typeof HolidayList>;
