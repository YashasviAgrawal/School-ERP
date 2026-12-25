"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BellRing, CalendarCheck2, CalendarOff, CircleCheck, Clock3, Flame, UserRoundX, Users } from "lucide-react";
import { type Absentee, type AttendanceToday, type MissedPeriods, type SectionDay } from "@erp/contracts";
import { Avatar, Badge, Card, EmptyState, PageHeader, Progress, StatCard, Tooltip, cn, pluralize } from "@erp/ui";
import { formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { CountsBar, DateNav, MARK, MarkChip, attended, longDay } from "./shared";

export function AttendanceTodayPage() {
  return (
    <RequirePermission permission={["attendance.view", "attendance.mark", "attendance.edit_past"]}>
      <Today />
    </RequirePermission>
  );
}

type Show = "all" | "unmarked";

function Today() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get("date");
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : undefined;
  const { data, error, loading, reload } = useApi<AttendanceToday>("/attendance/today", { date });
  const [show, setShow] = React.useState<Show>("all");

  const setDate = (d: string) => router.replace(data && d === data.today ? pathname : `${pathname}?date=${d}`, { scroll: false });

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  const day = data?.date ?? date;
  const isToday = data ? data.date === data.today : !date;
  const sections = data?.sections ?? [];
  const toMark = sections.filter((s) => s.state === "open" && !s.marked && s.counts.total > 0);
  // sections nobody is enrolled in go last: there is nothing to mark in them
  const shown = show === "unmarked" ? toMark : [...sections].sort((a, b) => Number(!a.counts.total && !a.marked) - Number(!b.counts.total && !b.marked));
  const t = data?.totals;
  const pct = t ? attended(t) : null;
  const told = data?.absentees.filter((a) => a.alerted).length ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow="Attendance"
        title="Attendance"
        description={
          day
            ? `${longDay(day)}. Class teachers mark their registers from the app; parents hear of an absence a few minutes after it is marked.`
            : "Today's registers across the school."
        }
        actions={data && <DateNav date={data.date} today={data.today} onChange={setDate} />}
      />

      {!data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[118px] animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
          <ListSkeleton rows={4} />
        </div>
      ) : sections.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarCheck2}
            title="No sections to show"
            description="Registers appear here for the sections you teach, or every section if you see the whole school. Classes and sections are set up under Teachers > Classes and class teachers."
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label={isToday ? "In school today" : "In school"}
              value={pct === null ? "–" : `${pct}%`}
              icon={CircleCheck}
              tone="success"
              hint={t && t.marked ? `${t.present + t.late} of ${t.total - t.leave} students in the marked registers` : "Nothing marked yet"}
            />
            <StatCard
              label="Absent"
              value={t?.absent ?? 0}
              icon={UserRoundX}
              tone="danger"
              hint={t?.absent ? (told === t.absent ? "Every family has been told" : `${told} of ${t.absent} families told so far`) : "No one marked absent"}
            />
            <StatCard label="Late · on leave" value={`${t?.late ?? 0} · ${t?.leave ?? 0}`} icon={Clock3} tone="warning" hint="Late counts as attended" />
            <StatCard
              label="Registers marked"
              value={
                <span>
                  {t?.marked ?? 0}
                  <span className="text-lg font-medium text-muted-foreground"> / {t?.open ?? 0}</span>
                </span>
              }
              icon={CalendarCheck2}
              hint={toMark.length ? `${pluralize(toMark.length, "register")} still to mark` : t?.open ? "All of the day's registers are in" : "No school today"}
            >
              <Progress value={t?.open ? Math.min(100, ((t.marked ?? 0) / t.open) * 100) : 0} className="mt-3" />
            </StatCard>
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <section aria-labelledby="registers">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 id="registers" className="text-sm font-semibold">
                  Registers
                </h2>
                <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Which registers">
                  {(
                    [
                      ["all", `All ${sections.length}`],
                      ["unmarked", `Still to mark ${toMark.length}`],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      role="tab"
                      aria-selected={show === v}
                      onClick={() => setShow(v)}
                      className={cn(
                        "rounded-md px-3 py-1 text-[13px] font-medium transition",
                        show === v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {shown.length === 0 ? (
                <Card>
                  <EmptyState compact icon={CircleCheck} title="Every register is in" description="Nothing left to mark for this day." />
                </Card>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                  {shown.map((s) => (
                    <SectionCard key={s.section.id} s={s} date={data.date} isToday={isToday} />
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="away">
              <h2 id="away" className="mb-3 text-sm font-semibold">
                Away {isToday ? "today" : "that day"}
              </h2>
              <Card className="overflow-hidden">
                {data.absentees.length === 0 ? (
                  <EmptyState
                    compact
                    icon={Users}
                    title={t?.marked ? "Everyone is in" : "Nobody marked away yet"}
                    description={t?.marked ? "No one in the marked registers is absent, late or on leave." : "Absences show here as registers come in."}
                  />
                ) : (
                  <ul className="divide-y">
                    {data.absentees.map((a) => (
                      <AwayRow key={a.studentId} a={a} date={data.date} />
                    ))}
                  </ul>
                )}
              </Card>
            </section>

            {data.missed.length > 0 && (
              <section aria-labelledby="missed">
                <h2 id="missed" className="mb-1 text-sm font-semibold">
                  Missed a period
                </h2>
                <p className="mb-3 text-xs text-muted-foreground">At school for the morning register, but not in a period since.</p>
                <Card className="overflow-hidden">
                  <ul className="divide-y">
                    {data.missed.map((m) => (
                      <MissedRow key={m.studentId} m={m} date={data.date} />
                    ))}
                  </ul>
                </Card>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SectionCard({ s, date, isToday }: { s: SectionDay; date: string; isToday: boolean }) {
  const empty = !s.marked && s.counts.total === 0;
  const closed = s.state !== "open" || empty;
  const href = `/attendance/${s.section.id}?date=${date}`;
  const pct = s.marked ? attended(s.counts) : null;
  return (
    <Link
      href={href}
      className={cn(
        "group flex flex-col rounded-xl border bg-card p-4 shadow-soft transition hover:border-primary-ink/40 hover:shadow-md",
        closed && "bg-muted/30 shadow-none",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-semibold tracking-tight group-hover:text-primary-ink">{s.section.label}</div>
          <div className="truncate text-xs text-muted-foreground">{s.classTeacher ? `Class teacher ${s.classTeacher}` : "No class teacher yet"}</div>
        </div>
        {empty && s.state === "open" ? (
          <Badge tone="neutral">No students</Badge>
        ) : closed ? (
          <Badge tone="neutral">
            <CalendarOff /> {s.state === "holiday" ? "Holiday" : s.state === "off" ? "Day off" : s.state === "future" ? "Not yet" : "Outside the year"}
          </Badge>
        ) : s.marked ? (
          <Badge tone="success" dot>
            Marked
          </Badge>
        ) : (
          <Badge tone="warning" dot>
            {isToday ? "To mark" : "Not marked"}
          </Badge>
        )}
      </div>

      {closed ? (
        <p className="mt-4 text-sm text-muted-foreground">{s.state === "open" ? "Nobody is enrolled in this section yet." : s.reason}</p>
      ) : (
        <>
          <div className="mt-4 flex items-end justify-between gap-2">
            <div className="text-2xl font-semibold tabular-nums tracking-tight">
              {s.marked ? s.counts.present + s.counts.late : "–"}
              <span className="text-sm font-medium text-muted-foreground"> / {s.counts.total} in</span>
            </div>
            {pct !== null && <span className="text-sm font-medium tabular-nums text-muted-foreground">{pct}%</span>}
          </div>
          <CountsBar counts={s.counts} className="mt-2" />
          {s.periods && s.periods.total > 0 && (
            <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <Clock3 className="size-3.5" />
              <span>
                {s.periods.taken} of {s.periods.total} period rolls taken
              </span>
              <span className="ml-auto flex gap-0.5" aria-hidden>
                {Array.from({ length: s.periods.total }, (_, i) => (
                  <span key={i} className={cn("h-1.5 w-2.5 rounded-full", i < s.periods!.taken ? "bg-primary" : "bg-muted")} />
                ))}
              </span>
            </div>
          )}
          <div className="mt-3 flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {s.marked ? (
              <>
                {(["absent", "late", "leave"] as const).map((k) =>
                  s.counts[k] ? (
                    <span key={k} className="inline-flex items-center gap-1">
                      <MarkChip status={k} /> {s.counts[k]} {MARK[k].label.toLowerCase()}
                    </span>
                  ) : null,
                )}
                <span className="ml-auto">
                  {s.markedBy ? `${s.markedBy.split(" ")[0]}, ` : ""}
                  {s.markedAt && formatTime(s.markedAt)}
                </span>
              </>
            ) : (
              <span>{s.canMark ? "Open it to mark the register" : "Waiting for the class teacher"}</span>
            )}
          </div>
        </>
      )}
    </Link>
  );
}

function AwayRow({ a, date }: { a: Absentee; date: string }) {
  return (
    <li>
      <Link href={`/attendance/${a.sectionId}?date=${date}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-muted/40">
        <Avatar name={a.name} size={34} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{a.name}</span>
            {a.streak >= 3 && (
              <Tooltip content={`Absent ${a.streak} school days in a row`}>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-danger-soft px-1.5 py-0.5 text-[11px] font-semibold text-danger">
                  <Flame className="size-3" />
                  {a.streak} days
                </span>
              </Tooltip>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {a.section}
            {a.streak === 2 ? " · second day running" : ""}
            {a.note ? ` · ${a.note}` : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {a.alerted && (
            <Tooltip content="The parents have been told">
              <BellRing className="size-4 text-muted-foreground" aria-label="Parents told" />
            </Tooltip>
          )}
          <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", MARK[a.status].chip)}>{MARK[a.status].label}</span>
        </div>
      </Link>
    </li>
  );
}

function MissedRow({ m, date }: { m: MissedPeriods; date: string }) {
  const what = [...m.periods].sort((a, b) => a.periodNo - b.periodNo).map((p) => (p.subject ? `${p.periodNo} (${p.subject})` : String(p.periodNo)));
  const list = what.length === 1 ? `Period ${what[0]}` : `Periods ${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}`;
  return (
    <li>
      <Link href={`/attendance/${m.sectionId}?date=${date}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-muted/40">
        <Avatar name={m.name} size={34} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{m.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {m.section} · {list}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {m.alerted && (
            <Tooltip content="The parents have been told">
              <BellRing className="size-4 text-muted-foreground" aria-label="Parents told" />
            </Tooltip>
          )}
          <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", MARK.absent.chip)}>
            {m.periods.length === 1 ? "1 period" : `${m.periods.length} periods`}
          </span>
        </div>
      </Link>
    </li>
  );
}
