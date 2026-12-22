import { z } from "zod";
import { IsoDate } from "./common";
import { FileRef } from "./files";
import { AttachFile } from "./people";

/*
 * Module 8: the syllabus and how far each class has got with it. Shared
 * templates (board, class and subject → chapters → topics) are global; a
 * school adopts one into its own copy for a class and subject and adjusts
 * it, with the weeks each chapter should take. Teachers log what each
 * period covered (the daily log), finishing topics as they go; that moves
 * each section's pace against the plan. Homework is set from the log or on
 * its own, and families see it in the app.
 */

// ---------------------------------------------------------------------------
// Pacing
// ---------------------------------------------------------------------------

export const PaceStatus = z.enum(["no_plan", "not_started", "behind", "on_track", "ahead", "done"]);
export type PaceStatus = z.infer<typeof PaceStatus>;
export const PACE_LABEL: Record<PaceStatus, string> = {
  no_plan: "No plan yet",
  not_started: "Not started",
  behind: "Behind",
  on_track: "On track",
  ahead: "Ahead",
  done: "Finished",
};
/** A section is ahead or behind once it is a whole week off the plan. */
export const PACE_TOLERANCE_WEEKS = 1;

export type PaceChapter = { id: string; title: string; weeks: number; topics: number; finished: number };
export type Pace = {
  status: PaceStatus;
  /** planned weeks of teaching done: each finished topic is worth its chapter's weeks ÷ its topics */
  doneWeeks: number;
  /** where the plan says the section should be by now */
  expectedWeeks: number;
  totalWeeks: number;
  topicsDone: number;
  topicsTotal: number;
  /** done ÷ total, 0–100 */
  percent: number;
  /** done − expected, in weeks (negative: behind) */
  weeksOff: number;
  /** the first chapter not yet finished */
  current: { id: string; title: string } | null;
  /** the chapter the plan says should be under way now */
  expected: { id: string; title: string } | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * How a section stands against its syllabus. `elapsedWeeks` is the teaching
 * time since the syllabus started: school days already past (holidays and
 * days off left out) ÷ the class's school days a week. A section where no
 * lesson has been logged yet (`logged: false`) is "not started" rather than
 * behind: nothing has been recorded to measure.
 */
export function paceOf(chapters: PaceChapter[], elapsedWeeks: number, opts: { logged?: boolean } = {}): Pace {
  const totalWeeks = chapters.reduce((s, c) => s + c.weeks, 0);
  const topicsTotal = chapters.reduce((s, c) => s + c.topics, 0);
  const topicsDone = chapters.reduce((s, c) => s + Math.min(c.finished, c.topics), 0);
  const doneWeeks = chapters.reduce((s, c) => s + (c.topics ? (c.weeks * Math.min(c.finished, c.topics)) / c.topics : 0), 0);
  const expectedWeeks = Math.max(0, Math.min(elapsedWeeks, totalWeeks));
  const current = chapters.find((c) => c.finished < c.topics || c.topics === 0) ?? null;

  let expected: PaceChapter | null = null;
  let upTo = 0;
  for (const c of chapters) {
    upTo += c.weeks;
    if (expectedWeeks < upTo || c === chapters[chapters.length - 1]) {
      expected = c;
      break;
    }
  }

  const weeksOff = doneWeeks - expectedWeeks;
  let status: PaceStatus;
  if (!chapters.length || topicsTotal === 0) status = "no_plan";
  else if (topicsDone >= topicsTotal) status = "done";
  else if (elapsedWeeks <= 0 || (opts.logged === false && topicsDone === 0)) status = doneWeeks > 0 ? "ahead" : "not_started";
  else if (weeksOff >= PACE_TOLERANCE_WEEKS) status = "ahead";
  else if (weeksOff <= -PACE_TOLERANCE_WEEKS) status = "behind";
  else status = "on_track";

  return {
    status,
    doneWeeks: round1(doneWeeks),
    expectedWeeks: round1(expectedWeeks),
    totalWeeks: round1(totalWeeks),
    topicsDone,
    topicsTotal,
    percent: totalWeeks ? Math.round((doneWeeks / totalWeeks) * 100) : 0,
    weeksOff: round1(weeksOff),
    current: current ? { id: current.id, title: current.title } : null,
    expected: expected && status !== "no_plan" ? { id: expected.id, title: expected.title } : null,
  };
}

/** "1 week", "2½ weeks" */
export function weeksLabel(w: number) {
  const whole = Math.floor(w);
  const half = w - whole >= 0.5;
  const n = whole === 0 && half ? "½" : `${whole}${half ? "½" : ""}`;
  return `${n} ${w <= 1 ? "week" : "weeks"}`;
}

// ---------------------------------------------------------------------------
// Templates (global) and the school's own syllabus
// ---------------------------------------------------------------------------

export const Weeks = z
  .number()
  .min(0.5, "At least half a week.")
  .max(52, "At most 52 weeks.")
  .refine((v) => Number.isInteger(v * 2), "Use whole or half weeks.");

export const TemplateSummary = z.object({
  id: z.uuid(),
  board: z.string(),
  className: z.string(),
  subject: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  chapterCount: z.number().int(),
  topicCount: z.number().int(),
  weeks: z.number(),
  /** same board, class and subject as the syllabus being set up */
  match: z.boolean(),
});
export type TemplateSummary = z.infer<typeof TemplateSummary>;

export const TemplateChapter = z.object({ unit: z.string().nullable(), title: z.string(), weeks: z.number(), topics: z.array(z.string()) });
export const TemplateDetail = TemplateSummary.extend({ chapters: z.array(TemplateChapter) });
export type TemplateDetail = z.infer<typeof TemplateDetail>;

export const TemplateQuery = z.object({ classId: z.uuid().optional(), subjectId: z.uuid().optional(), q: z.string().trim().max(80).optional() });

const title = (max: number, what: string) => z.string().trim().min(1, `Give the ${what} a name.`).max(max, `Keep the ${what}'s name under ${max} characters.`);

export const TopicInput = z.object({ id: z.uuid().optional(), title: title(200, "topic") });
export const ChapterInput = z.object({
  id: z.uuid().optional(),
  unit: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  title: title(200, "chapter"),
  weeks: Weeks,
  topics: z.array(TopicInput).max(60, "Up to 60 topics in a chapter."),
});
export type ChapterInput = z.input<typeof ChapterInput>;

export const SaveSyllabus = z.object({
  /** when teaching starts; empty for the first day of the year */
  startsOn: IsoDate.nullish().transform((v) => v ?? null),
  chapters: z.array(ChapterInput).min(1, "Add a chapter.").max(80, "Up to 80 chapters."),
});
export type SaveSyllabus = z.input<typeof SaveSyllabus>;

export const AdoptTemplate = z.object({ templateId: z.uuid() });

export const SyllabusTopic = z.object({
  id: z.uuid(),
  title: z.string(),
  /** sections that have finished it */
  finishedIn: z.array(z.string()),
  /** taught at least once somewhere: it can be renamed but not removed */
  taught: z.boolean(),
});
export const SyllabusChapter = z.object({
  id: z.uuid(),
  unit: z.string().nullable(),
  title: z.string(),
  weeks: z.number(),
  /** the school day the plan has it finished by (null: after the year ends) */
  plannedBy: IsoDate.nullable(),
  topics: z.array(SyllabusTopic),
});
export type SyllabusChapter = z.infer<typeof SyllabusChapter>;

export const SectionPace = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  pace: z.custom<Pace>(),
  lastTaught: IsoDate.nullable(),
});
export type SectionPace = z.infer<typeof SectionPace>;

export const SyllabusDetail = z.object({
  id: z.uuid(),
  class: z.object({ id: z.uuid(), name: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  template: z.object({ id: z.uuid(), title: z.string(), board: z.string() }).nullable(),
  /** the day teaching starts (the year's first day unless set) */
  startsOn: IsoDate,
  startsOnSet: z.boolean(),
  yearEndsOn: IsoDate,
  /** teaching weeks between the start and the end of the year */
  weeksInYear: z.number(),
  chapters: z.array(SyllabusChapter),
  sections: z.array(SectionPace),
  canEdit: z.boolean(),
});
export type SyllabusDetail = z.infer<typeof SyllabusDetail>;

/** A class's subjects with their syllabus and each section's pace: the pacing board. */
export const SyllabusOverview = z.object({
  today: IsoDate,
  canEdit: z.boolean(),
  classes: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      subjects: z.array(
        z.object({
          subject: z.object({ id: z.uuid(), name: z.string() }),
          syllabusId: z.uuid().nullable(),
          template: z.string().nullable(),
          chapters: z.number().int(),
          topics: z.number().int(),
          weeks: z.number(),
          sections: z.array(SectionPace),
        }),
      ),
    }),
  ),
  totals: z.record(PaceStatus, z.number().int()),
});
export type SyllabusOverview = z.infer<typeof SyllabusOverview>;

// ---------------------------------------------------------------------------
// Homework
// ---------------------------------------------------------------------------

export const HomeworkAttachmentInput = z.union([z.object({ fileId: z.uuid() }), AttachFile]);

/** What a diary post is: work to do at home (with a due day), what was done in class, or a note to families. */
export const DiaryKind = z.enum(["homework", "classwork", "note"]);
export type DiaryKind = z.infer<typeof DiaryKind>;
export const DIARY_KIND_LABEL: Record<DiaryKind, string> = { homework: "Homework", classwork: "Classwork", note: "Note" };

export const HomeworkInput = z.object({
  kind: DiaryKind.default("homework"),
  title: title(200, "homework"),
  details: z
    .string()
    .trim()
    .max(2000, "Keep the details under 2000 characters.")
    .nullish()
    .transform((v) => v || null),
  dueOn: IsoDate.nullish().transform((v) => v ?? null),
  attachments: z.array(HomeworkAttachmentInput).max(5, "Attach up to 5 files.").default([]),
});
export type HomeworkInput = z.input<typeof HomeworkInput>;

export const HomeworkBody = HomeworkInput.extend({
  sectionId: z.uuid(),
  subjectId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
});
export type HomeworkBody = z.input<typeof HomeworkBody>;

export const HomeworkView = z.object({
  id: z.uuid(),
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  title: z.string(),
  details: z.string().nullable(),
  setOn: IsoDate,
  dueOn: IsoDate.nullable(),
  setBy: z.string(),
  fromLog: z.boolean(),
  files: z.array(FileRef),
  /** the signed-in teacher may change or remove it */
  mine: z.boolean(),
  kind: DiaryKind,
  /** families have been told (at once, or in the day's digest); false: it goes in the next digest */
  told: z.boolean(),
  /** for staff, when the school asks parents to tap Seen: how many of the section's families have */
  seen: z.object({ families: z.number().int(), of: z.number().int() }).nullable(),
  /** for a family, when the school asks: whether they have tapped Seen for this child */
  seenByMe: z.boolean().nullable(),
});
export type HomeworkView = z.infer<typeof HomeworkView>;

/** When families hear about the diary, and whether they tap Seen. */
export const DiarySettings = z.object({
  /** once a day at this time (the school's own time), or null: as soon as something is posted */
  digestAt: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 18:00.")
    .nullable(),
  askSeen: z.boolean(),
});
export type DiarySettings = z.infer<typeof DiarySettings>;
/** The times offered in the panel (any HH:MM is accepted) */
export const DIARY_DIGEST_TIMES = ["15:00", "16:00", "17:00", "18:00", "19:00", "20:00"] as const;

export const MarkDiarySeen = z.object({ studentId: z.uuid() });

export const HomeworkQuery = z.object({
  sectionId: z.uuid().optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});

export const HomeworkList = z.object({ items: z.array(HomeworkView) });
export type HomeworkList = z.infer<typeof HomeworkList>;

// ---------------------------------------------------------------------------
// The daily log
// ---------------------------------------------------------------------------

export const LessonTopicInput = z.object({ topicId: z.uuid(), finished: z.boolean().default(false) });

export const SaveLesson = z.object({
  sectionId: z.uuid(),
  subjectId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  date: IsoDate,
  /** the timetable period; empty for an extra class */
  periodNo: z
    .number()
    .int()
    .min(1)
    .max(20)
    .nullish()
    .transform((v) => v ?? null),
  topics: z.array(LessonTopicInput).max(20, "Up to 20 topics in one lesson."),
  notes: z
    .string()
    .trim()
    .max(1000, "Keep the notes under 1000 characters.")
    .nullish()
    .transform((v) => v || null),
  /** homework set in this lesson; null removes it */
  homework: HomeworkInput.nullish().transform((v) => v ?? null),
});
export type SaveLesson = z.input<typeof SaveLesson>;

export const LessonView = z.object({
  id: z.uuid(),
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  date: IsoDate,
  periodNo: z.number().int().nullable(),
  teacher: z.string(),
  topics: z.array(z.object({ id: z.uuid(), title: z.string(), chapter: z.string(), finished: z.boolean() })),
  notes: z.string().nullable(),
  homework: HomeworkView.nullable(),
  updatedAt: z.string(),
  mine: z.boolean(),
});
export type LessonView = z.infer<typeof LessonView>;

/** One timetable period of a day, and its log if written. */
export const DayPeriod = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** a period without a subject: "Library" */
  label: z.string().nullable(),
  periodNo: z.number().int(),
  starts: z.string(),
  ends: z.string(),
  teacher: z.string().nullable(),
  log: z.object({ id: z.uuid(), topics: z.number().int(), finished: z.number().int(), homework: z.boolean(), teacher: z.string() }).nullable(),
  /** the signed-in person may write or change this period's log */
  canLog: z.boolean(),
  /** its teacher is away that day: who takes it ("teacher" stays the timetable's) */
  cover: z.object({ teacher: z.string(), mine: z.boolean() }).nullable().default(null),
});
export type DayPeriod = z.infer<typeof DayPeriod>;

/** A teacher's day in the app: their periods and their logs. */
export const MyLessonDay = z.object({
  date: IsoDate,
  today: IsoDate,
  /** why there are no periods: a holiday, a day off */
  closed: z.string().nullable(),
  periods: z.array(DayPeriod),
  /** logs of extra classes outside the timetable */
  extra: z.array(LessonView),
  logged: z.number().int(),
  toLog: z.number().int(),
  /** the sections and subjects the teacher teaches this year: homework can be set for any of them */
  teaches: z.array(z.object({ section: z.object({ id: z.uuid(), label: z.string() }), subject: z.object({ id: z.uuid(), name: z.string() }) })),
  /** the sections the teacher is class teacher of this year: a note can go to the whole section */
  classTeacherOf: z.array(z.object({ id: z.uuid(), label: z.string() })),
});
export type MyLessonDay = z.infer<typeof MyLessonDay>;

/** The principal's view of a day: every period taught, logged or not. */
export const LessonDayReview = z.object({
  date: IsoDate,
  today: IsoDate,
  totals: z.object({ periods: z.number().int(), logged: z.number().int(), missing: z.number().int(), homework: z.number().int() }),
  teachers: z.array(
    z.object({
      membershipId: z.uuid().nullable(),
      name: z.string(),
      periods: z.number().int(),
      logged: z.number().int(),
      missing: z.array(DayPeriod),
    }),
  ),
  logs: z.array(LessonView),
});
export type LessonDayReview = z.infer<typeof LessonDayReview>;

export const LessonDayQuery = z.object({ date: IsoDate.optional(), sectionId: z.uuid().optional() });

/** What a teacher needs to log a period: the syllabus with what this section has finished, and the log if any. */
export const LessonForm = z.object({
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  date: IsoDate,
  periodNo: z.number().int().nullable(),
  chapters: z.array(
    z.object({
      id: z.uuid(),
      unit: z.string().nullable(),
      title: z.string(),
      topics: z.array(z.object({ id: z.uuid(), title: z.string(), finishedOn: IsoDate.nullable(), taughtOn: IsoDate.nullable() })),
    }),
  ),
  /** the next topics to teach: the first unfinished ones */
  next: z.array(z.uuid()),
  log: LessonView.nullable(),
  canLog: z.boolean(),
});
export type LessonForm = z.infer<typeof LessonForm>;

export const LessonFormQuery = z.object({
  sectionId: z.uuid(),
  subjectId: z.uuid().optional(),
  date: IsoDate,
  periodNo: z.coerce.number().int().min(1).max(20).optional(),
});

// ---------------------------------------------------------------------------
// Families
// ---------------------------------------------------------------------------

export const MyHomework = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string().nullable() }),
  today: IsoDate,
  /** set in the last two weeks, or not due yet; newest first */
  items: z.array(HomeworkView),
  /** what was taught in the last school days, by day */
  taught: z.array(z.object({ date: IsoDate, lessons: z.array(z.object({ subject: z.string().nullable(), topics: z.array(z.string()) })) })),
});
export type MyHomework = z.infer<typeof MyHomework>;
