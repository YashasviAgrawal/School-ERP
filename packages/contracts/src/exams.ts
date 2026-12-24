import { z } from "zod";
import { FamilyYear, IsoDate } from "./common";

/*
 * Module 9: exams, marks and results. An exam of the year (Periodic test 1,
 * Half-yearly…) has a paper per class and subject: its date and time, out of
 * how many marks and the pass mark (the date sheet, sent to families). Each
 * section's marks for a paper are a mark sheet: the subject teacher enters
 * and submits it, someone else checks it (or sends it back with a note), and
 * the principal publishes a class's results when every sheet is checked.
 * Marks changed after that need "Change marks after publishing" and are
 * audited with the before and after. Grades come from the school's scale.
 */

// ---------------------------------------------------------------------------
// Grading
// ---------------------------------------------------------------------------

export const GradeBand = z.object({
  /** the lowest percentage that gets this grade */
  min: z.number().min(0).max(100),
  grade: z.string().trim().min(1).max(20),
  remark: z.string().trim().max(60).nullable().default(null),
});
export type GradeBand = z.infer<typeof GradeBand>;

export const SCALE_TEMPLATES = {
  cbse: {
    name: "CBSE 8-point scale",
    bands: [
      { min: 91, grade: "A1", remark: "Outstanding" },
      { min: 81, grade: "A2", remark: "Excellent" },
      { min: 71, grade: "B1", remark: "Very good" },
      { min: 61, grade: "B2", remark: "Good" },
      { min: 51, grade: "C1", remark: "Above average" },
      { min: 41, grade: "C2", remark: "Average" },
      { min: 33, grade: "D", remark: "Pass" },
      { min: 0, grade: "E", remark: "Needs improvement" },
    ],
  },
  icse: {
    name: "ICSE scale",
    bands: [
      { min: 90, grade: "A+", remark: "Excellent" },
      { min: 75, grade: "A", remark: "Very good" },
      { min: 60, grade: "B", remark: "Good" },
      { min: 45, grade: "C", remark: "Satisfactory" },
      { min: 35, grade: "D", remark: "Pass" },
      { min: 0, grade: "E", remark: "Needs improvement" },
    ],
  },
  state: {
    name: "State board divisions",
    bands: [
      { min: 75, grade: "Distinction", remark: "Distinction" },
      { min: 60, grade: "First", remark: "First division" },
      { min: 45, grade: "Second", remark: "Second division" },
      { min: 33, grade: "Third", remark: "Pass" },
      { min: 0, grade: "Fail", remark: "Needs improvement" },
    ],
  },
} as const satisfies Record<string, { name: string; bands: readonly GradeBand[] }>;
export type ScaleTemplate = keyof typeof SCALE_TEMPLATES;

/** What is wrong with a scale as typed, or null: grades unique, minimums 0–100 and different, one starting at 0. */
export function scaleProblem(bands: { min: number; grade: string }[]): string | null {
  if (!bands.length) return "Add at least one grade.";
  const names = new Set<string>();
  for (const b of bands) {
    if (!b.grade.trim()) return "Every row needs a grade.";
    if (!(b.min >= 0 && b.min <= 100)) return `"${b.grade}" must start between 0 and 100%.`;
    const k = b.grade.trim().toLowerCase();
    if (names.has(k)) return `"${b.grade}" is listed twice.`;
    names.add(k);
  }
  const mins = bands.map((b) => b.min);
  if (new Set(mins).size !== mins.length) return "Two grades start at the same percentage.";
  if (!mins.includes(0)) return "The lowest grade must start at 0% so every score gets a grade.";
  return null;
}

export const GradingScaleBody = z
  .object({ name: z.string().trim().min(1).max(60), bands: z.array(GradeBand).min(1).max(15) })
  .superRefine((v, ctx) => {
    const p = scaleProblem(v.bands);
    if (p) ctx.addIssue({ code: "custom", path: ["bands"], message: p });
  })
  .transform((v) => ({ ...v, bands: [...v.bands].sort((a, b) => b.min - a.min) }));
export type GradingScaleBody = z.input<typeof GradingScaleBody>;

export const GradingScaleView = z.object({ name: z.string(), bands: z.array(GradeBand), custom: z.boolean() });
export type GradingScaleView = z.infer<typeof GradingScaleView>;

/** The grade a percentage gets: the highest band it reaches. */
export function gradeFor(bands: readonly { min: number; grade: string; remark?: string | null }[], percent: number | null | undefined) {
  if (percent == null || Number.isNaN(percent)) return null;
  return [...bands].sort((a, b) => b.min - a.min).find((b) => percent >= b.min) ?? null;
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export const MarkFlag = z.enum(["absent", "exempt"]);
export type MarkFlag = z.infer<typeof MarkFlag>;
export const FLAG_SHORT: Record<MarkFlag, string> = { absent: "AB", exempt: "EX" };
export const FLAG_LABEL: Record<MarkFlag, string> = { absent: "Absent", exempt: "Exempt" };

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 18 → "18", 17.5 → "17.5", 12.25 → "12.25", nothing → "–" */
export function fmtMarks(n: number | null | undefined) {
  if (n == null) return "–";
  return String(r2(n));
}

/** One decimal: 86.66 → 86.7 */
export function percentOf(value: number, max: number) {
  return max > 0 ? r1((value / max) * 100) : 0;
}

export type Score = { value: number | null; flag: MarkFlag | null; max: number; pass: number | null };

/** A paper's percentage: absent counts as 0; exempt and not entered count for nothing. */
export function scorePercent(s: Score | undefined): number | null {
  if (!s || s.flag === "exempt" || (s.value == null && s.flag !== "absent")) return null;
  return percentOf(s.value ?? 0, s.max);
}

/** Whether a paper is passed: no pass mark, exempt, or at least the pass mark. Absent fails. */
export function passedPaper(s: Score | undefined) {
  if (!s || s.pass == null || s.flag === "exempt") return true;
  return s.value != null && s.value >= s.pass;
}

/**
 * The total over an exam's papers: marks and maximums of the papers that
 * count (exempt and not-entered papers are left out of both), the
 * percentage, and whether every paper was passed.
 */
export function examTotal(scores: Score[]) {
  let total = 0;
  let max = 0;
  for (const s of scores) {
    if (!s || s.flag === "exempt" || (s.value == null && s.flag !== "absent")) continue;
    total += s.value ?? 0;
    max += s.max;
  }
  return { total: r2(total), max: r2(max), percent: max > 0 ? percentOf(total, max) : null, passed: scores.every(passedPaper) };
}

/**
 * The year's result from the exams with a weight: Σ(weight × %) ÷ Σ(weight)
 * over the exams that have a percentage, or null when none has.
 */
export function weightedPercent(exams: { weight: number; percent: number | null }[]) {
  let w = 0;
  let sum = 0;
  for (const e of exams) {
    if (e.weight <= 0 || e.percent == null) continue;
    w += e.weight;
    sum += e.weight * e.percent;
  }
  return w > 0 ? r1(sum / w) : null;
}

/** Simple stats over the marks entered: count, average, highest, how many passed. */
export function sheetStats(scores: Score[]) {
  const counted = scores.filter((s) => s.flag !== "exempt" && (s.value != null || s.flag === "absent"));
  const values = counted.map((s) => s.value ?? 0);
  return {
    entered: scores.filter((s) => s.value != null || s.flag != null).length,
    average: values.length ? r1(values.reduce((a, b) => a + b, 0) / values.length) : null,
    highest: values.length ? Math.max(...values) : null,
    passed: counted.filter(passedPaper).length,
    counted: counted.length,
  };
}

// ---------------------------------------------------------------------------
// Exams and the date sheet
// ---------------------------------------------------------------------------

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24-hour clock, like 09:30.");

export const ExamBody = z.object({
  name: z.string().trim().min(2, "Name the exam.").max(60),
  weight: z.number().int().min(0).max(100).default(0),
});
export type ExamBody = z.input<typeof ExamBody>;

export const PaperRow = z
  .object({
    subjectId: z.uuid(),
    date: IsoDate,
    startsAt: Clock.nullable().default(null),
    endsAt: Clock.nullable().default(null),
    maxMarks: z.number().positive("Out of how many marks?").max(1000),
    passMarks: z.number().min(0).nullable().default(null),
    syllabus: z.string().trim().max(300).nullable().default(null),
  })
  .superRefine((p, ctx) => {
    if (p.passMarks != null && p.passMarks > p.maxMarks)
      ctx.addIssue({ code: "custom", path: ["passMarks"], message: "The pass mark can't be more than the paper's marks." });
    if (p.startsAt && p.endsAt && p.endsAt <= p.startsAt) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The paper must end after it starts." });
  });
export type PaperRow = z.input<typeof PaperRow>;

/** A class's whole date sheet for an exam, saved at once: papers left out are removed (if no marks are in). */
export const DateSheetBody = z.object({ papers: z.array(PaperRow).max(30) }).superRefine((v, ctx) => {
  const seen = new Set<string>();
  v.papers.forEach((p, i) => {
    if (seen.has(p.subjectId)) ctx.addIssue({ code: "custom", path: ["papers", i, "subjectId"], message: "This subject already has a paper." });
    seen.add(p.subjectId);
  });
});
export type DateSheetBody = z.input<typeof DateSheetBody>;

export const SheetStatus = z.enum(["open", "submitted", "checked", "published"]);
export type SheetStatus = z.infer<typeof SheetStatus>;

/** What a mark sheet is for: a paper of a term exam, or a teacher's class test. */
export const SheetKind = z.enum(["exam", "test"]);
export type SheetKind = z.infer<typeof SheetKind>;

/**
 * Who releases a class test's marks to families (the school's setting):
 * the teacher once every mark is in, the class teacher or principal when
 * they check them, or whoever publishes results after they are submitted.
 */
export const TEST_RESULTS = ["teacher", "checked", "office"] as const;
export const TestResults = z.enum(TEST_RESULTS);
export type TestResults = z.infer<typeof TestResults>;
export const SHEET_LABEL: Record<SheetStatus, string> = {
  open: "Not submitted",
  submitted: "Waiting for a check",
  checked: "Checked",
  published: "Published",
};

export const SheetCounts = z.object({
  total: z.number().int(),
  open: z.number().int(),
  submitted: z.number().int(),
  checked: z.number().int(),
  published: z.number().int(),
});
export type SheetCounts = z.infer<typeof SheetCounts>;

export const PaperView = z.object({
  id: z.uuid(),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  date: IsoDate,
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  maxMarks: z.number(),
  passMarks: z.number().nullable(),
  syllabus: z.string().nullable(),
  /** changed since the date sheet was last sent to families */
  changed: z.boolean(),
});
export type PaperView = z.infer<typeof PaperView>;

export const SheetCell = z.object({
  id: z.uuid(),
  status: SheetStatus,
  entered: z.number().int(),
  strength: z.number().int(),
  teacher: z.string().nullable(),
  returnNote: z.string().nullable(),
});
export type SheetCell = z.infer<typeof SheetCell>;

export const ExamClass = z.object({
  id: z.uuid(),
  name: z.string(),
  /** the class's subjects, for the date sheet editor */
  subjects: z.array(z.object({ id: z.uuid(), name: z.string() })),
  papers: z.array(PaperView),
  /** each section with its sheet per paper (by paper id) */
  sections: z.array(z.object({ id: z.uuid(), label: z.string(), classTeacher: z.string().nullable(), sheets: z.record(z.string(), SheetCell) })),
  counts: SheetCounts,
  released: z.object({ at: z.string(), by: z.string().nullable() }).nullable(),
});
export type ExamClass = z.infer<typeof ExamClass>;

export const ExamSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  weight: z.number().int(),
  from: IsoDate.nullable(),
  to: IsoDate.nullable(),
  papers: z.number().int(),
  classes: z.number().int(),
  released: z.number().int(),
  counts: SheetCounts,
  datesheetSentAt: z.string().nullable(),
  /** papers added or changed since the date sheet was sent */
  datesheetChanged: z.boolean(),
});
export type ExamSummary = z.infer<typeof ExamSummary>;

export const ExamDetail = ExamSummary.extend({ classes: z.array(ExamClass), canManage: z.boolean(), canPublish: z.boolean() });
export type ExamDetail = z.infer<typeof ExamDetail>;

/** One exam as one class sees it: its papers' dates, how far the marks are, whether results are out. */
export const ClassExam = z.object({
  id: z.uuid(),
  name: z.string(),
  from: IsoDate.nullable(),
  to: IsoDate.nullable(),
  papers: z.number().int(),
  counts: SheetCounts,
  released: z.boolean(),
});
export type ClassExam = z.infer<typeof ClassExam>;

/** Exams, class first (docs/simple-panel.md): each class with its sections, students and every exam of the year. */
export const ExamClassesView = z.object({
  today: IsoDate,
  session: z.object({ id: z.uuid(), name: z.string() }),
  /** the year's exams in date order (exams with no papers yet last) */
  exams: z.array(z.object({ id: z.uuid(), name: z.string() })),
  classes: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      students: z.number().int(),
      sections: z.array(z.object({ id: z.uuid(), label: z.string(), classTeacher: z.object({ membershipId: z.uuid(), name: z.string() }).nullable() })),
      exams: z.array(ClassExam),
    }),
  ),
  canManage: z.boolean(),
  canPublish: z.boolean(),
});
export type ExamClassesView = z.infer<typeof ExamClassesView>;

// ---------------------------------------------------------------------------
// Mark sheets
// ---------------------------------------------------------------------------

export const MarkEntry = z.object({
  studentId: z.uuid(),
  value: z.number().min(0).nullable().default(null),
  flag: MarkFlag.nullable().default(null),
});
export type MarkEntry = z.input<typeof MarkEntry>;

export const SaveMarks = z.object({
  marks: z.array(MarkEntry).max(200),
  /** submit for checking once saved (every student needs a mark or AB/EX) */
  submit: z.boolean().default(false),
});
export type SaveMarks = z.input<typeof SaveMarks>;

export const ReturnSheet = z.object({ note: z.string().trim().min(3, "Say what needs fixing.").max(300) });

export const SheetRow = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), rollNo: z.number().int().nullable() }),
  value: z.number().nullable(),
  flag: MarkFlag.nullable(),
});
export type SheetRow = z.infer<typeof SheetRow>;

export const MarkSheetView = z.object({
  id: z.uuid(),
  kind: SheetKind,
  /** an exam's name and id, or a class test's */
  exam: z.object({ id: z.uuid(), name: z.string() }),
  paper: z.object({ id: z.uuid(), date: IsoDate, maxMarks: z.number(), passMarks: z.number().nullable(), syllabus: z.string().nullable() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  section: z.object({ id: z.uuid(), label: z.string() }),
  status: SheetStatus,
  teacher: z.string().nullable(),
  submitted: z.object({ by: z.string().nullable(), at: z.string() }).nullable(),
  checked: z.object({ by: z.string().nullable(), at: z.string() }).nullable(),
  returnNote: z.string().nullable(),
  publishedAt: z.string().nullable(),
  rows: z.array(SheetRow),
  stats: z.object({
    entered: z.number().int(),
    strength: z.number().int(),
    average: z.number().nullable(),
    highest: z.number().nullable(),
    passed: z.number().int(),
    counted: z.number().int(),
  }),
  /** a class test's release rule (null for an exam's sheet: an exam's results go out a class at a time) */
  release: TestResults.nullable(),
  /** submit: send for checking, or for a test the teacher releases, send the marks to families; publish: release a submitted test's marks */
  can: z.object({ edit: z.boolean(), submit: z.boolean(), check: z.boolean(), reopen: z.boolean(), publish: z.boolean() }),
  /** why this person can't change it, when they can't */
  lockedBecause: z.string().nullable(),
});
export type MarkSheetView = z.infer<typeof MarkSheetView>;

export const SheetItem = z.object({
  id: z.uuid(),
  kind: SheetKind,
  exam: z.object({ id: z.uuid(), name: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  section: z.object({ id: z.uuid(), label: z.string() }),
  date: IsoDate,
  maxMarks: z.number(),
  status: SheetStatus,
  entered: z.number().int(),
  strength: z.number().int(),
  returnNote: z.string().nullable(),
});
export type SheetItem = z.infer<typeof SheetItem>;

/** A teacher's sheets: to enter (paper written, not submitted), to check, coming up and done. */
export const MySheets = z.object({
  today: IsoDate,
  toEnter: z.array(SheetItem),
  toCheck: z.array(SheetItem),
  upcoming: z.array(SheetItem),
  done: z.array(SheetItem),
});
export type MySheets = z.infer<typeof MySheets>;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export const SubjectResult = z.object({
  subject: z.object({ id: z.uuid(), name: z.string() }),
  value: z.number().nullable(),
  flag: MarkFlag.nullable(),
  max: z.number(),
  percent: z.number().nullable(),
  grade: z.string().nullable(),
  passed: z.boolean(),
});
export type SubjectResult = z.infer<typeof SubjectResult>;

export const StudentResult = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), rollNo: z.number().int().nullable(), section: z.string() }),
  subjects: z.array(SubjectResult),
  total: z.number(),
  max: z.number(),
  percent: z.number().nullable(),
  grade: z.string().nullable(),
  passed: z.boolean(),
});
export type StudentResult = z.infer<typeof StudentResult>;

export const ClassResults = z.object({
  exam: z.object({ id: z.uuid(), name: z.string() }),
  class: z.object({ id: z.uuid(), name: z.string() }),
  papers: z.array(
    z.object({
      id: z.uuid(),
      subject: z.object({ id: z.uuid(), name: z.string() }),
      maxMarks: z.number(),
      average: z.number().nullable(),
      highest: z.number().nullable(),
    }),
  ),
  students: z.array(StudentResult),
  released: z.object({ at: z.string(), by: z.string().nullable() }).nullable(),
  /** sheets not checked yet; publishing waits for them */
  waiting: z.array(z.object({ section: z.string(), subject: z.string(), status: SheetStatus })),
  scale: z.string(),
});
export type ClassResults = z.infer<typeof ClassResults>;

/** For families: each exam of the year, its date sheet once sent, and the results once published. */
export const MyExam = z.object({
  id: z.uuid(),
  name: z.string(),
  weight: z.number().int(),
  datesheet: z.array(
    z.object({
      subject: z.string(),
      date: IsoDate,
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      maxMarks: z.number(),
      syllabus: z.string().nullable(),
    }),
  ),
  result: z
    .object({
      subjects: z.array(SubjectResult.extend({ classAverage: z.number().nullable(), highest: z.number().nullable() })),
      total: z.number(),
      max: z.number(),
      percent: z.number().nullable(),
      grade: z.string().nullable(),
      remark: z.string().nullable(),
      passed: z.boolean(),
      publishedAt: z.string(),
    })
    .nullable(),
  reportCard: z.object({ id: z.uuid(), status: z.enum(["queued", "ready", "failed"]) }).nullable(),
});
export type MyExam = z.infer<typeof MyExam>;

/** A class test for a family: coming up, written, or with the child's mark once it is out. */
export const MyTest = z.object({
  id: z.uuid(),
  name: z.string(),
  subject: z.string(),
  date: IsoDate,
  maxMarks: z.number(),
  syllabus: z.string().nullable(),
  result: z
    .object({
      value: z.number().nullable(),
      flag: MarkFlag.nullable(),
      percent: z.number().nullable(),
      grade: z.string().nullable(),
      passed: z.boolean(),
      classAverage: z.number().nullable(),
      highest: z.number().nullable(),
      publishedAt: z.string(),
    })
    .nullable(),
});
export type MyTest = z.infer<typeof MyTest>;

export const MyExams = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string().nullable() }),
  /** the year shown (this year unless another was picked, or a leaver's last year) */
  session: FamilyYear.nullable().default(null),
  /** the child has left: only exams and tests with marks out are listed */
  leftOn: IsoDate.nullable().default(null),
  today: IsoDate,
  exams: z.array(MyExam),
  /** this year's class tests for the child's section, newest first */
  tests: z.array(MyTest),
  /** the year so far from the weighted exams with results out */
  year: z
    .object({
      percent: z.number(),
      grade: z.string().nullable(),
      exams: z.array(z.object({ name: z.string(), weight: z.number().int(), percent: z.number() })),
    })
    .nullable(),
});
export type MyExams = z.infer<typeof MyExams>;

/* -------------------------------------------------------------- report cards */

export const CardStatus = z.enum(["queued", "ready", "failed"]);
export type CardStatus = z.infer<typeof CardStatus>;

export const ReportCardRow = z.object({
  id: z.uuid(),
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), rollNo: z.number().int().nullable(), section: z.string() }),
  status: CardStatus,
  error: z.string().nullable(),
  madeAt: z.string().nullable(),
});
export type ReportCardRow = z.infer<typeof ReportCardRow>;

/** A class's report cards for an exam: made when its results go out, and again when a published mark changes. */
export const ReportCardList = z.object({
  exam: z.object({ id: z.uuid(), name: z.string() }),
  class: z.object({ id: z.uuid(), name: z.string() }),
  /** false when the school's plan has no report cards */
  enabled: z.boolean(),
  released: z.boolean(),
  canRemake: z.boolean(),
  counts: z.object({ total: z.number().int(), ready: z.number().int(), queued: z.number().int(), failed: z.number().int() }),
  cards: z.array(ReportCardRow),
});
export type ReportCardList = z.infer<typeof ReportCardList>;

export const FileLink = z.object({ url: z.string(), expiresAt: z.string() });
export type FileLink = z.infer<typeof FileLink>;
