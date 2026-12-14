/** Client-safe timetable helpers (days, times) shared by server and screens. */

export const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** ISO weekday (1 = Monday … 7 = Sunday) of a YYYY-MM-DD date. */
export function isoDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function toMinutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(n: number) {
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}

/** "13:05" → "1:05" (school timetables don't need AM/PM; the day is obvious). */
export function clock(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`;
}

export function clock12(t: string) {
  const [h] = t.split(":").map(Number);
  return `${clock(t)} ${h < 12 ? "AM" : "PM"}`;
}

export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start < b.end && b.start < a.end;

/** Minutes since midnight in the school's time zone, now. */
export function nowMinutes(tz: string, d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export type BellRow = { kind: "period" | "break"; periodNo: number | null; label: string | null; start: string; end: string };

export type Period = {
  periodNo: number;
  start: string;
  end: string;
  subject: { id: string; name: string; color: string } | null;
  teacher: { id: string; name: string } | null;
  label: string | null;
  section?: { id: string; label: string };
};

/** "now" | "next" | "done" | "later" for a period today, given the time in minutes. */
export function periodState(p: { start: string; end: string }, now: number, nextStart: string | null) {
  const s = toMinutes(p.start);
  const e = toMinutes(p.end);
  if (now >= s && now < e) return "now" as const;
  if (now >= e) return "done" as const;
  if (nextStart === p.start) return "next" as const;
  return "later" as const;
}

export type TimelineItem =
  | { kind: "lesson"; start: string; end: string; period: Period }
  | { kind: "free"; start: string; end: string; periodNo: number }
  | { kind: "break"; start: string; end: string; label: string };

/**
 * A teacher's day as a timeline: their lessons, the free periods between them (from
 * the bell schedule they mostly follow), and the breaks — sorted by time.
 */
export function teacherTimeline(lessons: Period[], rows: BellRow[]): TimelineItem[] {
  const items: TimelineItem[] = lessons.map((p) => ({ kind: "lesson", start: p.start, end: p.end, period: p }));
  for (const r of rows) {
    if (lessons.some((l) => overlaps(l, r))) continue;
    if (r.kind === "break") items.push({ kind: "break", start: r.start, end: r.end, label: r.label || "Break" });
    else items.push({ kind: "free", start: r.start, end: r.end, periodNo: r.periodNo! });
  }
  return items.sort((a, b) => a.start.localeCompare(b.start));
}
