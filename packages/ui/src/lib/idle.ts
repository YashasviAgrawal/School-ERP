/**
 * Signing staff out of a web panel after a stretch without use. The last time
 * the person did anything is kept in localStorage, so every tab of the panel
 * shares it: working in one tab keeps the others signed in too, and a panel
 * opened again after a long break signs out straight away.
 */

/** How long before the sign-out the "Still there?" question shows. */
export const IDLE_WARN_MS = 60_000;
/** Activity is written down at most this often (moving the mouse fires many events). */
export const IDLE_WRITE_MS = 5_000;

export type IdleApp = "admin" | "console";

export type IdleState = { phase: "active" } | { phase: "warning"; secondsLeft: number } | { phase: "expired" };

export function idleKey(app: IdleApp) {
  return `erp.${app}.lastActive`;
}

/**
 * What to show, given when the person was last active. The warning is a
 * minute long, or half the time allowed when that is shorter.
 */
export function idleState(lastActive: number, now: number, idleMs: number, warnMs = IDLE_WARN_MS): IdleState {
  const left = lastActive + idleMs - now;
  if (left <= 0) return { phase: "expired" };
  if (left <= Math.min(warnMs, idleMs / 2)) return { phase: "warning", secondsLeft: Math.ceil(left / 1000) };
  return { phase: "active" };
}

export function sameIdleState(a: IdleState, b: IdleState) {
  if (a.phase !== b.phase) return false;
  return a.phase !== "warning" || (b.phase === "warning" && a.secondsLeft === b.secondsLeft);
}

/**
 * Reads a stored time. Anything unreadable is ignored; a time ahead of the
 * clock (the computer's clock was put back) counts as now, so it can't keep
 * someone signed in for longer than allowed.
 */
export function parseLastActive(raw: string | null | undefined, now: number): number | null {
  if (!raw || !/^\d{10,16}$/.test(raw)) return null;
  const t = Number(raw);
  return t > now ? now : t;
}

/** "0:42", "1:00" */
export function countdown(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readLastActive(app: IdleApp, now = Date.now()): number | null {
  try {
    return parseLastActive(storage()?.getItem(idleKey(app)), now);
  } catch {
    return null;
  }
}

/** Writes down that the person is here now (also called on every sign-in, so an old time can't sign them straight out). */
export function markActive(app: IdleApp, now = Date.now()) {
  try {
    storage()?.setItem(idleKey(app), String(now));
  } catch {
    /* private mode or storage full: each tab then keeps its own time */
  }
}
