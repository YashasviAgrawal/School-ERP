"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpenCheck, Check, CircleDashed, ClipboardCheck, NotebookPen, NotebookTabs, Quote } from "lucide-react";
import { type DayPeriod, type LessonDayReview, type LessonView, clock } from "@erp/contracts";
import { Avatar, Card, EmptyState, PageHeader, Progress, StatCard, cn, pluralize } from "@erp/ui";
import { useApi } from "@/lib/use-api";
import { DateNav, longDay, shortDay } from "../attendance/shared";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { SubjectDot } from "../syllabus/shared";
import { dueLabel } from "./shared";
import { HomeworkTabs } from "./tabs";

export function DailyLogPage() {
  return (
    <RequirePermission permission="homework.monitor">
      <DailyLog />
    </RequirePermission>
  );
}

function DailyLog() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get("date");
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : undefined;
  const { data, error, loading, reload } = useApi<LessonDayReview>("/daily-log/review", { date });
  const [section, setSection] = React.useState<string>("");

  const setDate = (d: string) => router.replace(data && d === data.today ? pathname : `${pathname}?date=${d}`, { scroll: false });

  const isToday = data ? data.date === data.today : !date;
  const sections = React.useMemo(() => {
    const all = new Map<string, string>();
    for (const l of data?.logs ?? []) all.set(l.section.id, l.section.label);
    for (const t of data?.teachers ?? []) for (const p of t.missing) all.set(p.section.id, p.section.label);
    return [...all.entries()].sort((a, b) => a[1].localeCompare(b[1], "en", { numeric: true }));
  }, [data]);
  const logs = (data?.logs ?? []).filter((l) => !section || l.section.id === section);
  const finished = (data?.logs ?? []).reduce((n, l) => n + l.topics.filter((t) => t.finished).length, 0);
  const t = data?.totals;
  const gaps = (data?.teachers ?? []).filter((x) => x.missing.length);
  const complete = (data?.teachers ?? []).filter((x) => !x.missing.length && x.periods);

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Homework & daily log"
        description={
          data
            ? `${longDay(data.date)}. Teachers log each period from the app: what it covered, the topics finished and any homework.`
            : "What each period covered, and the periods not logged yet."
        }
        actions={data && <DateNav date={data.date} today={data.today} onChange={setDate} />}
      />
      <HomeworkTabs />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[118px] animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
          <ListSkeleton rows={5} />
        </div>
      ) : t && t.periods === 0 && data.logs.length === 0 ? (
        <Card>
          <EmptyState
            icon={NotebookTabs}
            title={isToday ? "No periods today" : `No periods on ${shortDay(data.date)}`}
            description="Periods come from the timetable. On a holiday or a day off there is nothing to log."
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="Periods logged"
              value={
                <span>
                  {t?.logged ?? 0}
                  <span className="text-lg font-medium text-muted-foreground"> / {t?.periods ?? 0}</span>
                </span>
              }
              icon={ClipboardCheck}
              tone="success"
              hint={t?.periods ? `${Math.round(((t.logged ?? 0) / t.periods) * 100)}% of the day's periods` : "No timetabled periods"}
            >
              <Progress value={t?.periods ? ((t.logged ?? 0) / t.periods) * 100 : 0} className="mt-3" />
            </StatCard>
            <StatCard
              label={isToday ? "Still to log" : "Not logged"}
              value={t?.missing ?? 0}
              icon={CircleDashed}
              tone={t?.missing ? "warning" : "success"}
              hint={t?.missing ? `${pluralize(gaps.length, "teacher")} with periods to log` : "Every period is logged"}
            />
            <StatCard label="Topics finished" value={finished} icon={BookOpenCheck} tone="primary" hint="These move each section's pace" />
            <StatCard label="Homework set" value={t?.homework ?? 0} icon={NotebookPen} tone="info" hint="Parents and students see it in the app" />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <section aria-labelledby="lessons">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 id="lessons" className="text-sm font-semibold">
                  Lessons logged
                </h2>
                {sections.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Section">
                    {[["", "All"] as const, ...sections].map(([id, label]) => (
                      <button
                        key={id || "all"}
                        type="button"
                        aria-pressed={section === id}
                        onClick={() => setSection(id)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs font-medium transition",
                          section === id ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {logs.length === 0 ? (
                <Card>
                  <EmptyState
                    compact
                    icon={NotebookTabs}
                    title="Nothing logged yet"
                    description={isToday ? "Lessons show here as teachers log them from the app." : "No lesson was logged that day."}
                  />
                </Card>
              ) : (
                <ul className="space-y-3">
                  {logs.map((l) => (
                    <LessonCard key={l.id} l={l} today={data.today} />
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="gaps">
              <h2 id="gaps" className="mb-3 text-sm font-semibold">
                {isToday ? "Still to log" : "Not logged"}
              </h2>
              <Card className="overflow-hidden">
                {gaps.length === 0 ? (
                  <EmptyState compact icon={Check} title="Every period is logged" description="Each teacher has logged all of the day's periods." />
                ) : (
                  <ul className="divide-y">
                    {gaps.map((x) => (
                      <li key={x.membershipId ?? "none"} className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={x.name} size={34} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{x.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {x.logged} of {pluralize(x.periods, "period")} logged
                            </div>
                          </div>
                          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning">
                            {x.missing.length}
                          </span>
                        </div>
                        <ul className="mt-2.5 space-y-1 pl-[46px]">
                          {x.missing.map((p) => (
                            <MissingLine key={`${p.section.id}:${p.periodNo}`} p={p} />
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
                {complete.length > 0 && gaps.length > 0 && (
                  <p className="border-t bg-muted/30 px-4 py-3 text-xs text-muted-foreground">All logged: {complete.map((x) => x.name).join(", ")}.</p>
                )}
              </Card>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function MissingLine({ p }: { p: DayPeriod }) {
  return (
    <li className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{clock(p.starts)}</span>
      <span className="font-medium">{p.section.label}</span>
      <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-muted-foreground">
        {p.subject && <SubjectDot name={p.subject.name} className="size-2" />}
        {p.subject?.name ?? p.label}
      </span>
      <span className="ml-auto shrink-0 text-muted-foreground">P{p.periodNo}</span>
    </li>
  );
}

function LessonCard({ l, today }: { l: LessonView; today: string }) {
  const done = l.topics.filter((t) => t.finished);
  return (
    <li>
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 shrink-0 items-center rounded-md bg-muted px-2 text-xs font-semibold tabular-nums">
              {l.periodNo ? `P${l.periodNo}` : "Extra"}
            </span>
            <span className="font-semibold">{l.section.label}</span>
            {l.subject && (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                <SubjectDot name={l.subject.name} />
                <span className="truncate">{l.subject.name}</span>
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">{l.teacher}</span>
        </div>

        {l.topics.length > 0 ? (
          <div className="mt-3">
            <div className="mb-1.5 text-xs text-muted-foreground">
              {l.topics[0]!.chapter}
              {done.length ? ` · ${pluralize(done.length, "topic")} finished` : " · in progress"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {l.topics.map((t) => (
                <span
                  key={t.id}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium",
                    t.finished ? "bg-success-soft text-success" : "bg-muted text-foreground/80",
                  )}
                >
                  {t.finished && <Check className="size-3" />}
                  {t.title}
                </span>
              ))}
            </div>
          </div>
        ) : (
          !l.notes && <p className="mt-3 text-sm text-muted-foreground">Logged without topics or notes.</p>
        )}

        {l.notes && (
          <p className="mt-3 flex gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground/90">
            <Quote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            {l.notes}
          </p>
        )}
        {l.homework && (
          <div className="mt-3 flex items-start gap-2 border-t pt-3 text-sm">
            <NotebookPen className="mt-0.5 size-4 shrink-0 text-info" />
            <div className="min-w-0">
              <span className="font-medium">{l.homework.title}</span>
              <span className="text-muted-foreground">
                {l.homework.dueOn ? ` · ${dueLabel(l.homework.dueOn, today)}` : ""}
                {l.homework.files.length ? ` · ${pluralize(l.homework.files.length, "file")}` : ""}
              </span>
            </div>
          </div>
        )}
      </Card>
    </li>
  );
}
