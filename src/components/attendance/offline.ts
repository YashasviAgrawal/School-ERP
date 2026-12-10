/**
 * Attendance taken on a phone with no network is kept on the phone and sent later.
 *
 * - A *draft* is the register being marked (survives a reload or an accidental back).
 * - The *outbox* holds submitted registers that couldn't reach the server. Each carries
 *   the idempotency key made when the teacher pressed Submit, so a retry that races a
 *   slow first attempt is answered from the server's record instead of saved twice.
 */
import type { SaveInput } from "@/server/modules/attendance/service";

export type Status = "present" | "absent" | "late" | "leave";

export type QueuedRegister = {
  key: string;
  input: SaveInput;
  /** "7-B · 8 Dec", for toasts */
  label: string;
  queuedAt: number;
};

const OUTBOX = "att:outbox";
export const OUTBOX_EVENT = "att:outbox-changed";

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function readOutbox(): QueuedRegister[] {
  if (typeof window === "undefined") return [];
  return safeParse<QueuedRegister[]>(localStorage.getItem(OUTBOX), []);
}

function writeOutbox(items: QueuedRegister[]) {
  localStorage.setItem(OUTBOX, JSON.stringify(items));
  window.dispatchEvent(new Event(OUTBOX_EVENT));
}

/** A newer submission for the same class and day replaces the older one. */
export function enqueue(item: QueuedRegister) {
  const rest = readOutbox().filter((q) => !(q.input.sectionId === item.input.sectionId && q.input.date === item.input.date));
  writeOutbox([...rest, item]);
}

export function dequeue(key: string) {
  writeOutbox(readOutbox().filter((q) => q.key !== key));
}

export function queuedFor(sectionId: string, date: string) {
  return readOutbox().find((q) => q.input.sectionId === sectionId && q.input.date === date) ?? null;
}

/** Unique per submission. `crypto.randomUUID` needs a secure context, so fall back on plain http. */
export function newKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/* ------------------------------------------------------------------ drafts */

export type Draft = { statuses: Record<string, Status>; base: string | null; at: number };

const draftKey = (sectionId: string, date: string) => `att:draft:${sectionId}:${date}`;

/** `base` is when the register was last saved; a draft made before someone else saved is dropped. */
export function readDraft(sectionId: string, date: string, base: string | null): Draft | null {
  if (typeof window === "undefined") return null;
  const d = safeParse<Draft | null>(localStorage.getItem(draftKey(sectionId, date)), null);
  if (!d || d.base !== base || Date.now() - d.at > 2 * 86_400_000) return null;
  return d;
}

export function writeDraft(sectionId: string, date: string, draft: Draft) {
  try {
    localStorage.setItem(draftKey(sectionId, date), JSON.stringify(draft));
  } catch {
    // storage full or disabled: marking still works, it just isn't kept
  }
}

export function clearDraft(sectionId: string, date: string) {
  localStorage.removeItem(draftKey(sectionId, date));
}

/** A server action that never reached the server (offline, DNS, dropped connection) throws. */
export function isNetworkError(e: unknown) {
  return e instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);
}
