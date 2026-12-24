"use client";
import * as React from "react";
import { type Pace, type PaceStatus, PACE_LABEL, subjectColor, weeksLabel } from "@erp/contracts";
import { Badge, Tooltip, cn } from "@erp/ui";
import { relativeDay, shortDay } from "../attendance/shared";

/** The same colours for a pace everywhere: red behind, green on track, blue ahead. */
export const PACE: Record<PaceStatus, { tone: "neutral" | "danger" | "success" | "info" | "primary"; bar: string; text: string }> = {
  no_plan: { tone: "neutral", bar: "bg-muted-foreground/30", text: "text-muted-foreground" },
  not_started: { tone: "neutral", bar: "bg-muted-foreground/40", text: "text-muted-foreground" },
  behind: { tone: "danger", bar: "bg-danger", text: "text-danger" },
  on_track: { tone: "success", bar: "bg-success", text: "text-success" },
  ahead: { tone: "info", bar: "bg-info", text: "text-info" },
  done: { tone: "primary", bar: "bg-primary", text: "text-primary-ink" },
};

export function PaceBadge({ status, className }: { status: PaceStatus; className?: string }) {
  return (
    <Badge tone={PACE[status].tone} dot className={className}>
      {PACE_LABEL[status]}
    </Badge>
  );
}

/** "Half a week" for 0.5 in a sentence, otherwise the weeks label. */
const weeks = (w: number) => weeksLabel(Math.max(0.5, Math.round(Math.abs(w) * 2) / 2));

/** One line on how a section stands: "1½ weeks behind", "On track", "Nothing logged yet". */
export function paceLine(p: Pace) {
  switch (p.status) {
    case "no_plan":
      return "No syllabus yet";
    case "not_started":
      return p.expectedWeeks > 0 ? "Nothing logged yet" : "Teaching hasn't started";
    case "done":
      return "Every topic finished";
    case "behind":
      return `${weeks(p.weeksOff)} behind`;
    case "ahead":
      return `${weeks(p.weeksOff)} ahead`;
    case "on_track":
      return Math.abs(p.weeksOff) < 0.25 ? "Right on plan" : `${weeks(p.weeksOff)} ${p.weeksOff < 0 ? "behind" : "ahead"}, within a week`;
  }
}

/**
 * Planned weeks done as a bar, with a mark where the plan says the section
 * should be by now: the gap between them is the story.
 */
export function PaceBar({ pace, className }: { pace: Pace; className?: string }) {
  const done = pace.totalWeeks ? Math.min(100, (pace.doneWeeks / pace.totalWeeks) * 100) : 0;
  const plan = pace.totalWeeks ? Math.min(100, (pace.expectedWeeks / pace.totalWeeks) * 100) : 0;
  return (
    <Tooltip content={`${weeksLabel(pace.doneWeeks || 0)} of ${weeksLabel(pace.totalWeeks)} done; the plan says ${weeksLabel(pace.expectedWeeks || 0)} by now`}>
      <div
        className={cn("relative h-2 w-full rounded-full bg-muted", className)}
        role="img"
        aria-label={`${pace.percent}% of the syllabus done, ${paceLine(pace).toLowerCase()}`}
      >
        <div className={cn("absolute inset-y-0 left-0 rounded-full transition-all", PACE[pace.status].bar)} style={{ width: `${done}%` }} />
        {pace.status !== "no_plan" && plan > 0 && (
          <div className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground/70" style={{ left: `${plan}%` }} />
        )}
      </div>
    </Tooltip>
  );
}

export function SubjectDot({ name, className }: { name: string; className?: string }) {
  return <span className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ backgroundColor: subjectColor(name) }} aria-hidden />;
}

/** "Last taught yesterday", "Nothing logged yet" */
export function lastTaught(date: string | null, today: string) {
  return date ? `Last taught ${relativeDay(date, today).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())}` : "No lessons logged";
}

/** "by Mon, 11 Jan", or that the plan runs past the year */
export const plannedBy = (date: string | null) => (date ? `by ${shortDay(date)}` : "after the year ends");

export { weeksLabel };
