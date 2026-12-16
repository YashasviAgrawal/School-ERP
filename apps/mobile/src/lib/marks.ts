import { type MarkFlag, type MyExam, type SheetStatus, fmtMarks } from "@erp/contracts";
import type { Key } from "../i18n";
import { indiaDate } from "./format";

/** A sheet's state in words. */
export const SHEET_STATUS: Record<SheetStatus, Key> = {
  open: "marks.status.open",
  submitted: "marks.status.submitted",
  checked: "marks.status.checked",
  published: "marks.status.published",
};

/** What a mark box holds: a mark, absent, exempt or nothing yet. */
export type Entry = { value: number | null; flag: MarkFlag | null };

/** The box's text for a saved mark: "18", "17.5", "AB", "EX" or "". */
export function shownMark(e: Entry) {
  if (e.flag === "absent") return "AB";
  if (e.flag === "exempt") return "EX";
  return e.value == null ? "" : fmtMarks(e.value);
}

/** Read a box: a number (a comma works as the decimal point), AB or A for absent, EX or E for exempt, empty for nothing. */
export function parseMark(text: string): Entry | "bad" {
  const t = text.trim().toUpperCase();
  if (!t) return { value: null, flag: null };
  if (t === "AB" || t === "A") return { value: null, flag: "absent" };
  if (t === "EX" || t === "E") return { value: null, flag: "exempt" };
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? { value: n, flag: null } : "bad";
}

export type BoxProblem = "bad" | "over" | "decimals" | null;

/** What is wrong with a box, if anything: not a mark, more than the paper is out of, or more than two decimal places. */
export function problemOf(text: string, max: number): BoxProblem {
  const p = parseMark(text);
  if (p === "bad") return "bad";
  if (p.value != null && p.value > max) return "over";
  if (p.value != null && Math.abs(Math.round(p.value * 100) - p.value * 100) > 1e-6) return "decimals";
  return null;
}

/**
 * The sheet's figures as typed: how many have a mark (or AB/EX), the class
 * average and highest (absent counts as 0, exempt is left out) and how many
 * reached the pass mark.
 */
export function sheetFigures(texts: string[], pass: number | null) {
  const parsed = texts.map(parseMark);
  const filled = parsed.filter((p) => p !== "bad" && (p.value != null || p.flag)).length;
  const counted = parsed.filter((p): p is Entry => p !== "bad" && p.flag !== "exempt" && (p.value != null || p.flag === "absent"));
  const values = counted.map((p) => p.value ?? 0);
  const average = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
  const highest = values.length ? Math.max(...values) : null;
  const passed = pass == null ? counted.length : counted.filter((p) => (p.value ?? -1) >= pass).length;
  return { filled, counted: counted.length, average, highest, passed };
}

/** The marks to send: every box, parsed; boxes that don't read as a mark are left out (they are flagged on screen first). */
export function entriesOf(rows: { student: { id: string } }[], texts: Record<string, string>) {
  return rows.flatMap((r) => {
    const p = parseMark(texts[r.student.id] ?? "");
    return p === "bad" ? [] : [{ studentId: r.student.id, value: p.value, flag: p.flag }];
  });
}

/* --------------------------------------------------------------- families */

export type Upcoming = {
  exam: string;
  subject: string;
  date: string;
  startsAt: string | null;
  endsAt: string | null;
  maxMarks: number;
  syllabus: string | null;
};

/**
 * A family's exams split for the screen: the papers still to come (today
 * on, soonest first), the exams with results out (latest first) and the
 * rest (date sheet sent, results not out yet).
 */
export function splitExams(exams: MyExam[], today: string) {
  const upcoming: Upcoming[] = exams
    .flatMap((e) => e.datesheet.filter((p) => p.date >= today).map((p) => ({ exam: e.name, ...p })))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const results = exams.filter((e) => e.result).sort((a, b) => b.result!.publishedAt.localeCompare(a.result!.publishedAt));
  const waiting = exams.filter((e) => !e.result && e.datesheet.length > 0 && e.datesheet.every((p) => p.date < today));
  return { upcoming, results, waiting };
}

/** Days from today to a paper: 0 is today, 1 tomorrow. */
export function daysUntil(date: string, today: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** The papers to come by exam, in the order the exams start, with the syllabus once when every paper of the exam shares it. */
export function byExam(upcoming: Upcoming[]) {
  const groups: { exam: string; syllabus: string | null; papers: Upcoming[] }[] = [];
  for (const p of upcoming) {
    let g = groups.find((x) => x.exam === p.exam);
    if (!g) groups.push((g = { exam: p.exam, syllabus: null, papers: [] }));
    g.papers.push(p);
  }
  for (const g of groups) {
    const first = g.papers[0]?.syllabus ?? null;
    g.syllabus = first && g.papers.every((p) => p.syllabus === first) ? first : null;
  }
  return groups;
}

/** "Today", "Tomorrow" or "In 5 days" for a paper, as a key and a number for t(). */
export function countdown(date: string, today: string) {
  const n = daysUntil(date, today);
  return n <= 0 ? { key: "exams.today" as const, n } : n === 1 ? { key: "exams.tomorrow" as const, n } : { key: "exams.inDays" as const, n };
}

/** Results that came out in the last two weeks. */
export function isFresh(publishedAt: string, today: string) {
  return daysUntil(indiaDate(new Date(publishedAt)), today) >= -14;
}

/** Fresh results go above the date sheet (a family coming from the "results are out" alert sees them first), unless a paper is less than a week away. */
export function resultsFirst(split: { upcoming: Upcoming[]; results: MyExam[] }, today: string) {
  const latest = split.results[0]?.result;
  const next = split.upcoming[0];
  return Boolean(latest && isFresh(latest.publishedAt, today) && !(next && daysUntil(next.date, today) < 7));
}
