import { z } from "zod";
import { CardStatus, FileLink } from "./exams";

/*
 * The exam paper engine (Module 9, an add-on): a bank of questions by class,
 * subject and syllabus chapter; blueprints that say how a paper is built
 * (its sections, the chapters it covers and the mix of easy, medium and hard
 * questions); and papers drawn from the bank by a blueprint, with an answer
 * key, as PDFs. The draw is seeded, so the same seed gives the same paper.
 */

export const QUESTION_TYPES = ["mcq", "very_short", "short", "long", "case_based"] as const;
export const QuestionType = z.enum(QUESTION_TYPES);
export type QuestionType = z.infer<typeof QuestionType>;
export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  mcq: "Multiple choice",
  very_short: "Very short answer",
  short: "Short answer",
  long: "Long answer",
  case_based: "Case-based",
};

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export const Difficulty = z.enum(DIFFICULTIES);
export type Difficulty = z.infer<typeof Difficulty>;
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

const halves = (v: number) => Math.abs(Math.round(v * 2) - v * 2) < 1e-9;
const QuestionMarks = z
  .number({ error: "Enter the marks." })
  .positive("Marks must be more than 0.")
  .max(100, "A question is worth at most 100 marks.")
  .refine(halves, "Use whole or half marks, like 2 or 2.5.");

/** The letter of a choice: (a), (b), ... */
export const choiceLetter = (i: number) => String.fromCharCode(97 + i);

/* ------------------------------------------------------------- questions */

export const QuestionBody = z
  .object({
    classId: z.uuid(),
    subjectId: z.uuid(),
    chapterId: z.uuid().nullable().default(null),
    type: QuestionType,
    marks: QuestionMarks,
    difficulty: Difficulty,
    text: z.string().trim().min(5, "Write the question.").max(4000, "Keep the question under 4,000 characters."),
    options: z.array(z.string().trim().min(1, "Fill in every choice, or remove it.").max(500)).max(6, "At most 6 choices.").default([]),
    answer: z.string().trim().max(4000).nullable().default(null),
  })
  .superRefine((q, ctx) => {
    if (q.type === "mcq") {
      if (q.options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "A multiple-choice question needs at least 2 choices." });
      const seen = new Set<string>();
      q.options.forEach((o, i) => {
        const k = o.toLowerCase();
        if (seen.has(k)) ctx.addIssue({ code: "custom", path: ["options", i], message: "This choice is already on the list." });
        seen.add(k);
      });
      if (!q.answer) ctx.addIssue({ code: "custom", path: ["answer"], message: "Pick the right choice." });
      else if (!q.options.includes(q.answer)) ctx.addIssue({ code: "custom", path: ["answer"], message: "The answer must be one of the choices." });
    } else if (q.options.length) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "Only multiple-choice questions have choices." });
    }
  });
export type QuestionBody = z.input<typeof QuestionBody>;

export const QuestionView = z.object({
  id: z.uuid(),
  class: z.object({ id: z.uuid(), name: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  chapter: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  type: QuestionType,
  marks: z.number(),
  difficulty: Difficulty,
  text: z.string(),
  options: z.array(z.string()),
  answer: z.string().nullable(),
  createdBy: z.string().nullable(),
  updatedAt: z.string(),
  /** how many papers have used it */
  used: z.number().int(),
});
export type QuestionView = z.infer<typeof QuestionView>;

export const QuestionPage = z.object({
  items: z.array(QuestionView),
  nextCursor: z.string().nullable(),
  total: z.number().int(),
  /** what the bank holds for the filter, by type and difficulty */
  counts: z.object({ byType: z.record(z.string(), z.number().int()), byDifficulty: z.record(z.string(), z.number().int()) }),
});
export type QuestionPage = z.infer<typeof QuestionPage>;

/** The classes and subjects a member writes questions and papers for, with what the bank holds for each. */
export const PaperSubjects = z.object({
  classes: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      subjects: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          questions: z.number().int(),
          blueprints: z.number().int(),
          papers: z.number().int(),
          /** the syllabus chapters, in order (none until the syllabus is set) */
          chapters: z.array(z.object({ id: z.uuid(), name: z.string() })),
        }),
      ),
    }),
  ),
});
export type PaperSubjects = z.infer<typeof PaperSubjects>;

/* ------------------------------------------------------------ blueprints */

export const BlueprintSection = z.object({
  title: z.string().trim().min(1, "Name the section, like Section A.").max(60),
  type: QuestionType,
  count: z.number().int().min(1, "At least 1 question.").max(60, "At most 60 questions in a section."),
  marks: QuestionMarks,
});
export type BlueprintSection = z.infer<typeof BlueprintSection>;

export const Mix = z
  .object({
    easy: z.number().int().min(0).max(100),
    medium: z.number().int().min(0).max(100),
    hard: z.number().int().min(0).max(100),
  })
  .refine((m) => m.easy + m.medium + m.hard === 100, "Easy, medium and hard must add up to 100%.");
export type Mix = z.infer<typeof Mix>;

export const BlueprintBody = z
  .object({
    classId: z.uuid(),
    subjectId: z.uuid(),
    name: z.string().trim().min(2, "Name the blueprint, like Half-yearly pattern.").max(80),
    minutes: z.number().int().min(10, "At least 10 minutes.").max(600, "At most 10 hours."),
    instructions: z.string().trim().max(2000).nullable().default(null),
    sections: z.array(BlueprintSection).min(1, "Add at least one section.").max(12, "At most 12 sections."),
    chapterIds: z.array(z.uuid()).max(200).default([]),
    mix: Mix,
  })
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.sections.forEach((s, i) => {
      const k = s.title.toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: "custom", path: ["sections", i, "title"], message: "Another section has this name." });
      seen.add(k);
    });
  });
export type BlueprintBody = z.input<typeof BlueprintBody>;

/** What the bank can supply for each section of a blueprint. */
export const SupplyRow = z.object({ title: z.string(), needed: z.number().int(), available: z.number().int(), short: z.number().int() });
export type SupplyRow = z.infer<typeof SupplyRow>;

export const QuestionPaperSummary = z.object({
  id: z.uuid(),
  title: z.string(),
  seed: z.number().int(),
  totalMarks: z.number(),
  questions: z.number().int(),
  status: CardStatus,
  error: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type QuestionPaperSummary = z.infer<typeof QuestionPaperSummary>;

export const BlueprintSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  class: z.object({ id: z.uuid(), name: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  minutes: z.number().int(),
  totalMarks: z.number(),
  questions: z.number().int(),
  papers: z.number().int(),
  /** true when the bank has enough questions for every section */
  ready: z.boolean(),
  updatedAt: z.string(),
});
export type BlueprintSummary = z.infer<typeof BlueprintSummary>;

export const BlueprintView = BlueprintSummary.extend({
  instructions: z.string().nullable(),
  sections: z.array(BlueprintSection),
  chapters: z.array(z.object({ id: z.uuid(), name: z.string() })),
  mix: z.object({ easy: z.number().int(), medium: z.number().int(), hard: z.number().int() }),
  supply: z.array(SupplyRow),
  recent: z.array(QuestionPaperSummary),
});
export type BlueprintView = z.infer<typeof BlueprintView>;

/* ---------------------------------------------------------------- papers */

export const GenerateBody = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  /** the same seed draws the same questions; left out, a new one is picked */
  seed: z.number().int().min(1).max(2_147_483_647).optional(),
});
export type GenerateBody = z.input<typeof GenerateBody>;

export const PaperQuestion = z.object({
  id: z.uuid(),
  text: z.string(),
  options: z.array(z.string()),
  answer: z.string().nullable(),
  marks: z.number(),
  difficulty: Difficulty,
  chapter: z.string().nullable(),
});
export type PaperQuestion = z.infer<typeof PaperQuestion>;

export const PaperLayoutSection = z.object({ title: z.string(), type: QuestionType, marks: z.number(), questions: z.array(PaperQuestion) });
export type PaperLayoutSection = z.infer<typeof PaperLayoutSection>;

export const QuestionPaperView = QuestionPaperSummary.extend({
  blueprint: z.object({ id: z.uuid(), name: z.string() }),
  class: z.object({ id: z.uuid(), name: z.string() }),
  subject: z.object({ id: z.uuid(), name: z.string() }),
  minutes: z.number().int(),
  sections: z.array(PaperLayoutSection),
  mix: z.object({ easy: z.number().int(), medium: z.number().int(), hard: z.number().int() }),
});
export type QuestionPaperView = z.infer<typeof QuestionPaperView>;

export const PaperLinks = z.object({ paper: FileLink, key: FileLink });
export type PaperLinks = z.infer<typeof PaperLinks>;

/* -------------------------------------------------------------- the draw */

/** A question as the draw sees it. The pool comes in syllabus order (by chapter, then oldest first). */
export type PoolQuestion = { id: string; type: QuestionType; marks: number; difficulty: Difficulty; chapterId: string | null };
type DrawPlan = { sections: { title: string; type: QuestionType; count: number; marks: number }[]; chapterIds: string[]; mix: Mix };

/** A small, fast seeded random number generator (mulberry32): the same seed gives the same numbers. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rnd: () => number) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** How many of a section's questions should be easy, medium and hard: the mix rounded so the counts add up (largest remainder). */
export function difficultyTargets(count: number, mix: Mix): Record<Difficulty, number> {
  const exact = DIFFICULTIES.map((d) => ({ d, v: (count * mix[d]) / 100 }));
  const out = Object.fromEntries(exact.map((e) => [e.d, Math.floor(e.v)])) as Record<Difficulty, number>;
  let left = count - DIFFICULTIES.reduce((a, d) => a + out[d], 0);
  // ties go to medium, then easy
  const order = [...exact].sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)) || rank(a.d) - rank(b.d));
  for (const e of order) {
    if (left <= 0) break;
    out[e.d]++;
    left--;
  }
  return out;
}
const rank = (d: Difficulty) => (d === "medium" ? 0 : d === "easy" ? 1 : 2);

const fits = (q: PoolQuestion, s: { type: QuestionType; marks: number }, chapters: Set<string> | null) =>
  q.type === s.type && Math.abs(q.marks - s.marks) < 1e-9 && (!chapters || (q.chapterId !== null && chapters.has(q.chapterId)));

/** What the bank can give each section, counting questions an earlier section of the same type and marks needs first. */
export function supplyOf(pool: PoolQuestion[], plan: DrawPlan): SupplyRow[] {
  const chapters = plan.chapterIds.length ? new Set(plan.chapterIds) : null;
  const taken = new Map<string, number>();
  return plan.sections.map((s) => {
    const k = `${s.type}:${s.marks}`;
    const matching = pool.filter((q) => fits(q, s, chapters)).length;
    const available = Math.max(0, matching - (taken.get(k) ?? 0));
    taken.set(k, (taken.get(k) ?? 0) + s.count);
    return { title: s.title, needed: s.count, available, short: Math.max(0, s.count - available) };
  });
}

/** Take n questions, one chapter at a time in turn, so a paper covers the chapters evenly. */
function acrossChapters(list: PoolQuestion[], n: number, rnd: () => number, fresh: (q: PoolQuestion) => boolean) {
  const groups = new Map<string, PoolQuestion[]>();
  for (const q of list) {
    const k = q.chapterId ?? "-";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(q);
  }
  // within a chapter, questions no recent paper used come first
  const queues = shuffle([...groups.values()], rnd).map((g) => [...g.filter(fresh), ...g.filter((q) => !fresh(q))]);
  const out: PoolQuestion[] = [];
  while (out.length < n && queues.some((q) => q.length)) {
    for (const q of queues) {
      if (out.length >= n) break;
      const next = q.shift();
      if (next) out.push(next);
    }
  }
  return out;
}

export type Draw = { ok: true; sections: string[][]; mix: Record<Difficulty, number> } | { ok: false; short: SupplyRow[] };

/**
 * Draw a paper from the bank. Each section takes questions of its type and
 * marks from the chosen chapters, as near the mix as the bank allows (a
 * difficulty that runs short borrows from the next one), spread across the
 * chapters, preferring questions the last papers didn't use. Within a
 * section the questions run easy to hard, in syllabus order. The same seed
 * and bank give the same paper.
 */
export function drawPaper(pool: PoolQuestion[], plan: DrawPlan, seed: number, recentlyUsed: ReadonlySet<string> = new Set()): Draw {
  const short = supplyOf(pool, plan).filter((r) => r.short > 0);
  if (short.length) return { ok: false, short };
  const rnd = seeded(seed);
  const chapters = plan.chapterIds.length ? new Set(plan.chapterIds) : null;
  const position = new Map(pool.map((q, i) => [q.id, i]));
  const used = new Set<string>();
  const mix: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const sections: string[][] = [];
  for (const s of plan.sections) {
    const candidates = shuffle(
      pool.filter((q) => !used.has(q.id) && fits(q, s, chapters)),
      rnd,
    );
    const by = Object.fromEntries(DIFFICULTIES.map((d) => [d, candidates.filter((q) => q.difficulty === d)])) as Record<Difficulty, PoolQuestion[]>;
    const want = difficultyTargets(s.count, plan.mix);
    const take: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
    let missing = 0;
    for (const d of DIFFICULTIES) {
      take[d] = Math.min(want[d], by[d].length);
      missing += want[d] - take[d];
    }
    // borrow what's missing from the nearest difficulty with questions to spare
    const near: Record<Difficulty, Difficulty[]> = { easy: ["medium", "hard"], medium: ["easy", "hard"], hard: ["medium", "easy"] };
    for (const d of DIFFICULTIES) {
      let gap = want[d] - take[d];
      for (const n of near[d]) {
        if (gap <= 0) break;
        const spare = by[n].length - take[n];
        const add = Math.min(spare, gap);
        take[n] += add;
        gap -= add;
        missing -= add;
      }
    }
    if (missing > 0) return { ok: false, short: [{ title: s.title, needed: s.count, available: s.count - missing, short: missing }] };
    const picked = DIFFICULTIES.flatMap((d) => {
      mix[d] += take[d];
      return acrossChapters(by[d], take[d], rnd, (q) => !recentlyUsed.has(q.id)).sort((a, b) => position.get(a.id)! - position.get(b.id)!);
    });
    for (const q of picked) used.add(q.id);
    sections.push(picked.map((q) => q.id));
  }
  return { ok: true, sections, mix };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Section B needs 6 short answer questions of 3 marks; the bank has 4 from the chosen chapters. Add 2 more, or ask for fewer." */
export function shortfallMessage(rows: SupplyRow[], sections: { title: string; type: QuestionType; marks: number }[]) {
  const r = rows[0]!;
  const s = sections.find((x) => x.title === r.title);
  const kind = s ? `${QUESTION_TYPE_LABEL[s.type].toLowerCase()} questions of ${plural(s.marks, "mark")}` : "questions";
  const more = rows.length > 1 ? ` ${plural(rows.length - 1, "other section")} ${rows.length === 2 ? "is" : "are"} short too.` : "";
  return `${r.title} needs ${r.needed} ${kind}; the bank has ${r.available} from the chosen chapters. Add ${r.short} more, or ask for fewer.${more}`;
}

/** The marks a blueprint's paper is out of. */
export const blueprintTotal = (sections: { count: number; marks: number }[]) => Math.round(sections.reduce((a, s) => a + s.count * s.marks, 0) * 100) / 100;
