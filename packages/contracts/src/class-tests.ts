import { z } from "zod";
import { IsoDate } from "./common";
import { SheetStatus, TestResults } from "./exams";

// ---------------------------------------------------------------------------
// Class tests (the design's "Test"): a teacher sets a test for one section and
// subject (Unit test 1, its date, out of how much, what it covers). It shows
// to families as coming up, its marks are entered on a mark sheet like an
// exam paper's, and the school's setting decides who releases them.
// ---------------------------------------------------------------------------

const twoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

const TestFields = z.object({
  name: z.string().trim().min(2, "Name the test, e.g. Unit test 1.").max(60, "Keep it under 60 characters."),
  date: IsoDate,
  maxMarks: z.number().positive("Out of how many marks?").max(500, "At most 500 marks.").refine(twoDecimals, "Use at most two decimal places."),
  passMarks: z.preprocess(blankToNull, z.number().min(0).nullable()).default(null),
  syllabus: z.preprocess(blankToNull, z.string().trim().max(500, "Keep it under 500 characters.").nullable()).default(null),
});

const passFits = (t: { maxMarks: number; passMarks: number | null }) => t.passMarks === null || t.passMarks <= t.maxMarks;
const passFitsMessage = { path: ["passMarks"], message: "The pass mark is more than the test is out of." };

/** A new class test for a section and subject. */
export const ClassTestBody = TestFields.extend({ sectionId: z.uuid(), subjectId: z.uuid() }).refine(passFits, passFitsMessage);
export type ClassTestBody = z.input<typeof ClassTestBody>;

/** A test's name, day, marks and what it covers; its section and subject stay. */
export const ClassTestPatch = TestFields.refine(passFits, passFitsMessage);
export type ClassTestPatch = z.input<typeof ClassTestPatch>;

export const ClassTestView = z.object({
  id: z.uuid(),
  name: z.string(),
  date: IsoDate,
  maxMarks: z.number(),
  passMarks: z.number().nullable(),
  syllabus: z.string().nullable(),
  section: z.object({ id: z.uuid(), label: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  /** who set it, as they were named then */
  setBy: z.string().nullable(),
  createdAt: z.string(),
  /** its marks: where they are, how many are in, and once out, the average and highest */
  sheet: z.object({
    id: z.uuid(),
    status: SheetStatus,
    entered: z.number().int(),
    strength: z.number().int(),
    publishedAt: z.string().nullable(),
    average: z.number().nullable(),
    highest: z.number().nullable(),
  }),
  can: z.object({ edit: z.boolean(), remove: z.boolean() }),
});
export type ClassTestView = z.infer<typeof ClassTestView>;

/** upcoming: not written yet; marks: written, marks not out yet; published: marks out. */
export const TestFilter = z.enum(["upcoming", "marks", "published", "all"]);
export type TestFilter = z.infer<typeof TestFilter>;

export const ClassTestQuery = z.object({
  status: TestFilter.default("all"),
  sectionId: z.uuid().optional(),
  subjectId: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ClassTestQuery = z.input<typeof ClassTestQuery>;

export const ClassTestList = z.object({
  today: IsoDate,
  items: z.array(ClassTestView),
  nextCursor: z.string().nullable(),
  /** across everything this person sees, whatever the filter */
  counts: z.object({ upcoming: z.number().int(), marks: z.number().int(), published: z.number().int() }),
  /** the school's setting: who releases a test's marks */
  results: TestResults,
  canSetting: z.boolean(),
  canCreate: z.boolean(),
});
export type ClassTestList = z.infer<typeof ClassTestList>;

/** The sections (and their subjects) someone may set a test for this year. */
export const TestTargets = z.object({
  today: IsoDate,
  sections: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      subjects: z.array(z.object({ id: z.uuid(), name: z.string() })),
      /** the section's school days from today for six weeks (no holidays or days off), to offer as the test's day */
      days: z.array(IsoDate),
    }),
  ),
});
export type TestTargets = z.infer<typeof TestTargets>;

export const TestSettings = z.object({ results: TestResults });
export type TestSettings = z.infer<typeof TestSettings>;

/** Names to start from when setting a test. */
export const TEST_NAMES = ["Unit test 1", "Unit test 2", "Unit test 3", "Class test", "Quiz", "Spelling test"] as const;

/** Who sends a class test's marks to families (the school's choice), in words. */
export const TEST_RESULTS_INFO: Record<TestResults, { label: string; hint: string }> = {
  teacher: { label: "The teacher", hint: "Marks go to families as soon as the teacher submits them." },
  checked: { label: "After a check", hint: "The class teacher or the principal checks the marks, and they go out when checked." },
  office: { label: "The office", hint: "The teacher submits, then someone who publishes results sends them to families." },
};
