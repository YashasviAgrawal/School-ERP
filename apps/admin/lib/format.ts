/** Dates and times the way the school reads them: India time, day before month. */
const TZ = "Asia/Kolkata";

const dateTime = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const dateOnly = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const timeOnly = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => dateOnly.format(new Date(iso));
export const formatTime = (iso: string) => timeOnly.format(new Date(iso));
/** YYYY-MM-DD in India time, for grouping by day */
export const indiaDay = (d: Date | string) => dayKey.format(typeof d === "string" ? new Date(d) : d);

/** "just now", "5 min ago", "3 h ago", "yesterday", then the date. */
export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "Never";
  const secs = Math.round((now - new Date(iso).getTime()) / 1000);
  if (secs < 60) return "Just now";
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)} h ago`;
  if (indiaDay(new Date(now - 86_400_000)) === indiaDay(iso)) return "Yesterday";
  // counted in calendar days, so two days back never reads "1 days ago"
  if (secs < 7 * 86_400) return `${Math.round((Date.parse(indiaDay(new Date(now))) - Date.parse(indiaDay(iso))) / 86_400_000)} days ago`;
  return formatDate(iso);
}

/** "Today", "Yesterday" or the date, for headings in a timeline. */
export function dayLabel(day: string, now = new Date()) {
  if (day === indiaDay(now)) return "Today";
  if (day === indiaDay(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T12:00:00+05:30`));
}

/** Good morning / afternoon / evening, by the clock in India. */
export function greeting(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hour12: false }).format(now));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
