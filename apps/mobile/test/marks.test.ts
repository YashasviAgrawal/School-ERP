import type { MyExam, MyTest } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { dayParts } from "../src/lib/format";
import {
  byExam,
  countdown,
  daysUntil,
  entriesOf,
  isFresh,
  parseMark,
  problemOf,
  resultsFirst,
  sheetFigures,
  shownMark,
  splitExams,
  splitTests,
  testMark,
} from "../src/lib/marks";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("mark boxes", () => {
  it("reads marks, absent and exempt", () => {
    expect(parseMark("")).toEqual({ value: null, flag: null });
    expect(parseMark("  18 ")).toEqual({ value: 18, flag: null });
    expect(parseMark("17,5")).toEqual({ value: 17.5, flag: null });
    expect(parseMark("ab")).toEqual({ value: null, flag: "absent" });
    expect(parseMark("A")).toEqual({ value: null, flag: "absent" });
    expect(parseMark("ex")).toEqual({ value: null, flag: "exempt" });
    expect(parseMark("-2")).toBe("bad");
    expect(parseMark("twelve")).toBe("bad");
  });

  it("shows a saved mark the way it is typed", () => {
    expect(shownMark({ value: 18, flag: null })).toBe("18");
    expect(shownMark({ value: 17.5, flag: null })).toBe("17.5");
    expect(shownMark({ value: null, flag: "absent" })).toBe("AB");
    expect(shownMark({ value: null, flag: "exempt" })).toBe("EX");
    expect(shownMark({ value: null, flag: null })).toBe("");
    for (const text of ["18", "17.5", "AB", "EX", ""]) {
      const p = parseMark(text);
      expect(p !== "bad" && shownMark(p)).toBe(text);
    }
  });

  it("flags what the API would refuse", () => {
    expect(problemOf("40", 40)).toBeNull();
    expect(problemOf("41", 40)).toBe("over");
    expect(problemOf("12.25", 40)).toBeNull();
    expect(problemOf("12.125", 40)).toBe("decimals");
    expect(problemOf("x", 40)).toBe("bad");
    expect(problemOf("AB", 40)).toBeNull();
  });

  it("works out the sheet's figures as typed", () => {
    const f = sheetFigures(["30", "10", "AB", "EX", "", "x"], 13);
    expect(f.filled).toBe(4);
    // absent counts as 0, exempt and empty are left out
    expect(f.counted).toBe(3);
    expect(f.average).toBe(13.3);
    expect(f.highest).toBe(30);
    expect(f.passed).toBe(1);
    expect(sheetFigures(["", ""], 13)).toEqual({ filled: 0, counted: 0, average: null, highest: null, passed: 0 });
  });

  it("sends every box that reads as a mark", () => {
    const rows = [1, 2, 3, 4].map((n) => ({ student: { id: id(n) } }));
    const out = entriesOf(rows, { [id(1)]: "18", [id(2)]: "ab", [id(3)]: "oops" });
    expect(out).toEqual([
      { studentId: id(1), value: 18, flag: null },
      { studentId: id(2), value: null, flag: "absent" },
      { studentId: id(4), value: null, flag: null },
    ]);
  });
});

const paper = (subject: string, date: string, startsAt: string | null = "09:00") => ({ subject, date, startsAt, endsAt: null, maxMarks: 40, syllabus: null });

const exam = (over: Partial<MyExam>): MyExam => ({
  id: id(1),
  name: "Exam",
  weight: 0,
  datesheet: [],
  result: null,
  reportCard: null,
  ...over,
});

const result = (publishedAt: string): MyExam["result"] => ({
  subjects: [],
  total: 0,
  max: 0,
  percent: null,
  grade: null,
  remark: null,
  passed: true,
  publishedAt,
});

describe("a family's exams", () => {
  const today = "2026-12-16";
  const exams = [
    exam({ id: id(1), name: "Periodic test 1", datesheet: [paper("Maths", "2026-08-01")], result: result("2026-08-20T10:00:00Z") }),
    exam({ id: id(2), name: "Half-yearly", datesheet: [paper("Maths", "2026-12-01")], result: result("2026-12-10T10:00:00Z") }),
    exam({ id: id(3), name: "Unit test", datesheet: [paper("Science", "2026-12-05")] }),
    exam({
      id: id(4),
      name: "Periodic test 2",
      datesheet: [paper("Science", "2026-12-20"), paper("English", "2026-12-16", "11:00"), paper("Maths", "2026-12-16", "09:00"), paper("Hindi", "2026-12-10")],
    }),
    exam({ id: id(5), name: "Annual" }),
  ];

  it("lists the papers still to come, soonest first", () => {
    const { upcoming } = splitExams(exams, today);
    expect(upcoming.map((p) => `${p.subject} ${p.date}`)).toEqual(["Maths 2026-12-16", "English 2026-12-16", "Science 2026-12-20"]);
    expect(upcoming[0].exam).toBe("Periodic test 2");
  });

  it("puts the latest results first and keeps written exams waiting", () => {
    const { results, waiting } = splitExams(exams, today);
    expect(results.map((e) => e.name)).toEqual(["Half-yearly", "Periodic test 1"]);
    // not the exam still being written, nor the one with no date sheet
    expect(waiting.map((e) => e.name)).toEqual(["Unit test"]);
  });

  it("groups the papers to come by exam, with a shared syllabus once", () => {
    const groups = byExam([
      { ...paper("Maths", "2026-12-16"), exam: "Periodic test 2", syllabus: "Dec and Jan" },
      { ...paper("Science", "2026-12-17"), exam: "Periodic test 2", syllabus: "Dec and Jan" },
      { ...paper("Art", "2026-12-18"), exam: "Art test", syllabus: "Clay" },
      { ...paper("Music", "2026-12-19"), exam: "Art test", syllabus: "Ragas" },
    ]);
    expect(groups.map((g) => [g.exam, g.syllabus, g.papers.length])).toEqual([
      ["Periodic test 2", "Dec and Jan", 2],
      ["Art test", null, 2],
    ]);
  });

  it("puts fresh results above the date sheet unless a paper is near", () => {
    // published 10:00 UTC on 10 Dec: 10 Dec in India, six days before today
    expect(isFresh("2026-12-10T10:00:00Z", today)).toBe(true);
    expect(isFresh("2026-12-01T19:00:00Z", today)).toBe(true); // 2 Dec in India: 14 days
    expect(isFresh("2026-12-01T10:00:00Z", today)).toBe(false);
    const out = [exam({ name: "Half-yearly", result: result("2026-12-10T10:00:00Z") })];
    expect(resultsFirst({ upcoming: [], results: out }, today)).toBe(true);
    expect(resultsFirst({ upcoming: [{ ...paper("Maths", "2027-01-21"), exam: "PT2" }], results: out }, today)).toBe(true);
    expect(resultsFirst({ upcoming: [{ ...paper("Maths", "2026-12-20"), exam: "PT2" }], results: out }, today)).toBe(false);
    expect(resultsFirst({ upcoming: [], results: [exam({ result: result("2026-08-20T10:00:00Z") })] }, today)).toBe(false);
  });

  it("says when a paper is", () => {
    expect(countdown("2026-12-16", today)).toEqual({ key: "exams.today", n: 0 });
    expect(countdown("2026-12-17", today)).toEqual({ key: "exams.tomorrow", n: 1 });
    expect(countdown("2026-12-21", today)).toEqual({ key: "exams.inDays", n: 5 });
    expect(dayParts("2027-01-21")).toEqual({ day: "21", month: "Jan", weekday: "Thu" });
  });

  it("counts the days to a paper", () => {
    expect(daysUntil("2026-12-16", today)).toBe(0);
    expect(daysUntil("2026-12-17", today)).toBe(1);
    expect(daysUntil("2027-01-01", today)).toBe(16);
  });
});

describe("a family's class tests", () => {
  const today = "2026-12-22";
  const test = (n: number, subject: string, date: string, out?: string, value: number | null = 15.5): MyTest => ({
    id: id(n),
    name: `Test ${n}`,
    subject,
    date,
    maxMarks: 25,
    syllabus: null,
    result: out
      ? { value, flag: null, percent: value == null ? null : (value / 25) * 100, grade: "B1", passed: true, classAverage: 15.4, highest: 24, publishedAt: out }
      : null,
  });
  const tests = [
    test(1, "Mathematics", "2026-12-10", "2026-12-12T10:00:00Z"),
    test(2, "Science", "2026-12-21"),
    test(3, "Mathematics", "2026-12-23"),
    test(4, "English", "2027-01-07"),
    test(5, "Hindi", "2026-12-22"),
  ];

  it("splits them into coming up, waiting for marks and marks out", () => {
    const { upcoming, waiting, results } = splitTests(tests, today);
    // today's test is still coming up until its marks are out
    expect(upcoming.map((x) => x.subject)).toEqual(["Hindi", "Mathematics", "English"]);
    expect(waiting.map((x) => x.subject)).toEqual(["Science"]);
    expect(results.map((x) => x.name)).toEqual(["Test 1"]);
  });

  it("shows a mark out of the test's marks, or AB and EX", () => {
    const r = test(1, "Mathematics", "2026-12-10", "2026-12-12T10:00:00Z").result!;
    expect(testMark(r, 25)).toBe("15.5/25");
    expect(testMark({ ...r, value: null, flag: "absent" }, 25)).toBe("AB");
    expect(testMark({ ...r, value: null, flag: "exempt" }, 25)).toBe("EX");
  });

  it("puts fresh test marks first unless a paper or test is near", () => {
    const split = { upcoming: [], results: [] };
    const out = splitTests([test(1, "Mathematics", "2026-12-10", "2026-12-21T10:00:00Z")], today);
    expect(resultsFirst(split, today, out)).toBe(true);
    // a test tomorrow keeps the dates on top
    const soon = splitTests([test(1, "Mathematics", "2026-12-10", "2026-12-21T10:00:00Z"), test(3, "Mathematics", "2026-12-23")], today);
    expect(resultsFirst(split, today, soon)).toBe(false);
    // an exam's old results don't win over the dates
    expect(resultsFirst({ upcoming: [], results: [exam({ result: result("2026-08-20T10:00:00Z") })] }, today, splitTests([], today))).toBe(false);
  });
});
