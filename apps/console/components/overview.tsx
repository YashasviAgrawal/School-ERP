"use client";
import * as React from "react";
import Link from "next/link";
import { Activity, ArrowRight, Building2, GraduationCap, Plus, Sparkles, UsersRound } from "lucide-react";
import { SCHOOL_STATUS_LABEL, type PlatformOverview, type PlatformSchool, type SchoolStatus } from "@erp/contracts";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Skeleton, StatCard, brandStyle, cn } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { greeting, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useSession } from "@/lib/session";
import { StatusBadge, number } from "./bits";
import { ErrorState } from "./page-state";

const STATUS_BAR: Record<SchoolStatus, string> = { active: "bg-success", trial: "bg-info", suspended: "bg-warning", archived: "bg-muted-foreground/40" };

export function Overview() {
  const { me, is } = useSession();
  const { data, error, reload } = useApi<PlatformOverview>("/platform/overview");
  const canOnboard = is("super_admin", "onboarding");

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Platform"
        title={`${greeting()}, ${me?.name.split(" ")[0] ?? ""}`}
        description="Every school on the platform at a glance. Counts come from the read-only reporting role."
        actions={
          canOnboard && (
            <Button asChild>
              <Link href="/schools/new">
                <Plus /> New school
              </Link>
            </Button>
          )
        }
      />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <OverviewSkeleton />
      ) : data.totals.schools === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title="No schools yet"
            description="Set up the first school: its details, plan, brand and first admin take a few minutes."
            action={
              canOnboard && (
                <Button asChild>
                  <Link href="/schools/new">
                    <Plus /> Set up a school
                  </Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Schools"
              value={number(data.totals.schools)}
              icon={Building2}
              hint={`${data.totals.byStatus.active} live, ${data.totals.byStatus.trial} in trial`}
            >
              <StatusBar byStatus={data.totals.byStatus} />
            </StatCard>
            <StatCard label="Students" value={number(data.totals.students)} icon={GraduationCap} tone="info" hint="In live, trial and suspended schools" />
            <StatCard
              label="Staff and parents"
              value={number(data.totals.staff + data.totals.parents)}
              icon={UsersRound}
              tone="success"
              hint={`${number(data.totals.staff)} staff, ${number(data.totals.parents)} parents`}
            />
            <StatCard
              label="Active in the last 7 days"
              value={number(data.totals.activeLast7Days)}
              icon={Activity}
              tone="warning"
              hint="People who used the admin panel or the app"
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle>Schools by size</CardTitle>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/schools">
                    All schools <ArrowRight />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-1 pt-0">
                {[...data.schools]
                  .filter((s) => s.status !== "archived")
                  .sort((a, b) => b.counts.students + b.counts.staff - (a.counts.students + a.counts.staff))
                  .slice(0, 6)
                  .map((s) => (
                    <SchoolLine key={s.id} school={s} max={Math.max(1, ...data.schools.map((x) => x.counts.students))} />
                  ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="size-4 text-primary-ink" /> Newest schools
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {data.schools.slice(0, 5).map((s) => (
                  <Link key={s.id} href={`/schools/${s.id}`} className="flex items-center gap-3 rounded-lg p-1.5 transition hover:bg-muted">
                    <span style={brandStyle(s.brand.color)}>
                      <SchoolMark name={s.name} logoUrl={s.brand.logoUrl} className="size-9" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{s.name}</div>
                      <div className="text-xs text-muted-foreground">Set up {timeAgo(s.createdAt)}</div>
                    </div>
                    <StatusBadge status={s.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function StatusBar({ byStatus }: { byStatus: Record<SchoolStatus, number> }) {
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-label="Schools by status">
      {(Object.keys(STATUS_BAR) as SchoolStatus[]).map((k) =>
        byStatus[k] ? (
          <div key={k} className={STATUS_BAR[k]} style={{ width: `${(byStatus[k] / total) * 100}%` }} title={`${SCHOOL_STATUS_LABEL[k]}: ${byStatus[k]}`} />
        ) : null,
      )}
    </div>
  );
}

function SchoolLine({ school: s, max }: { school: PlatformSchool; max: number }) {
  return (
    <Link
      href={`/schools/${s.id}`}
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg p-2 transition hover:bg-muted"
      style={brandStyle(s.brand.color)}
    >
      <SchoolMark name={s.name} logoUrl={s.brand.logoUrl} className="size-9" />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{s.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{s.code}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-[var(--brand,var(--primary))]" style={{ width: `${Math.max(2, (s.counts.students / max) * 100)}%` }} />
        </div>
      </div>
      <div className="text-right text-xs tabular-nums text-muted-foreground">
        <div className="text-sm font-semibold text-foreground">{number(s.counts.students)}</div>
        students
      </div>
    </Link>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[118px] rounded-xl" />
        ))}
      </div>
      <div className={cn("grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]")}>
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}
