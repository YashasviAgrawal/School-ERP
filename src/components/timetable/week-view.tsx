import Link from "next/link";
import { Coffee, Sparkles } from "lucide-react";
import { DAY_NAMES, clock, periodState, teacherTimeline, toMinutes, type BellRow, type Period } from "@/lib/timetable";
import { cn } from "@/lib/utils";
import { EN, type T } from "@/lib/i18n";

/** The coloured tile used for a lesson everywhere (subject colour as a soft wash). */
export function subjectWash(color: string | undefined | null, strength = 13) {
  return color ? { background: `color-mix(in oklab, ${color} ${strength}%, transparent)` } : undefined;
}

/** Desktop: a teacher's week as six columns of lessons, in time order. */
export function WeekColumns({ plan, todayDay }: { plan: { day: number; periods: Period[] }[]; todayDay: number }) {
  return (
    <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
      {plan.map((d) => (
        <div key={d.day} className={cn("rounded-2xl border bg-card p-3 shadow-soft", d.day === todayDay && "ring-2 ring-primary/40")}>
          <div className="mb-2 flex items-center justify-between px-1">
            <p className="text-sm font-semibold">{DAY_NAMES[d.day]}</p>
            <span className="text-xs text-muted-foreground">{d.periods.length} lessons</span>
          </div>
          {d.periods.length ? (
            <ul className="space-y-1.5">
              {d.periods.map((p, i) => (
                <li key={i} className="rounded-xl px-2.5 py-2" style={subjectWash(p.subject?.color)}>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="tabular-nums">
                      {clock(p.start)}–{clock(p.end)}
                    </span>
                    <span>P{p.periodNo}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] font-semibold">
                    {p.section ? `${p.section.label} · ` : ""}
                    {p.subject?.name ?? p.label ?? "Lesson"}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl bg-muted/60 px-3 py-4 text-center text-xs text-muted-foreground">No lessons</p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Phone: day chips. Today is marked with a dot. */
export function DayChips({ days, selected, today, href, t = EN }: { days: number[]; selected: number; today: number; href: (d: number) => string; t?: T }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {days.map((d) => (
        <Link
          key={d}
          href={href(d)}
          replace
          scroll={false}
          aria-current={d === selected ? "page" : undefined}
          className={cn(
            "relative flex min-w-14 flex-col items-center rounded-2xl border px-3 py-2 text-sm font-medium transition active:scale-95",
            d === selected ? "border-primary bg-primary text-primary-foreground shadow-soft" : "bg-card",
          )}
        >
          {t.days.short[d]}
          {d === today && <span className={cn("mt-1 size-1.5 rounded-full", d === selected ? "bg-primary-foreground" : "bg-primary")} />}
        </Link>
      ))}
    </div>
  );
}

type Row = BellRow & { subject: { id: string; name: string; color: string } | null; teacher: { id: string; name: string } | null; slotLabel: string | null };

/** Phone: one class's day, bell by bell (for parents and the class teacher). */
export function ClassDay({ rows, isToday, now, showTeacher = true, t = EN }: { rows: Row[]; isToday: boolean; now: number; showTeacher?: boolean; t?: T }) {
  const periods = rows.filter((r) => r.kind === "period");
  const next = isToday ? (periods.find((r) => toMinutes(r.start) > now)?.start ?? null) : null;
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => {
        if (r.kind === "break")
          return (
            <li key={i} className="flex items-center gap-3 px-2 py-1 text-xs text-muted-foreground">
              <span className="w-12 text-right tabular-nums">{clock(r.start)}</span>
              <Coffee className="size-3.5" />
              <span className="font-medium">{r.label || t.timetable.break}</span>
              <span className="h-px flex-1 bg-border" />
            </li>
          );
        const state = isToday ? periodState(r, now, next) : "later";
        return (
          <li
            key={i}
            className={cn("flex items-stretch gap-3 rounded-2xl border bg-card p-2.5 shadow-soft", state === "done" && "opacity-55", state === "now" && "ring-2 ring-primary")}
          >
            <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-muted/70 text-center">
              <span className="text-[10px] font-medium uppercase text-muted-foreground">P{r.periodNo}</span>
              <span className="text-[13px] font-semibold tabular-nums">{clock(r.start)}</span>
            </div>
            <div className="min-w-0 flex-1 self-center">
              {r.subject ? (
                <>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.subject.color }} />
                    <span className="truncate">{r.subject.name}</span>
                  </p>
                  {showTeacher && r.teacher && <p className="truncate text-xs text-muted-foreground">{r.teacher.name}</p>}
                </>
              ) : (
                <p className="font-medium text-muted-foreground">{r.slotLabel ?? t.timetable.free}</p>
              )}
            </div>
            {state === "now" && <span className="self-center rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">{t.common.now}</span>}
            {state === "next" && <span className="self-center rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">{t.common.next}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Phone: a teacher's day — their lessons with free periods and breaks in between. */
export function TeacherDay({ lessons, rows, isToday, now, t = EN }: { lessons: Period[]; rows: BellRow[]; isToday: boolean; now: number; t?: T }) {
  const items = teacherTimeline(lessons, rows);
  const next = isToday ? (lessons.find((l) => toMinutes(l.start) > now)?.start ?? null) : null;
  return (
    <ol className="space-y-2">
      {items.map((it, i) => {
        if (it.kind === "break")
          return (
            <li key={i} className="flex items-center gap-3 px-2 py-1 text-xs text-muted-foreground">
              <span className="w-12 text-right tabular-nums">{clock(it.start)}</span>
              <Coffee className="size-3.5" />
              <span className="font-medium">{it.label}</span>
              <span className="h-px flex-1 bg-border" />
            </li>
          );
        if (it.kind === "free")
          return (
            <li key={i} className={cn("flex items-center gap-3 rounded-2xl border border-dashed px-2.5 py-2", isToday && toMinutes(it.end) <= now && "opacity-50")}>
              <div className="flex w-12 shrink-0 flex-col items-center">
                <span className="text-[10px] font-medium uppercase text-muted-foreground">P{it.periodNo}</span>
                <span className="text-[13px] tabular-nums text-muted-foreground">{clock(it.start)}</span>
              </div>
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Sparkles className="size-3.5" /> {t.teacher.tt.free}
              </span>
            </li>
          );
        const p = it.period;
        const state = isToday ? periodState(p, now, next) : "later";
        return (
          <li key={i}>
            <Link
              href={p.section ? `/teacher/classes/${p.section.id}` : "#"}
              className={cn(
                "flex items-stretch gap-3 rounded-2xl border bg-card p-2.5 shadow-soft transition active:scale-[0.99]",
                state === "done" && "opacity-55",
                state === "now" && "ring-2 ring-primary",
              )}
            >
              <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-xl" style={subjectWash(p.subject?.color, 16)}>
                <span className="text-[10px] font-medium uppercase text-muted-foreground">P{p.periodNo}</span>
                <span className="text-[13px] font-semibold tabular-nums">{clock(p.start)}</span>
              </div>
              <div className="min-w-0 flex-1 self-center">
                <p className="truncate font-semibold">
                  {t.common.classLabel(p.section?.label ?? "")} · {p.subject?.name ?? p.label}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {clock(p.start)}–{clock(p.end)}
                </p>
              </div>
              {state === "now" && <span className="self-center rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">{t.common.now}</span>}
              {state === "next" && <span className="self-center rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">{t.common.next}</span>}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
