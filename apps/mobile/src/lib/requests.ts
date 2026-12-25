import type Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { LEAVE_BACK_DAYS, MAX_LEAVE_DAYS, OPEN_REQUEST, type RequestKind, type RequestStatus, type RequestView } from "@erp/contracts";
import type { Key } from "../i18n";
import { addDays } from "./format";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** The icon, and the words, for each kind of request. */
export const KIND_ICON: Record<RequestKind, IconName> = {
  leave: "airplane-outline",
  meeting: "people-outline",
  query: "help-circle-outline",
  certificate: "ribbon-outline",
  profile: "create-outline",
};
export const KIND_KEY: Record<RequestKind, Key> = {
  leave: "req.kind.leave",
  meeting: "req.kind.meeting",
  query: "req.kind.query",
  certificate: "req.kind.certificate",
  profile: "req.kind.profile",
};
export const KIND_HINT: Record<RequestKind, Key> = {
  leave: "req.hint.leave",
  meeting: "req.hint.meeting",
  query: "req.hint.query",
  certificate: "req.hint.certificate",
  profile: "req.hint.profile",
};
export const STATUS_KEY: Record<RequestStatus, Key> = {
  submitted: "req.status.submitted",
  in_review: "req.status.in_review",
  approved: "req.status.approved",
  rejected: "req.status.rejected",
  resolved: "req.status.resolved",
  withdrawn: "req.status.withdrawn",
};

/** Which colour a status wears: waiting is amber, being looked at blue, settled green, turned down red. */
export function statusTone(status: RequestStatus): "warning" | "info" | "success" | "danger" | "muted" {
  if (status === "submitted") return "warning";
  if (status === "in_review") return "info";
  if (status === "approved" || status === "resolved") return "success";
  if (status === "rejected") return "danger";
  return "muted";
}

export const isOpen = (r: Pick<RequestView, "status">) => (OPEN_REQUEST as readonly string[]).includes(r.status);

/** A family's list: what is still open first (newest first), then the rest. */
export function splitRequests<T extends Pick<RequestView, "status" | "updatedAt">>(items: T[]) {
  const by = (a: T, b: T) => b.updatedAt.localeCompare(a.updatedAt);
  return { open: items.filter(isOpen).sort(by), closed: items.filter((r) => !isOpen(r)).sort(by) };
}

/** The last day of a leave that starts on `from` and lasts `days` calendar days. */
export const leaveTo = (from: string, days: number) => addDays(from, Math.max(1, days) - 1);

/** The days a leave can start on: a week back (a child who was ill) to a month ahead. */
export function leaveStarts(today: string) {
  const back = Math.min(7, LEAVE_BACK_DAYS);
  return Array.from({ length: back + 31 }, (_, i) => addDays(today, i - back));
}

export const clampDays = (n: number) => Math.min(MAX_LEAVE_DAYS, Math.max(1, Math.round(n)));

/**
 * A date of birth as parents type it, "21-08-2014", "21/8/2014" or
 * "2014-08-21", as the date the school keeps; null when it isn't a real day.
 */
export function parseDob(input: string): string | null {
  const s = input.trim();
  let d: number, m: number, y: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(s);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 1990 || date.getTime() > Date.now()) return null;
  return date.toISOString().slice(0, 10);
}

/** "2014-08-21" as "21-08-2014", the way it is typed. */
export const dobLabel = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("-") : iso);

/** A random id for one submission, so sending it twice on a weak signal makes one request. */
export function newClientKey() {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Meeting times a teacher can offer: every half hour of the school day. */
export const MEETING_TIMES = Array.from({ length: 17 }, (_, i) => {
  const mins = 8 * 60 + i * 30;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
});
