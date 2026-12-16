"use client";
import * as React from "react";
import { SHEET_LABEL, type ExamSummary, type SheetCounts, type SheetStatus } from "@erp/contracts";
import { Tooltip, cn, pluralize } from "@erp/ui";
import { addDays, relativeDay, shortDay } from "../attendance/shared";

/**
 * The same colours for a mark sheet everywhere: grey not in yet, amber
 * waiting for a check, blue checked, green out to families.
 */
export const SHEET: Record<SheetStatus, { label: string; short: string; tone: "neutral" | "warning" | "info" | "success"; bar: string; chip: string }> = {
  open: { label: SHEET_LABEL.open, short: "Not in", tone: "neutral", bar: "bg-muted-foreground/30", chip: "border-border bg-card text-muted-foreground" },
  submitted: {
    label: SHEET_LABEL.submitted,
    short: "To check",
    tone: "warning",
    bar: "bg-warning",
    chip: "border-warning/40 bg-warning-soft text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning",
  },
  checked: { label: SHEET_LABEL.checked, short: "Checked", tone: "info", bar: "bg-info", chip: "border-info/30 bg-info-soft text-info" },
  published: { label: SHEET_LABEL.published, short: "Out", tone: "success", bar: "bg-success", chip: "border-success/30 bg-success-soft text-success" },
};
const ORDER: SheetStatus[] = ["published", "checked", "submitted", "open"];

/** One bar split into sheets out, checked, waiting for a check and not in. */
export function SheetBar({ counts, className }: { counts: SheetCounts; className?: string }) {
  if (!counts.total) return <div className={cn("h-2 rounded-full bg-muted", className)} />;
  return (
    <div className={cn("flex h-2 gap-px overflow-hidden rounded-full bg-muted", className)}>
      {ORDER.map((s) =>
        counts[s] ? (
          <Tooltip key={s} content={`${SHEET[s].label}: ${counts[s]}`}>
            <span className={cn("h-full", SHEET[s].bar)} style={{ width: `${(counts[s] / counts.total) * 100}%` }} />
          </Tooltip>
        ) : null,
      )}
    </div>
  );
}

/** "20 checked · 2 to check · 4 not in", leaving out the zeros. */
export function SheetLegend({ counts, className }: { counts: SheetCounts; className?: string }) {
  const parts = ORDER.filter((s) => counts[s] > 0);
  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      {parts.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", SHEET[s].bar)} />
          <span className="tabular-nums">{counts[s]}</span> {SHEET[s].short.toLowerCase()}
        </span>
      ))}
    </p>
  );
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...opts, timeZone: "UTC" });
const DAY_MONTH = fmt({ day: "numeric", month: "short" });
const DAY_MONTH_YEAR = fmt({ day: "numeric", month: "short", year: "numeric" });
const WEEKDAY = fmt({ weekday: "short" });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

/** "30 Nov – 7 Dec 2026", "18 Jan 2027" or null. */
export function examDates(from: string | null, to: string | null) {
  if (!from) return null;
  if (!to || to === from) return DAY_MONTH_YEAR.format(utc(from));
  return `${DAY_MONTH.format(utc(from))} – ${DAY_MONTH_YEAR.format(utc(to))}`;
}
export const weekday = (d: string) => WEEKDAY.format(utc(d));
export const dayMonth = (d: string) => DAY_MONTH.format(utc(d));
export { addDays, shortDay };
/** "Today", "Yesterday", "Tomorrow" or "Wed, 16 Dec". */
export const relativeDayOf = relativeDay;
/** For the middle of a sentence: "today", "yesterday", "tomorrow" or "on Wed, 16 Dec". */
export function onDay(date: string, today: string) {
  const r = relativeDay(date, today);
  return r === "Today" || r === "Yesterday" || r === "Tomorrow" ? r.toLowerCase() : `on ${r}`;
}

/** "09:00" → "9:00 am" */
export function clock(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** "3 h", "1 h 30 min", "45 min" between two clock times. */
export function lasts(from: string | null, to: string | null) {
  if (!from || !to) return null;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const d = mins(to) - mins(from);
  if (d <= 0) return null;
  const h = Math.floor(d / 60);
  const m = d % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

export function daysBetween(from: string, to: string) {
  return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
}

export type Stage = { label: string; tone: "neutral" | "primary" | "warning" | "info" | "success" };

/** Where an exam has got to, in words. */
export function stageOf(e: Pick<ExamSummary, "papers" | "from" | "to" | "released" | "classes">, today: string): Stage {
  if (!e.papers || !e.from || !e.to) return { label: "No date sheet yet", tone: "neutral" };
  if (e.classes > 0 && e.released >= e.classes) return { label: "Results out", tone: "success" };
  if (e.from > today) {
    const n = daysBetween(today, e.from);
    return { label: n === 1 ? "Starts tomorrow" : `Starts in ${pluralize(n, "day")}`, tone: "primary" };
  }
  if (e.to >= today) return { label: "On now", tone: "info" };
  if (e.released > 0) return { label: `Results out for ${e.released} of ${e.classes}`, tone: "warning" };
  return { label: "Marks coming in", tone: "warning" };
}

/** A little coloured dot for a status, with its name for screen readers. */
export function SheetDot({ status, className }: { status: SheetStatus; className?: string }) {
  return (
    <span className={cn("inline-block size-2 shrink-0 rounded-full", SHEET[status].bar, className)}>
      <span className="sr-only">{SHEET[status].label}</span>
    </span>
  );
}

/** Up to two decimals, no trailing zeros: 17.5, 18. */
export const marks = (n: number | null | undefined) => (n == null ? "–" : String(Math.round(n * 100) / 100));

/** "Counts 30% of the year" or "Not counted". */
export const weightLine = (w: number) => (w > 0 ? `Counts ${w}% of the year` : "Not counted in the year's result");

/** The common names, for a quick start. */
export const EXAM_NAMES = ["Periodic test 1", "Periodic test 2", "Half-yearly", "Periodic test 3", "Annual"];
