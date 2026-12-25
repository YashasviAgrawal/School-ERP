"use client";
import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ATTENDANCE_LABEL, ATTENDANCE_SHORT_OF, type AttendanceStatus, type Counts } from "@erp/contracts";
import { Button, Tooltip, cn } from "@erp/ui";

/** The same colours for a mark everywhere: green present, red absent, amber late, blue on leave. */
export const MARK: Record<AttendanceStatus, { label: string; letter: string; chip: string; solid: string; bar: string }> = {
  present: { label: ATTENDANCE_LABEL.present, letter: "P", chip: "bg-success-soft text-success", solid: "bg-success text-white", bar: "bg-success" },
  absent: { label: ATTENDANCE_LABEL.absent, letter: "A", chip: "bg-danger-soft text-danger", solid: "bg-danger text-white", bar: "bg-danger" },
  late: {
    label: ATTENDANCE_LABEL.late,
    letter: "L",
    chip: "bg-warning-soft text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning",
    solid: "bg-warning text-white",
    bar: "bg-warning",
  },
  leave: { label: ATTENDANCE_LABEL.leave, letter: "LV", chip: "bg-info-soft text-info", solid: "bg-info text-white", bar: "bg-info" },
};
export const LETTER_STATUS: Record<string, AttendanceStatus> = { P: "present", A: "absent", L: "late", LV: "leave" };

/** Below this a student is short of the attendance most boards ask for (the API's line too). */
export const SHORT_OF = ATTENDANCE_SHORT_OF;

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function addMonths(month: string, n: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...opts, timeZone: "UTC" });
const LONG = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const SHORT = fmt({ weekday: "short", day: "numeric", month: "short" });
const MONTH = fmt({ month: "long", year: "numeric" });
/** "Wednesday, 16 December 2026" */
export const longDay = (date: string) => LONG.format(new Date(`${date}T00:00:00Z`));
/** "Wed, 16 Dec" */
export const shortDay = (date: string) => SHORT.format(new Date(`${date}T00:00:00Z`));
/** "December 2026" */
export const monthName = (month: string) => MONTH.format(new Date(`${month}-01T00:00:00Z`));

/** "Today", "Yesterday", "Tomorrow" or the short date. */
export function relativeDay(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  if (date === addDays(today, 1)) return "Tomorrow";
  return shortDay(date);
}

export const attended = (c: Pick<Counts, "present" | "late" | "absent">) => {
  const days = c.present + c.late + c.absent;
  return days ? Math.round(((c.present + c.late) / days) * 1000) / 10 : null;
};

/** Back a day, the date itself (a picker), forward a day, and back to today. */
export function DateNav({ date, today, onChange, max }: { date: string; today: string; onChange: (d: string) => void; max?: string }) {
  const limit = max ?? today;
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex items-center rounded-lg border bg-card shadow-soft">
        <Button variant="ghost" size="icon" className="size-9 rounded-r-none" onClick={() => onChange(addDays(date, -1))} aria-label="The day before">
          <ChevronLeft />
        </Button>
        <label className="relative flex h-9 items-center border-x px-3 text-sm font-medium">
          <span className="pointer-events-none whitespace-nowrap">{relativeDay(date, today)}</span>
          <input
            type="date"
            value={date}
            max={limit}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label="Pick a date"
          />
        </label>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 rounded-l-none"
          onClick={() => onChange(addDays(date, 1))}
          disabled={date >= limit}
          aria-label="The day after"
        >
          <ChevronRight />
        </Button>
      </div>
      {date !== today && (
        <Button variant="outline" size="sm" className="h-9" onClick={() => onChange(today)}>
          Today
        </Button>
      )}
    </div>
  );
}

/** One bar split into present, late, on leave and absent. */
export function CountsBar({ counts, className }: { counts: Counts; className?: string }) {
  const total = counts.present + counts.late + counts.leave + counts.absent;
  if (!total) return <div className={cn("h-1.5 rounded-full bg-muted", className)} />;
  const order: AttendanceStatus[] = ["present", "late", "leave", "absent"];
  return (
    <div className={cn("flex h-1.5 gap-px overflow-hidden rounded-full bg-muted", className)}>
      {order.map((s) =>
        counts[s] ? (
          <Tooltip key={s} content={`${MARK[s].label}: ${counts[s]}`}>
            <span className={cn("h-full", MARK[s].bar)} style={{ width: `${(counts[s] / total) * 100}%` }} />
          </Tooltip>
        ) : null,
      )}
    </div>
  );
}

/** A small coloured letter for a mark. */
export function MarkChip({ status, className }: { status: AttendanceStatus; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-[11px] font-semibold", MARK[status].chip, className)}>
      {MARK[status].letter}
    </span>
  );
}
