import { z } from "zod";
import { IsoDate } from "./common";
import { Hhmm } from "./timetable";

// ---------------------------------------------------------------------------
// Cover for an absent teacher (the design's "substitution: assigning a free
// teacher for a day when one is absent"). The office marks a teacher away for
// a school day; each of their timetable periods, and their class's register
// if they are a class teacher, goes to a colleague who is free then. The
// colleague is told, sees the periods on Today, and may log those lessons and
// mark that register for the day.
// ---------------------------------------------------------------------------

/** Period 0 of a cover is the section's morning register. */
export const REGISTER_PERIOD = 0;

const Reason = z
  .string()
  .trim()
  .max(80, "Keep the reason under 80 characters.")
  .nullish()
  .transform((v) => (v ? v : null));

/** The usual reasons, offered as choices; anything else can be typed. */
export const AWAY_REASONS = ["Unwell", "On leave", "Training", "School duty"] as const;

/** A colleague who could take a period, best first. */
export const CoverOption = z.object({
  membershipId: z.uuid(),
  name: z.string(),
  /** why they suit: "Teaches 6 A", "Teaches Mathematics"; null when they are only free then */
  why: z.string().nullable(),
  /** the periods they already have that day, covers included */
  load: z.number().int(),
});
export type CoverOption = z.infer<typeof CoverOption>;

/** One of an absent teacher's periods, or their class's register, and who takes it. */
export const CoverSlot = z.object({
  /** 0: the morning register */
  periodNo: z.number().int(),
  /** the period's times; null for the register */
  starts: Hhmm.nullable(),
  ends: Hhmm.nullable(),
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.string().nullable(),
  /** a period without a subject: "Library" */
  label: z.string().nullable(),
  cover: z.object({ membershipId: z.uuid(), name: z.string() }).nullable(),
  /** the cover can no longer take it (they have a period of their own then, or are away themselves) */
  problem: z.string().nullable(),
  /** who could take it, best first (the cover included, when there is one) */
  options: z.array(CoverOption),
});
export type CoverSlot = z.infer<typeof CoverSlot>;

export const AwayTeacher = z.object({
  /** the absence */
  id: z.uuid(),
  teacher: z.object({ membershipId: z.uuid(), name: z.string() }),
  reason: z.string().nullable(),
  /** who marked them away */
  by: z.string().nullable(),
  slots: z.array(CoverSlot),
  covered: z.number().int(),
  total: z.number().int(),
});
export type AwayTeacher = z.infer<typeof AwayTeacher>;

/** A day's cover: who is away and who takes their periods. */
export const CoverDay = z.object({
  date: IsoDate,
  today: IsoDate,
  /** the school is closed that day, or it is outside the year: why */
  closed: z.string().nullable(),
  /** the signed-in person may arrange cover on this day (a day to come or today) */
  canEdit: z.boolean(),
  away: z.array(AwayTeacher),
  /** teachers who can be marked away that day, with their periods then */
  staff: z.array(
    z.object({
      membershipId: z.uuid(),
      name: z.string(),
      periods: z.number().int(),
      /** the section whose register they mark, if they are a class teacher */
      classTeacherOf: z.string().nullable(),
    }),
  ),
  totals: z.object({ away: z.number().int(), slots: z.number().int(), covered: z.number().int() }),
});
export type CoverDay = z.infer<typeof CoverDay>;

export const CoverDayQuery = z.object({ date: IsoDate.optional() });

/** Mark a teacher away for a day. */
export const MarkAway = z.object({
  date: IsoDate,
  membershipId: z.uuid(),
  reason: Reason,
  /** give each period to the best free colleague straight away */
  fill: z.boolean().default(true),
  /** tell the colleagues who take periods */
  tell: z.boolean().default(true),
});
export type MarkAway = z.output<typeof MarkAway>;

/** Who takes each period of an absence (null: nobody yet). Leave the reason out to keep it; null or empty clears it. */
export const SaveCovers = z.object({
  reason: z
    .string()
    .trim()
    .max(80, "Keep the reason under 80 characters.")
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  covers: z.array(z.object({ sectionId: z.uuid(), periodNo: z.number().int().min(0).max(20), coverId: z.uuid().nullable() })).max(40),
  tell: z.boolean().default(true),
});
export type SaveCovers = z.output<typeof SaveCovers>;

export const RemoveAbsenceQuery = z.object({
  /** tell the colleagues who were taking periods that they no longer are */
  tell: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export const SavedAbsence = z.object({ away: AwayTeacher, told: z.number().int() });
export type SavedAbsence = z.infer<typeof SavedAbsence>;

export const RemovedAbsence = z.object({ ok: z.literal(true), told: z.number().int() });
export type RemovedAbsence = z.infer<typeof RemovedAbsence>;
