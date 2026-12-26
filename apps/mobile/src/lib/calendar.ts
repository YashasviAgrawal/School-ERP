import { type CalendarItem, type CalendarKind, itemDays } from "@erp/contracts";
import type { Key, T } from "../i18n";
import type { useTheme } from "../theme";
import { addDays, clockLabel, indiaDate } from "./format";

/** What each kind of day is called, and its icon. */
export const KIND_KEY: Record<CalendarKind, Key> = {
  holiday: "calendar.kind.holiday",
  ptm: "calendar.kind.ptm",
  event: "calendar.kind.event",
  exam: "calendar.kind.exam",
  test: "calendar.kind.test",
};
export const KIND_ICON = {
  holiday: "sunny",
  ptm: "people",
  event: "sparkles",
  exam: "document-text",
  test: "create",
} as const satisfies Record<CalendarKind, string>;
export const KINDS: CalendarKind[] = ["holiday", "ptm", "event", "exam", "test"];

/** The first and last day of a YYYY-MM month. */
export function monthBounds(month: string) {
  const from = `${month}-01`;
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  return { from, to: addDays(next, -1) };
}

/** The month as weeks from Monday: each cell a day of it, or null before the 1st and after the last. */
export function monthWeeks(month: string) {
  const { from, to } = monthBounds(month);
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array<null>(lead).fill(null);
  for (let d = from; d <= to; d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** Each day's entries within a range; an entry of several days is on each of them. */
export function byDay(items: CalendarItem[], from: string, to: string) {
  const m = new Map<string, CalendarItem[]>();
  for (const i of items) for (const d of itemDays(i, from, to)) m.set(d, [...(m.get(d) ?? []), i]);
  return m;
}

/** The month's entries, each once under the first of its days in the month, by day. */
export function listOf(items: CalendarItem[], from: string, to: string) {
  const groups = new Map<string, CalendarItem[]>();
  for (const i of items) {
    if (i.endsOn < from || i.startsOn > to) continue;
    const d = i.startsOn < from ? from : i.startsOn;
    groups.set(d, [...(groups.get(d) ?? []), i]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, items: list }));
}

/** The day to show under the grid when a month opens: today in this month, else its first day with something on, else the 1st. */
export function firstDay(month: string, today: string, days: Map<string, CalendarItem[]>) {
  if (today.slice(0, 7) === month) return today;
  const withItems = [...days.keys()].filter((d) => d.slice(0, 7) === month).sort();
  return withItems[0] ?? `${month}-01`;
}

/** What is still to come (or on now), soonest first. */
export function comingUp(items: CalendarItem[], today: string, n = 3) {
  return items.filter((i) => i.endsOn >= today).slice(0, n);
}

/** Whether a day is a holiday for these entries (a holiday for some classes counts only if it is among them, which the API has already decided). */
export const holidayOn = (items: CalendarItem[] | undefined) => items?.find((i) => i.kind === "holiday");

type Target =
  | { pathname: "/notice/[id]" | "/marks/[id]" | "/request/[id]"; params: { id: string } }
  | { pathname: "/exams" | "/fees" | "/tests" | "/homework"; params: { studentId?: string } }
  | { pathname: "/attendance"; params: { studentId?: string; month?: string } }
  | { pathname: "/privacy"; params: Record<string, never> }
  | { pathname: "/calendar"; params: { studentId?: string; day?: string } }
  | { pathname: "/home"; params: Record<string, never> };

/**
 * Where a tapped message (in the inbox, or a push) opens: the design's "every
 * notification opens the exact item it is about, on the right child".
 * Families' messages carry the child they are about; a class test opens Exams
 * for a family and Class tests for a teacher.
 */
export function linkFor(data: Record<string, unknown> | undefined, today = indiaDate()): Target | null {
  if (!data) return null;
  const str = (k: string) => (typeof data[k] === "string" && data[k] ? (data[k] as string) : undefined);
  const studentId = str("studentId");
  const child = studentId ? { studentId } : {};
  const kind = str("kind");
  // a request about the family's own data, on the Privacy screen (its id is not a parent request's)
  if (kind === "data_request") return { pathname: "/privacy", params: {} };
  if (str("noticeId")) return { pathname: "/notice/[id]", params: { id: str("noticeId")! } };
  if (str("sheetId")) return { pathname: "/marks/[id]", params: { id: str("sheetId")! } };
  if (str("requestId")) return { pathname: "/request/[id]", params: { id: str("requestId")! } };
  // an event opens the calendar on its day
  const on = str("on");
  if (str("eventId")) return { pathname: "/calendar", params: { ...child, ...(on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? { day: on } : {}) } };
  if (str("testId")) return studentId ? { pathname: "/exams", params: child } : { pathname: "/tests", params: {} };
  if (str("examId")) return { pathname: "/exams", params: child };
  if (kind === "fee_receipt" || kind === "fee_reminder" || kind === "fee_credit") return { pathname: "/fees", params: child };
  // absent today, missed a period, or the school taking either back: the child's attendance, on that month
  if (kind === "absence" || kind === "absence_withdrawn" || kind === "period" || kind === "period_withdrawn") {
    const date = str("date");
    return { pathname: "/attendance", params: { ...child, ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { month: date.slice(0, 7) } : {}) } };
  }
  if (kind === "diary") return { pathname: "/homework", params: child };
  // cover for a colleague: Today lists it on the day; a later day's alert already gives the periods and times
  const coverDate = str("coverDate");
  if (coverDate) return coverDate === today ? { pathname: "/home", params: {} } : null;
  return null;
}

type Colors = ReturnType<typeof useTheme>["c"];
/** The colour of each kind of day, the same on the grid, the list, Home and the admin panel's calendar. */
export function kindTint(c: Colors, k: CalendarKind) {
  return { holiday: c.mutedForeground, ptm: c.warning, event: c.lime, exam: c.brand, test: c.mutedForeground }[k];
}
export function kindSoft(c: Colors, k: CalendarKind) {
  return { holiday: c.muted, ptm: c.warningSoft, event: c.limeSoft, exam: c.accent, test: c.muted }[k];
}

/** "9:00 am to 1:00 pm", "From 10:00 am" or "All day". */
export function timeWords(i: Pick<CalendarItem, "startsAt" | "endsAt">, t: T, locale: "en" | "hi") {
  if (!i.startsAt) return t("calendar.allDay");
  return i.endsAt
    ? t("calendar.range", { from: clockLabel(i.startsAt, locale), to: clockLabel(i.endsAt, locale) })
    : t("calendar.fromTime", { time: clockLabel(i.startsAt, locale) });
}

/** Who an entry is for, in the reader's language where it is not a list of classes. */
export function forWords(i: CalendarItem, t: T) {
  if (i.audience === "staff") return t("calendar.staffOnly");
  if (i.appliesTo === "Whole school") return t("calendar.wholeSchool");
  return i.appliesTo;
}
