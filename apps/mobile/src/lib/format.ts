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

/** "Sunita Verma" → "Sunita" */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
