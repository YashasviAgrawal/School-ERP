/** India has one time zone and no daylight saving: UTC+5:30. */
const IST_OFFSET_MIN = 330;

/** The hour (0-23) on a clock in India. Works without Intl time zone data, which some phones lack. */
export function indiaHour(now = new Date()) {
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
  return Math.floor(minutes / 60);
}

/** Good morning / afternoon / evening, by the clock in India. */
export function greeting(now = new Date()) {
  const h = indiaHour(now);
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The same greeting as a key for t(). */
export function greetingKey(now = new Date()) {
  const h = indiaHour(now);
  return h < 12 ? ("greeting.morning" as const) : h < 17 ? ("greeting.afternoon" as const) : ("greeting.evening" as const);
}

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hi: ["जन॰", "फ़र॰", "मार्च", "अप्रैल", "मई", "जून", "जुल॰", "अग॰", "सित॰", "अक्तू॰", "नव॰", "दिस॰"],
};

/** The wall clock in India for an instant, without Intl time zone data. */
function inIndia(iso: string) {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MIN * 60_000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}

/** "15 Dec, 7:53 pm" (and the year when it isn't this one), in India time. */
export function formatWhen(iso: string, locale: "en" | "hi" = "en", now = new Date()) {
  const t = inIndia(iso);
  const thisYear = inIndia(now.toISOString()).y === t.y;
  const h12 = t.h % 12 || 12;
  const ampm = locale === "hi" ? (t.h < 12 ? "सुबह" : t.h < 17 ? "दोपहर" : "शाम") : t.h < 12 ? "am" : "pm";
  const time = locale === "hi" ? `${ampm} ${h12}:${String(t.min).padStart(2, "0")}` : `${h12}:${String(t.min).padStart(2, "0")} ${ampm}`;
  return `${t.day} ${MONTHS[locale][t.m]}${thisYear ? "" : ` ${t.y}`}, ${time}`;
}

/** The day number of an instant on a calendar in India, to count days between two instants. */
const indiaDay = (ms: number) => Math.floor((ms + IST_OFFSET_MIN * 60_000) / 86_400_000);

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "3 days ago", then the date: as keys and numbers for t(). */
export function ago(
  iso: string,
  now = new Date(),
): { key: "time.justNow" | "time.minAgo" | "time.hAgo" | "time.yesterday" | "time.daysAgo"; n?: number } | null {
  const then = new Date(iso).getTime();
  const secs = Math.round((now.getTime() - then) / 1000);
  // a phone clock a little behind the server's still reads "just now"
  if (secs < 60) return { key: "time.justNow" };
  if (secs < 3600) return { key: "time.minAgo", n: Math.floor(secs / 60) };
  const days = indiaDay(now.getTime()) - indiaDay(then);
  if (days <= 0) return { key: "time.hAgo", n: Math.floor(secs / 3600) };
  if (days === 1) return { key: "time.yesterday" };
  if (days < 7) return { key: "time.daysAgo", n: days };
  return null;
}

/** "Sunita Verma" → "Sunita" */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** Today's date in India as YYYY-MM-DD: the day a register belongs to. */
export function indiaDate(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** Minutes after midnight on a clock in India, to find the period on now. */
export function indiaMinutes(now = new Date()) {
  return (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
}

const WEEKDAYS = {
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  hi: ["सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"],
};
const WEEKDAYS_SHORT = {
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  hi: ["सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि", "रवि"],
};
const MONTHS_LONG = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्तूबर", "नवंबर", "दिसंबर"],
};

/** A day's name from its number (1 = Monday … 7 = Sunday), whole or short. */
export const weekday = (day: number, locale: "en" | "hi" = "en", short = false) => (short ? WEEKDAYS_SHORT : WEEKDAYS)[locale][day - 1] ?? "";

/** "Wednesday, 16 Dec" for a YYYY-MM-DD date. */
export function dayTitle(date: string, locale: "en" | "hi" = "en") {
  const d = new Date(`${date}T00:00:00Z`);
  return `${weekday(((d.getUTCDay() + 6) % 7) + 1, locale)}, ${d.getUTCDate()} ${MONTHS[locale][d.getUTCMonth()]}`;
}

/** "December 2026" for a YYYY-MM month. */
export function monthTitle(month: string, locale: "en" | "hi" = "en") {
  return `${MONTHS_LONG[locale][Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** The month before or after a YYYY-MM month. */
export function shiftMonth(month: string, by: number) {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** "08:30" → "8:30 am" (or "सुबह 8:30"). */
export function clockLabel(hhmm: string, locale: "en" | "hi" = "en") {
  const h = Number(hhmm.slice(0, 2));
  const m = hhmm.slice(3, 5);
  const h12 = h % 12 || 12;
  if (locale === "hi") return `${h < 12 ? "सुबह" : h < 17 ? "दोपहर" : "शाम"} ${h12}:${m}`;
  return `${h12}:${m} ${h < 12 ? "am" : "pm"}`;
}

/** "9:05 am" for an instant, on a clock in India. */
export function timeLabel(iso: string, locale: "en" | "hi" = "en") {
  const t = inIndia(iso);
  return clockLabel(`${String(t.h).padStart(2, "0")}:${String(t.min).padStart(2, "0")}`, locale);
}

/** "Thu, 17 Dec" for a YYYY-MM-DD date. */
export function shortDay(date: string, locale: "en" | "hi" = "en") {
  const d = new Date(`${date}T00:00:00Z`);
  return `${weekday(((d.getUTCDay() + 6) % 7) + 1, locale, true)}, ${d.getUTCDate()} ${MONTHS[locale][d.getUTCMonth()]}`;
}

/** "10 Dec 2026" for a YYYY-MM-DD date. */
export function fullDate(date: string, locale: "en" | "hi" = "en") {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[locale][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A date's parts for a calendar tile: { day: "21", month: "Jan", weekday: "Thu" }. */
export function dayParts(date: string, locale: "en" | "hi" = "en") {
  const d = new Date(`${date}T00:00:00Z`);
  return { day: String(d.getUTCDate()), month: MONTHS[locale][d.getUTCMonth()] ?? "", weekday: weekday(((d.getUTCDay() + 6) % 7) + 1, locale, true) };
}

/** A YYYY-MM-DD date some days before or after another. */
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
