"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, UsersRound } from "lucide-react";
import { DAY_NAMES, DAY_SHORT, type TeacherLoad, type TeacherWeek, clock, dayOfWeek } from "@erp/contracts";
import { Avatar, Card, EmptyState, Input, PageHeader, Skeleton, cn, pluralize } from "@erp/ui";
import { indiaDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { subjectColor } from "./sections-page";
import { TimetableTabs } from "./tabs";

export function TeachersPage() {
  return (
    <RequirePermission permission={["timetable.view", "timetable.manage"]}>
      <Teachers />
    </RequirePermission>
  );
}

function Teachers() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const list = useApi<TeacherLoad[]>("/timetable/teachers");
  const [q, setQ] = React.useState("");
  const chosen = params.get("teacher") ?? list.data?.[0]?.membershipId ?? null;
  const week = useApi<TeacherWeek>(chosen ? `/timetable/teachers/${chosen}` : null);
  const most = Math.max(1, ...(list.data ?? []).map((t) => t.periods));
  const shown = (list.data ?? []).filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="Each teacher's periods across every section, to balance the load and see who is free when."
      />
      <TimetableTabs />
      {list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <ListSkeleton rows={6} />
          <Skeleton className="h-96" />
        </div>
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={UsersRound}
            title="No teachers yet"
            description="Add teaching staff under Staff. They show here once they have periods or sections."
          />
        </Card>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            {list.data.length > 8 && (
              <div className="border-b p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a teacher" className="pl-9" aria-label="Find a teacher" />
                </div>
              </div>
            )}
            <ul className="max-h-[36rem] divide-y overflow-y-auto">
              {shown.map((t) => (
                <li key={t.membershipId}>
                  <button
                    type="button"
                    onClick={() => router.replace(`${pathname}?teacher=${t.membershipId}`, { scroll: false })}
                    aria-current={t.membershipId === chosen ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-muted/40",
                      t.membershipId === chosen && "bg-primary/5 hover:bg-primary/5",
                    )}
                  >
                    <Avatar name={t.name} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={cn("truncate text-sm font-medium", t.membershipId === chosen && "text-primary")}>{t.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t.periods}</span>
                      </div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${(t.periods / most) * 100}%` }} />
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">
                        {t.role} · {t.periods ? `${pluralize(t.sections, "section")}` : "No periods yet"}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Nobody called that.</li>}
            </ul>
          </Card>
          {week.error && !week.data ? (
            <ErrorState error={week.error} onRetry={week.reload} />
          ) : (
            <Week data={week.data?.teacher.membershipId === chosen ? week.data : null} />
          )}
        </div>
      )}
    </div>
  );
}

function Week({ data }: { data: TeacherWeek | null }) {
  const today = dayOfWeek(indiaDay(new Date()));
  if (!data) return <Skeleton className="h-96" />;
  const byDay = new Map(data.days.map((d) => [d, data.entries.filter((e) => e.day === d)]));
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{data.teacher.name}</h2>
        <span className="text-sm text-muted-foreground">{pluralize(data.periods, "period")} a week</span>
      </div>
      {data.entries.length === 0 ? (
        <EmptyState compact icon={UsersRound} title="No periods yet" description="Give them periods from a section's timetable." />
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {data.days.map((d) => {
            const items = byDay.get(d) ?? [];
            return (
              <section key={d} aria-label={DAY_NAMES[d - 1]} className={cn("rounded-xl border p-2.5", d === today && "border-primary/40 bg-primary/[0.03]")}>
                <h3 className={cn("mb-2 flex items-center justify-between px-1 text-xs font-medium", d === today ? "text-primary" : "text-muted-foreground")}>
                  <span>{DAY_NAMES[d - 1]}</span>
                  <span className="tabular-nums">{items.length || "Free"}</span>
                </h3>
                {items.length === 0 ? (
                  <p className="px-1 pb-1 text-xs text-muted-foreground">No periods on {DAY_SHORT[d - 1]}.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {items.map((e) => {
                      const color = subjectColor(e.subject ?? e.label ?? "");
                      return (
                        <li key={`${e.section.id}:${e.periodNo}`}>
                          <Link
                            href={`/timetable?section=${e.section.id}`}
                            className="block rounded-lg border px-2.5 py-1.5 transition hover:shadow-soft"
                            style={{
                              backgroundColor: `color-mix(in oklch, ${color} 9%, transparent)`,
                              borderColor: `color-mix(in oklch, ${color} 25%, transparent)`,
                            }}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-medium">{e.section.label}</span>
                              <span className="text-[11px] tabular-nums text-muted-foreground">{clock(e.starts)}</span>
                            </div>
                            <div className="truncate text-xs text-muted-foreground">{e.subject ?? e.label ?? "No subject"}</div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}
