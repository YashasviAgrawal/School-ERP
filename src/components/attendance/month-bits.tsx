import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { STATUS_STYLE, type Status } from "@/components/calendar/styles";
import { addMonths, monthMatrix } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { EN, type T } from "@/lib/i18n";

type Counts = Record<Status, number>;
type Day = { date: string; kind: "working" | "holiday" | "weekly_off" | "outside_session"; title?: string };


export function MonthNav({ month, href, min, max, className, t = EN }: { month: string; href: (m: string) => string; min?: string; max?: string; className?: string; t?: T }) {
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const canPrev = !min || prev >= min;
  const canNext = !max || next <= max;
  const btn = "flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted active:scale-95";
  return (
    <div className={cn("flex items-center gap-1", className)}>
      {canPrev ? (
        <Link href={href(prev)} aria-label={t.common.previousMonth} className={btn}>
          <ChevronLeft className="size-4" />
        </Link>
      ) : (
        <span className={cn(btn, "opacity-30")} aria-hidden>
          <ChevronLeft className="size-4" />
        </span>
      )}
      <h2 className="min-w-[8.5rem] text-center text-lg font-semibold tracking-tight">{t.month(month)}</h2>
      {canNext ? (
        <Link href={href(next)} aria-label={t.common.nextMonth} className={btn}>
          <ChevronRight className="size-4" />
        </Link>
      ) : (
        <span className={cn(btn, "opacity-30")} aria-hidden>
          <ChevronRight className="size-4" />
        </span>
      )}
    </div>
  );
}

export function PercentBadge({ value, below, className }: { value: number | null; below: number; className?: string }) {
  if (value === null) return <span className={cn("w-14 text-right text-sm text-muted-foreground", className)}>–</span>;
  const tone = value < below ? "bg-danger-soft text-danger" : value < below + 10 ? "bg-warning-soft text-warning" : "bg-success-soft text-success";
  return <span className={cn("inline-flex min-w-14 justify-center rounded-full px-2 py-1 text-sm font-semibold tabular-nums", tone, className)}>{value}%</span>;
}

function heat(p: number) {
  if (p >= 95) return "bg-success text-white";
  if (p >= 85) return "bg-success/70 text-white";
  if (p >= 75) return "bg-warning/80 text-white";
  return "bg-danger/85 text-white";
}

/** A class's month: each school day coloured by how many were in school; tap a day to open its register. */
export function MonthHeatmap({
  month,
  days,
  dayCounts,
  taken,
  today,
  href,
  t = EN,
}: {
  month: string;
  days: Day[];
  dayCounts: Map<string, Counts>;
  taken: Set<string>;
  today: string;
  href?: (date: string) => string;
  t?: T;
}) {
  const A = t.teacher.att;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const working = days.filter((d) => d.kind === "working" && d.date <= today);
  const missing = working.filter((d) => !taken.has(d.date)).length;
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
        {t.days.letter.slice(1).map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      {monthMatrix(month).map((week, wi) => (
        <div key={wi} className="grid grid-cols-7 gap-1">
          {week.map((date, di) => {
            if (!date) return <span key={di} />;
            const info = byDate.get(date);
            const n = Number(date.slice(8));
            const isToday = date === today;
            const base = cn("relative flex aspect-square flex-col items-center justify-center rounded-xl text-[13px] font-medium", isToday && "ring-2 ring-primary ring-offset-1 ring-offset-card");
            if (!info || info.kind === "outside_session" || date > today)
              return (
                <span key={di} className={cn(base, "text-muted-foreground/40")}>
                  {n}
                </span>
              );
            if (info.kind !== "working")
              return (
                <span key={di} title={info.title} className={cn(base, info.kind === "holiday" ? "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" : "text-muted-foreground/60")}>
                  {n}
                </span>
              );
            const c = dayCounts.get(date);
            const total = c ? c.present + c.absent + c.late + c.leave : 0;
            const pct = c && total ? Math.round(((c.present + c.late) / total) * 100) : null;
            const body = taken.has(date) ? (
              <>
                {n}
                {pct !== null && <span className="text-[9px] font-semibold opacity-90">{pct}%</span>}
              </>
            ) : (
              <>
                {n}
                <span className="text-[9px] font-semibold">–</span>
              </>
            );
            const cls = cn(base, taken.has(date) ? (pct !== null ? heat(pct) : "bg-muted") : "border border-dashed border-warning/60 bg-warning-soft/40 text-warning");
            const label = `${t.date(date, "weekday")}: ${taken.has(date) ? A.pctInSchool(pct ?? 0) : A.notTakenLower}`;
            return href ? (
              <Link key={di} href={href(date)} aria-label={label} className={cn(cls, "transition active:scale-95")}>
                {body}
              </Link>
            ) : (
              <span key={di} title={label} className={cls}>
                {body}
              </span>
            );
          })}
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <Legend cls="bg-success" label="95%+" />
        <Legend cls="bg-success/70" label="85–95%" />
        <Legend cls="bg-warning/80" label="75–85%" />
        <Legend cls="bg-danger/85" label={A.below75} />
        <Legend cls="bg-rose-100 dark:bg-rose-500/30" label={t.common.holiday} />
        {missing > 0 && <span className="font-medium text-warning">{A.daysNotTaken(missing)}</span>}
      </div>
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={cn("size-2.5 rounded-[4px]", cls)} />
      {label}
    </span>
  );
}

type StudentDay = Day & { status: Status | null; approvedLeave?: boolean; future: boolean; enrolled: boolean };

/**
 * One child's month, for parents: green present, red absent, amber late, blue leave.
 * `today` is the last day that counts; in a past year that is its end, which is not ringed as today.
 */
export function StudentMonthGrid({ month, days, today, ringToday = true, t = EN }: { month: string; days: StudentDay[]; today: string; ringToday?: boolean; t?: T }) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-muted-foreground">
        {t.days.letter.slice(1).map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="space-y-1.5">
        {monthMatrix(month).map((week, wi) => (
          <div key={wi} className="grid grid-cols-7 gap-1.5">
            {week.map((date, di) => {
              if (!date) return <span key={di} />;
              const d = byDate.get(date);
              const n = Number(date.slice(8));
              const ring = ringToday && date === today && "ring-2 ring-primary ring-offset-1 ring-offset-card";
              const base = cn("flex aspect-square items-center justify-center rounded-full text-[13px] font-medium", ring);
              if (!d || !d.enrolled || d.kind === "outside_session")
                return (
                  <span key={di} className={cn(base, "text-muted-foreground/35")}>
                    {n}
                  </span>
                );
              if (d.kind === "holiday")
                return (
                  <span key={di} title={d.title} className={cn(base, "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300")}>
                    {n}
                  </span>
                );
              if (d.kind === "weekly_off")
                return (
                  <span key={di} className={cn(base, "text-muted-foreground/50")}>
                    {n}
                  </span>
                );
              if (d.status)
                return (
                  <span key={di} title={`${t.status[d.status]}${d.approvedLeave ? t.attendance.approvedLeave : ""}`} className={cn(base, STATUS_STYLE[d.status].cell, d.future && "opacity-60")}>
                    {n}
                  </span>
                );
              return (
                <span key={di} title={d.future ? undefined : t.attendance.notMarked} className={cn(base, d.future ? "text-foreground/70" : "border border-dashed border-border text-muted-foreground")}>
                  {n}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
