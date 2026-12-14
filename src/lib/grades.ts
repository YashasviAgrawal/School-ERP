/** Grades and marks formatting shared by screens, PDFs and the server (client-safe). */

export type GradeBand = { min: number; grade: string; remark?: string | null };
export type Template = "cbse" | "icse" | "state" | "simple";

/** Starting scales per board format; a school edits its own copy. */
export const DEFAULT_SCALES: Record<Template, { name: string; bands: GradeBand[] }> = {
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
    name: "State board scale",
    bands: [
      { min: 75, grade: "Distinction", remark: "Distinction" },
      { min: 60, grade: "First", remark: "First division" },
      { min: 45, grade: "Second", remark: "Second division" },
      { min: 33, grade: "Third", remark: "Pass" },
      { min: 0, grade: "Fail", remark: "Needs improvement" },
    ],
  },
  simple: {
    name: "Simple scale",
    bands: [
      { min: 90, grade: "A+", remark: "Excellent" },
      { min: 80, grade: "A", remark: "Very good" },
      { min: 70, grade: "B+", remark: "Good" },
      { min: 60, grade: "B", remark: "Fair" },
      { min: 50, grade: "C", remark: "Satisfactory" },
      { min: 40, grade: "D", remark: "Pass" },
      { min: 0, grade: "E", remark: "Needs improvement" },
    ],
  },
};

export const TEMPLATE_LABEL: Record<Template, string> = {
  cbse: "CBSE (marks and grades)",
  icse: "ICSE (marks and percentage)",
  state: "State board (marks and division)",
  simple: "Simple (percentage and grade)",
};

/** Highest band first; the first one the score reaches. */
export function sortBands(bands: GradeBand[]) {
  return [...bands].sort((a, b) => b.min - a.min);
}

export function gradeFor(bands: GradeBand[], percent: number | null | undefined): GradeBand | null {
  if (percent == null || Number.isNaN(percent)) return null;
  return sortBands(bands).find((b) => percent >= b.min) ?? null;
}

/** 18 → "18", 17.5 → "17.5", 12.25 → "12.25" */
export function fmtMarks(n: number | null | undefined) {
  if (n == null) return "–";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function percent(value: number, max: number) {
  return max > 0 ? Math.round((value / max) * 1000) / 10 : 0;
}

/** Check a scale the office typed: grades unique, a band starting at 0, mins 0–100. */
export function scaleProblems(bands: GradeBand[]): string | null {
  if (!bands.length) return "Add at least one grade.";
  const names = new Set<string>();
  for (const b of bands) {
    if (!b.grade.trim()) return "Every row needs a grade name.";
    if (!(b.min >= 0 && b.min <= 100)) return `“${b.grade}” must start between 0 and 100%.`;
    const k = b.grade.trim().toLowerCase();
    if (names.has(k)) return `“${b.grade}” is listed twice.`;
    names.add(k);
  }
  const mins = bands.map((b) => b.min);
  if (new Set(mins).size !== mins.length) return "Two grades start at the same percentage.";
  if (!mins.includes(0)) return "The lowest grade must start at 0% so every score gets a grade.";
  return null;
}

/** How an exam's state reads to the office. */
export const EXAM_BADGE = {
  draft: { tone: "warning", label: "Draft" },
  scheduled: { tone: "info", label: "Date sheet out" },
  results_out: { tone: "success", label: "Results out" },
} as const;

/** How a marks sheet's state reads, per screen. */
export const SHEET_BADGE = {
  open: { tone: "neutral", label: "Not submitted" },
  submitted: { tone: "warning", label: "Submitted" },
  verified: { tone: "info", label: "Checked" },
  published: { tone: "success", label: "Published" },
} as const;
