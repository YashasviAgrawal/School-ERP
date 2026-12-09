import Link from "next/link";
import { CalendarClock, ListChecks, Megaphone, Paperclip, Siren, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EN, type T } from "@/lib/i18n";
import { cn, percent } from "@/lib/utils";
import type { SentRow } from "@/server/modules/announcements/service";

type Counts = { total: number; read: number; acked: number };

/** "Read by 34 of 52" with a thin bar. */
export function ReadMeter({ label, part, total, tone = "primary", className }: { label: React.ReactNode; part: number; total: number; tone?: "primary" | "success" | "warning"; className?: string }) {
  const pct = percent(part, total);
  return (
    <div className={className}>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {part}
          <span className="text-muted-foreground">/{total}</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-all", tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : "bg-primary")}
          style={{ width: `${total ? Math.max(pct, part ? 3 : 0) : 0}%` }}
        />
      </div>
    </div>
  );
}

/** Parents first: that's who notices are mostly for. Staff-only notices show staff. */
export function mainCounts(c: { family: Counts; staff: Counts }) {
  return c.family.total ? { who: "parents", ...c.family } : { who: "staff", ...c.staff };
}

/** Notices sent from the school, as cards with how many have read them. */
export function SentList({ rows, hrefFor, timeZone, compact, t = EN }: { rows: SentRow[]; hrefFor: (id: string) => string; timeZone: string; compact?: boolean; t?: T }) {
  const N = t.teacher.nt;
  return (
    <ul className={cn("grid gap-3", !compact && "xl:grid-cols-2")}>
      {rows.map((r) => {
        const c = mainCounts(r.counts);
        return (
          <li key={r.id}>
            <Link
              href={hrefFor(r.id)}
              className={cn(
                "group flex h-full flex-col rounded-2xl border bg-card p-4 shadow-soft transition hover:border-primary/30 hover:shadow-lifted active:scale-[0.99]",
                r.status === "withdrawn" && "opacity-70",
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-xl",
                    r.status === "withdrawn" ? "bg-muted text-muted-foreground" : r.urgent ? "bg-danger text-white" : r.status === "scheduled" ? "bg-info-soft text-info" : "bg-warning-soft text-warning",
                  )}
                >
                  {r.status === "withdrawn" ? <Undo2 className="size-4" /> : r.urgent ? <Siren className="size-4" /> : r.status === "scheduled" ? <CalendarClock className="size-4" /> : <Megaphone className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold group-hover:text-primary">{r.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.audience}
                    {!compact && ` · ${r.senderName}`}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[11px] text-muted-foreground">{r.status === "scheduled" ? N.goes(t.dateTime(r.at, timeZone)) : t.dateTime(r.at, timeZone)}</span>
                  <span className="flex items-center gap-1">
                    {r.hasFile && <Paperclip className="size-3 text-muted-foreground" aria-label={t.common.hasAttachment} />}
                    {r.status === "withdrawn" && <Badge>{N.withdrawn}</Badge>}
                    {r.status === "scheduled" && <Badge tone="info">{N.scheduled}</Badge>}
                    {r.edited && r.status === "sent" && <Badge tone="outline">{N.edited}</Badge>}
                  </span>
                </div>
              </div>
              {!compact && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{r.body}</p>}
              {r.status === "sent" && (
                <div className={cn("mt-3 grid gap-3", r.needsAck && "grid-cols-2")}>
                  <ReadMeter label={N.readBy(N.who[c.who])} part={c.read} total={c.total} />
                  {r.needsAck && (
                    <ReadMeter label={<span className="flex items-center gap-1"><ListChecks className="size-3" /> {N.acknowledged}</span>} part={c.acked} total={c.total} tone="success" />
                  )}
                </div>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
