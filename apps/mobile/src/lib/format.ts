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
