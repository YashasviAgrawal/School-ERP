/**
 * The app PIN's rules, shared by the PIN pad (to say so before sending) and
 * the server (which decides). 4 digits, and not one anyone would try first.
 */
export type PinProblem = "PIN_FORMAT" | "PIN_SAME_DIGITS" | "PIN_RUN";
export const PIN_LENGTH = 4;

export function pinProblem(pin: string): PinProblem | null {
  if (!/^\d{4}$/.test(pin)) return "PIN_FORMAT";
  if (/^(\d)\1{3}$/.test(pin)) return "PIN_SAME_DIGITS";
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  if (Math.abs(step) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === step)) return "PIN_RUN";
  return null;
}
