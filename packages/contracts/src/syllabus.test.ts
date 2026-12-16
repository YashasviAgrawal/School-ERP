import { describe, expect, it } from "vitest";
import { type PaceChapter, SaveSyllabus, paceOf, weeksLabel } from "./syllabus";

let n = 0;
const ch = (weeks: number, topics: number, finished = 0): PaceChapter => ({
  id: `01a275ab-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  title: `Chapter ${n}`,
  weeks,
  topics,
  finished,
});

describe("paceOf", () => {
  it("has no plan without topics", () => {
    expect(paceOf([], 3).status).toBe("no_plan");
    expect(paceOf([ch(2, 0)], 3).status).toBe("no_plan");
  });

  it("hasn't started before teaching time has passed and nothing is finished", () => {
    const p = paceOf([ch(2, 4), ch(3, 3)], 0);
    expect(p.status).toBe("not_started");
    expect(p.expectedWeeks).toBe(0);
    expect(p.expected?.title).toBe(p.current?.title);
  });

  it("hasn't started while no lesson has been logged, however long the plan has run", () => {
    expect(paceOf([ch(2, 4), ch(3, 3)], 4, { logged: false }).status).toBe("not_started");
    expect(paceOf([ch(2, 4), ch(3, 3)], 4, { logged: true }).status).toBe("behind");
    expect(paceOf([ch(2, 4), ch(3, 3)], 4).status).toBe("behind");
  });

  it("counts each finished topic as its share of the chapter's weeks", () => {
    // 2 of 4 topics of a 2-week chapter = 1 week done; 2 weeks have passed
    const a = ch(2, 4, 2);
    const b = ch(3, 3);
    const p = paceOf([a, b], 2);
    expect(p.doneWeeks).toBe(1);
    expect(p.expectedWeeks).toBe(2);
    expect(p.weeksOff).toBe(-1);
    expect(p.status).toBe("behind");
    expect(p.current?.id).toBe(a.id);
    expect(p.expected?.id).toBe(b.id);
    expect(p.percent).toBe(20);
    expect(p.topicsDone).toBe(2);
    expect(p.topicsTotal).toBe(7);
  });

  it("is on track within a week of the plan, either way", () => {
    expect(paceOf([ch(2, 4, 3), ch(3, 3)], 2).status).toBe("on_track");
    expect(paceOf([ch(2, 4, 4), ch(3, 6, 1)], 2).status).toBe("on_track");
  });

  it("is ahead a whole week past the plan", () => {
    expect(paceOf([ch(2, 4, 4), ch(3, 3, 2)], 2).status).toBe("ahead");
    // finishing a topic before teaching time starts is ahead too
    expect(paceOf([ch(2, 4, 1)], 0).status).toBe("ahead");
  });

  it("is finished when every topic is, and never expects more than the plan", () => {
    const p = paceOf([ch(1, 2, 2), ch(1, 1, 1)], 40);
    expect(p.status).toBe("done");
    expect(p.expectedWeeks).toBe(2);
    expect(p.current).toBeNull();
    expect(p.percent).toBe(100);
  });

  it("expects the last chapter once the plan's time is up", () => {
    const last = ch(1, 2);
    expect(paceOf([ch(1, 2), last], 9).expected?.id).toBe(last.id);
  });
});

describe("weeks", () => {
  it("reads as words", () => {
    expect(weeksLabel(1)).toBe("1 week");
    expect(weeksLabel(0.5)).toBe("½ week");
    expect(weeksLabel(2.5)).toBe("2½ weeks");
    expect(weeksLabel(3)).toBe("3 weeks");
  });

  it("are whole or half weeks in a syllabus", () => {
    const base = { chapters: [{ title: "Fractions", weeks: 2, topics: [{ title: "Like fractions" }] }] };
    expect(SaveSyllabus.safeParse(base).success).toBe(true);
    expect(SaveSyllabus.safeParse({ ...base, chapters: [{ ...base.chapters[0], weeks: 1.5 }] }).success).toBe(true);
    const bad = SaveSyllabus.safeParse({ ...base, chapters: [{ ...base.chapters[0], weeks: 1.3 }] });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe("Use whole or half weeks.");
  });
});
