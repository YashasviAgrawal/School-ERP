import { describe, expect, it } from "vitest";
import {
  BlueprintBody,
  type Difficulty,
  type PoolQuestion,
  QuestionBody,
  type QuestionType,
  blueprintTotal,
  difficultyTargets,
  drawPaper,
  seeded,
  shortfallMessage,
  supplyOf,
} from "./papers";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CH = [id(9001), id(9002), id(9003)];

/** A bank: for each chapter, `per` questions of each difficulty of a type and marks. */
function bank(type: QuestionType, marks: number, per: Record<Difficulty, number>, start: number): PoolQuestion[] {
  const out: PoolQuestion[] = [];
  let n = start;
  for (const chapterId of CH)
    for (const d of ["easy", "medium", "hard"] as const) for (let i = 0; i < per[d]; i++) out.push({ id: id(n++), type, marks, difficulty: d, chapterId });
  return out;
}

const pool = [...bank("mcq", 1, { easy: 4, medium: 4, hard: 2 }, 1), ...bank("short", 3, { easy: 2, medium: 3, hard: 2 }, 100)];
const plan = {
  sections: [
    { title: "Section A", type: "mcq" as const, count: 10, marks: 1 },
    { title: "Section B", type: "short" as const, count: 6, marks: 3 },
  ],
  chapterIds: [],
  mix: { easy: 30, medium: 50, hard: 20 },
};

describe("the paper draw", () => {
  it("is repeatable: the same seed and bank give the same paper, another seed another", () => {
    const a = drawPaper(pool, plan, 42);
    const b = drawPaper(pool, plan, 42);
    const c = drawPaper(pool, plan, 43);
    expect(a).toEqual(b);
    expect(a.ok && c.ok && a.sections.flat().join() !== c.sections.flat().join()).toBe(true);
    const r = seeded(7);
    const first = [r(), r(), r()];
    const again = seeded(7);
    expect([again(), again(), again()]).toEqual(first);
    expect(first.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it("rounds the mix so the counts add up", () => {
    expect(difficultyTargets(10, { easy: 30, medium: 50, hard: 20 })).toEqual({ easy: 3, medium: 5, hard: 2 });
    expect(difficultyTargets(6, { easy: 30, medium: 50, hard: 20 })).toEqual({ easy: 2, medium: 3, hard: 1 });
    expect(difficultyTargets(1, { easy: 34, medium: 33, hard: 33 })).toEqual({ easy: 1, medium: 0, hard: 0 });
    expect(difficultyTargets(3, { easy: 0, medium: 100, hard: 0 })).toEqual({ easy: 0, medium: 3, hard: 0 });
  });

  it("follows the mix, runs easy to hard, spreads across chapters and never repeats a question", () => {
    const d = drawPaper(pool, plan, 7);
    if (!d.ok) throw new Error("expected a paper");
    const byId = new Map(pool.map((q) => [q.id, q]));
    const a = d.sections[0]!.map((x) => byId.get(x)!);
    const b = d.sections[1]!.map((x) => byId.get(x)!);
    expect(a.map((q) => q.difficulty).join()).toBe("easy,easy,easy,medium,medium,medium,medium,medium,hard,hard");
    expect(a.every((q) => q.type === "mcq" && q.marks === 1)).toBe(true);
    expect(b.every((q) => q.type === "short" && q.marks === 3)).toBe(true);
    // 3 easy from 3 chapters: one from each
    expect(new Set(a.slice(0, 3).map((q) => q.chapterId)).size).toBe(3);
    expect(new Set(d.sections.flat()).size).toBe(16);
    expect(d.mix).toEqual({ easy: 5, medium: 8, hard: 3 });
  });

  it("borrows from the nearest difficulty when one runs short", () => {
    const thin = bank("long", 5, { easy: 1, medium: 1, hard: 0 }, 300);
    const d = drawPaper(thin, { sections: [{ title: "Section E", type: "long", count: 4, marks: 5 }], chapterIds: [], mix: { easy: 0, medium: 50, hard: 50 } }, 1);
    expect(d.ok && d.mix).toEqual({ easy: 1, medium: 3, hard: 0 });
  });

  it("keeps to the chosen chapters and prefers questions recent papers didn't use", () => {
    const only = { ...plan, chapterIds: [CH[0]!], sections: [{ title: "Section A", type: "mcq" as const, count: 4, marks: 1 }] };
    const d = drawPaper(pool, only, 3);
    if (!d.ok) throw new Error("expected a paper");
    expect(d.sections[0]!.every((x) => pool.find((q) => q.id === x)!.chapterId === CH[0])).toBe(true);
    const again = drawPaper(pool, only, 3, new Set(d.sections[0]));
    if (!again.ok) throw new Error("expected a paper");
    const overlap = again.sections[0]!.filter((x) => d.sections[0]!.includes(x));
    expect(overlap.length).toBeLessThan(4);
  });

  it("says which section the bank can't fill, counting questions an earlier section takes", () => {
    const greedy = {
      ...plan,
      sections: [
        { title: "Section A", type: "mcq" as const, count: 25, marks: 1 },
        { title: "Section B", type: "mcq" as const, count: 6, marks: 1 },
      ],
    };
    expect(supplyOf(pool, greedy)).toEqual([
      { title: "Section A", needed: 25, available: 30, short: 0 },
      { title: "Section B", needed: 6, available: 5, short: 1 },
    ]);
    const d = drawPaper(pool, greedy, 1);
    expect(d.ok).toBe(false);
    if (d.ok) return;
    expect(shortfallMessage(d.short, greedy.sections)).toBe(
      "Section B needs 6 multiple choice questions of 1 mark; the bank has 5 from the chosen chapters. Add 1 more, or ask for fewer.",
    );
    expect(blueprintTotal(plan.sections)).toBe(28);
  });
});

describe("questions and blueprints", () => {
  const base = { classId: id(1), subjectId: id(2), marks: 1, difficulty: "easy" as const, text: "What is 7 x 8?" };
  it("checks a multiple-choice question's choices and answer", () => {
    expect(QuestionBody.safeParse({ ...base, type: "mcq", options: ["54", "56"], answer: "56" }).success).toBe(true);
    const one = QuestionBody.safeParse({ ...base, type: "mcq", options: ["56"], answer: "56" });
    expect(one.error?.issues[0]?.message).toBe("A multiple-choice question needs at least 2 choices.");
    const wrong = QuestionBody.safeParse({ ...base, type: "mcq", options: ["54", "56"], answer: "58" });
    expect(wrong.error?.issues[0]?.message).toBe("The answer must be one of the choices.");
    const twice = QuestionBody.safeParse({ ...base, type: "mcq", options: ["56", "56"], answer: "56" });
    expect(twice.error?.issues[0]?.message).toBe("This choice is already on the list.");
    const choices = QuestionBody.safeParse({ ...base, type: "short", options: ["a"] });
    expect(choices.error?.issues[0]?.message).toBe("Only multiple-choice questions have choices.");
    const half = QuestionBody.safeParse({ ...base, type: "short", marks: 2.25 });
    expect(half.error?.issues[0]?.message).toBe("Use whole or half marks, like 2 or 2.5.");
  });

  it("needs a mix that adds up and sections with different names", () => {
    const bp = { classId: id(1), subjectId: id(2), name: "Half-yearly pattern", minutes: 180, sections: plan.sections, mix: { easy: 30, medium: 50, hard: 20 } };
    expect(BlueprintBody.safeParse(bp).success).toBe(true);
    expect(BlueprintBody.safeParse({ ...bp, mix: { easy: 30, medium: 50, hard: 30 } }).error?.issues[0]?.message).toBe(
      "Easy, medium and hard must add up to 100%.",
    );
    const same = BlueprintBody.safeParse({ ...bp, sections: [plan.sections[0], { ...plan.sections[1], title: "section a" }] });
    expect(same.error?.issues[0]?.message).toBe("Another section has this name.");
  });
});
