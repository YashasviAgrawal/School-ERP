import { AUDIT_ACTIONS, AUDIT_EXPORT_LIMIT, AUDIT_KINDS, type AuditEntryView, auditChangeText } from "@erp/contracts";
import type { Cell, Column } from "../people/excel";

/*
 * The audit log as a spreadsheet: one row per entry, newest first, with the
 * change spelt out field by field. The admin panel's longer sentences are
 * written on screen; the sheet keeps to what the entry itself says.
 */

export const AUDIT_COLUMNS: Column[] = [
  { header: "When", width: 18, type: "datetime" },
  { header: "Who", width: 26 },
  { header: "What", width: 40 },
  { header: "About", width: 30 },
  { header: "Changes", width: 60 },
  { header: "From (IP address)", width: 18 },
];

export function auditRow(it: AuditEntryView): Cell[] {
  return [it.at, it.actor.name, AUDIT_ACTIONS[it.action] ?? it.action, it.subject, auditChangeText(it.action, it.before, it.after) || null, it.ip];
}

type Filters = { q?: string; entity?: string; action?: string; actorId?: string; from?: string; to?: string };

/** The line under the sheet: how many entries, which filters, and whether older ones were left out. */
export function auditNote(count: number, more: boolean, f: Filters, person: string | null): string {
  const filters = [
    f.from || f.to ? `${f.from ? `from ${f.from}` : ""}${f.from && f.to ? " " : ""}${f.to ? `to ${f.to}` : ""}` : null,
    f.action ? (AUDIT_KINDS.find((k) => k.v === f.action)?.label ?? f.action) : null,
    f.entity ? `about ${f.entity}` : null,
    person ? `by ${person}` : null,
    f.q ? `matching "${f.q}"` : null,
  ].filter(Boolean);
  return [
    `${count} ${count === 1 ? "entry" : "entries"}, newest first, times in the school's time zone.`,
    filters.length ? `Filters: ${filters.join(", ")}.` : "",
    more ? `Only the newest ${AUDIT_EXPORT_LIMIT.toLocaleString("en-IN")} are included: choose dates to download older entries.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function auditFileName(f: Filters, today: string) {
  if (f.from && f.to) return f.from === f.to ? `Audit log ${f.from}.xlsx` : `Audit log ${f.from} to ${f.to}.xlsx`;
  if (f.from) return `Audit log ${f.from} to ${today}.xlsx`;
  if (f.to) return `Audit log to ${f.to}.xlsx`;
  return `Audit log ${today}.xlsx`;
}
