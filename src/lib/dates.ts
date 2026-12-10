/** Dates are ISO 8601 (YYYY-MM-DD); times are shown in the school's time zone. */
export const DEFAULT_TZ = "Asia/Kolkata";

export function todayISO(tz = DEFAULT_TZ, d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function hourIn(tz = DEFAULT_TZ, d = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(d));
}

export function greeting(tz = DEFAULT_TZ, lang: "en" | "hi" = "en") {
  const h = hourIn(tz);
  if (lang === "hi") return h < 12 ? "सुप्रभात" : h < 17 ? "नमस्ते" : "शुभ संध्या";
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The app's two languages map to Indian locales: dates read "9 Dec" or "9 दिस॰" with Latin digits either way. */
const locale = (lang?: "en" | "hi") => (lang === "hi" ? "hi-IN" : "en-IN");

function parse(iso: string | Date) {
  return typeof iso === "string" ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso) : iso;
}

export function fmtDate(iso: string | Date, style: "short" | "medium" | "long" | "weekday" | "dayMonth" = "medium", lang?: "en" | "hi") {
  const d = parse(iso);
  const opts: Intl.DateTimeFormatOptions =
    style === "short"
      ? { day: "numeric", month: "short" }
      : style === "long"
        ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
        : style === "weekday"
          ? { weekday: "long", day: "numeric", month: "long" }
          : style === "dayMonth"
            ? { day: "numeric", month: "long" }
            : { day: "numeric", month: "short", year: "numeric" };
  // A plain calendar date stays as written; a timestamp is shown in school time.
  const calendarDate = typeof iso === "string" && iso.length === 10;
  return new Intl.DateTimeFormat(locale(lang), calendarDate ? opts : { ...opts, timeZone: DEFAULT_TZ }).format(d);
}

export function fmtTime(iso: string | Date, tz = DEFAULT_TZ, lang?: "en" | "hi") {
  return new Intl.DateTimeFormat(locale(lang), { hour: "numeric", minute: "2-digit", timeZone: tz }).format(parse(iso));
}

/** A moment in time (audit rows, notifications) shown in the school's time zone, wherever the server or browser runs. */
export function fmtDateTime(iso: string | Date, tz = DEFAULT_TZ, lang?: "en" | "hi") {
  return new Intl.DateTimeFormat(locale(lang), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz }).format(parse(iso));
}

export function fmtRelative(iso: string | Date, lang?: "en" | "hi") {
  const d = parse(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (lang === "hi") {
    if (diff < 60) return "अभी";
    if (diff < 3600) return `${Math.floor(diff / 60)} मिनट पहले`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} घंटे पहले`;
    if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} दिन पहले`;
    return fmtDate(d, "short", lang);
  }
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return fmtDate(d, "short");
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for an ISO date. */
export function weekday(iso: string) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

export function eachDay(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthBounds(month: string) {
  // month = YYYY-MM
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { start, end };
}

/** "2026-12" → "December 2026" */
export function fmtMonth(month: string, lang?: "en" | "hi") {
  return new Intl.DateTimeFormat(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "2026-12" + 1 → "2027-01" */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function isMonth(v: string | undefined | null): v is string {
  return !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function isISODate(v: string | undefined | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

/** Weeks (Monday first) covering the month; days outside it are null. */
export function monthMatrix(month: string): (string | null)[][] {
  const { start, end } = monthBounds(month);
  const lead = (weekday(start) + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...eachDay(start, end)];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** A wall-clock date and time in the school's time zone ("2026-12-10", "07:30") → the moment it names. */
export function zonedMoment(date: string, time: string, tz = DEFAULT_TZ) {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (shown - guess.getTime()));
}

/** "HH:MM" on the school's clock. */
export function clockIn(tz = DEFAULT_TZ, d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}
