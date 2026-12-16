import { describe, expect, it } from "vitest";
import {
  DateSheetBody,
  GradingScaleBody,
  PaperRow,
  SCALE_TEMPLATES,
  examTotal,
  fmtMarks,
  gradeFor,
  passedPaper,
  scaleProblem,
  scorePercent,
  sheetStats,
  weightedPercent,
} from "./exams";

const s = (value: number | null, flag: "absent" | "exempt" | null = null, max = 80, pass: number | null = 26) => ({ value, flag, max, pass });

describe("grading", () => {
  it("gives the highest grade a percentage reaches", () => {
    const cbse = SCALE_TEMPLATES.cbse.bands;
    expect(gradeFor(cbse, 91)?.grade).toBe("A1");
    expect(gradeFor(cbse, 90.9)?.grade).toBe("A2");
    expect(gradeFor(cbse, 33)?.grade).toBe("D");
    expect(gradeFor(cbse, 0)?.grade).toBe("E");
    expect(gradeFor(cbse, null)).toBeNull();
  });

  it("explains what is wrong with a scale", () => {
    expect(scaleProblem(SCALE_TEMPLATES.icse.bands)).toBeNull();
    expect(scaleProblem([])).toBe("Add at least one grade.");
    expect(scaleProblem([{ min: 50, grade: "A" }])).toMatch(/lowest grade must start at 0%/);
    expect(
      scaleProblem([
        { min: 50, grade: "A" },
        { min: 0, grade: "a" },
      ]),
    ).toBe('"a" is listed twice.');
    expect(
      scaleProblem([
        { min: 0, grade: "A" },
        { min: 0, grade: "B" },
      ]),
    ).toBe("Two grades start at the same percentage.");
    const r = GradingScaleBody.safeParse({
      name: "Ours",
      bands: [
        { min: 0, grade: "C" },
        { min: 80, grade: "A" },
        { min: 50, grade: "B" },
      ],
    });
    expect(r.success && r.data.bands.map((b) => b.grade)).toEqual(["A", "B", "C"]);
    expect(GradingScaleBody.safeParse({ name: "Ours", bands: [{ min: 40, grade: "A" }] }).error?.issues[0]?.path).toEqual(["bands"]);
  });
});

describe("scores", () => {
  it("counts absent as 0 and leaves exempt and blanks out", () => {
    expect(scorePercent(s(60))).toBe(75);
    expect(scorePercent(s(null, "absent"))).toBe(0);
    expect(scorePercent(s(null, "exempt"))).toBeNull();
    expect(scorePercent(s(null))).toBeNull();
    expect(passedPaper(s(26))).toBe(true);
    expect(passedPaper(s(25.5))).toBe(false);
    expect(passedPaper(s(null, "absent"))).toBe(false);
    expect(passedPaper(s(null, "exempt"))).toBe(true);
    expect(passedPaper(s(3, null, 80, null))).toBe(true);
  });

  it("totals an exam over the papers that count", () => {
    expect(examTotal([s(60), s(70), s(null, "exempt"), s(null, "absent")])).toEqual({ total: 130, max: 240, percent: 54.2, passed: false });
    expect(examTotal([s(60), s(72.5)])).toEqual({ total: 132.5, max: 160, percent: 82.8, passed: true });
    expect(examTotal([s(null, "exempt")])).toEqual({ total: 0, max: 0, percent: null, passed: true });
  });

  it("weighs the year's exams", () => {
    expect(
      weightedPercent([
        { weight: 10, percent: 80 },
        { weight: 30, percent: 60 },
        { weight: 0, percent: 10 },
      ]),
    ).toBe(65);
    expect(weightedPercent([{ weight: 10, percent: null }])).toBeNull();
  });

  it("sums up a sheet", () => {
    expect(sheetStats([s(60), s(20), s(null, "absent"), s(null, "exempt"), s(null)])).toEqual({
      entered: 4,
      average: 26.7,
      highest: 60,
      passed: 1,
      counted: 3,
    });
    expect(fmtMarks(17.5)).toBe("17.5");
    expect(fmtMarks(12.255)).toBe("12.26");
    expect(fmtMarks(null)).toBe("–");
  });
});

describe("the date sheet", () => {
  const paper = { subjectId: "0190f0f0-0000-7000-8000-000000000001", date: "2027-02-10", maxMarks: 80 };
  it("checks pass marks, times and repeated subjects", () => {
    expect(PaperRow.safeParse({ ...paper, passMarks: 81 }).error?.issues[0]?.message).toBe("The pass mark can't be more than the paper's marks.");
    expect(PaperRow.safeParse({ ...paper, startsAt: "10:00", endsAt: "09:00" }).error?.issues[0]?.path).toEqual(["endsAt"]);
    expect(PaperRow.safeParse({ ...paper, startsAt: "9:00" }).error?.issues[0]?.message).toBe("Use the 24-hour clock, like 09:30.");
    expect(DateSheetBody.safeParse({ papers: [paper, paper] }).error?.issues[0]?.path).toEqual(["papers", 1, "subjectId"]);
    expect(DateSheetBody.parse({ papers: [paper] }).papers[0]).toMatchObject({ startsAt: null, passMarks: null, syllabus: null });
  });
});
