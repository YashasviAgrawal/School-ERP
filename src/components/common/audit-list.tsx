"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/dates";

type Row = {
  id: string;
  action: string;
  summary: string | null;
  actorName: string | null;
  surface: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: Date | string;
  schoolName?: string | null;
};

const TONE: [RegExp, string][] = [
  [/deleted|suspended|removed|revoked|closed/, "bg-danger"],
  [/created|enabled|went_live|reactivated|opened/, "bg-success"],
  [/support/, "bg-warning"],
];

/** Expandable audit trail: summary first, raw before/after on demand. */
export function AuditList({ rows, showSchool }: { rows: Row[]; showSchool?: boolean }) {
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
      {rows.map((r) => {
        const tone = TONE.find(([re]) => re.test(r.action))?.[1] ?? "bg-info";
        const hasDiff = r.before != null || r.after != null;
        const expanded = open === r.id;
        return (
          <li key={r.id}>
            <button
              type="button"
              disabled={!hasDiff}
              onClick={() => setOpen(expanded ? null : r.id)}
              className={cn("flex w-full items-start gap-3 px-5 py-3 text-left", hasDiff && "transition hover:bg-muted/40")}
            >
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", tone)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm">{r.summary ?? r.action}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {showSchool && <span className="font-medium text-foreground/70">{r.schoolName ?? "Platform"} · </span>}
                  {r.actorName ?? "System"} · <span className="font-mono">{r.action}</span>
                  {r.reason && <> · “{r.reason}”</>}
                  {r.ip && <> · {r.ip}</>}
                </p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">{fmtDateTime(r.createdAt)}</span>
              {hasDiff && <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />}
            </button>
            {expanded && (
              <div className="grid gap-3 bg-muted/30 px-5 py-3 text-xs sm:grid-cols-2">
                {(["before", "after"] as const).map((k) => (
                  <div key={k}>
                    <p className="mb-1 font-semibold uppercase tracking-wider text-muted-foreground">{k}</p>
                    <pre className="max-h-64 overflow-auto rounded-lg border bg-card p-2.5 font-mono text-[11px] leading-relaxed">{r[k] == null ? "—" : JSON.stringify(r[k], null, 2)}</pre>
                  </div>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
