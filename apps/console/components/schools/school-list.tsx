"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Plus, Search } from "lucide-react";
import { SCHOOL_STATUS_LABEL, type PlatformSchool, type SchoolStatus } from "@erp/contracts";
import { Button, Card, EmptyState, Input, PageHeader, TBody, TD, TH, THead, TR, Table, brandStyle, cn } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { formatDate, timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { StatusBadge, number } from "../bits";
import { ErrorState, ListSkeleton } from "../page-state";

const FILTERS: (SchoolStatus | "all")[] = ["all", "active", "trial", "suspended", "archived"];

export function SchoolList() {
  const router = useRouter();
  const { is } = useSession();
  const [q, setQ] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [status, setStatus] = React.useState<SchoolStatus | "all">("all");

  // search as you type, after a short pause
  React.useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const { data, error, reload, loading } = useApi<PlatformSchool[]>("/platform/schools", {
    q: term || undefined,
    status: status === "all" ? undefined : status,
  });

  return (
    <div>
      <PageHeader
        eyebrow="Schools"
        title="Schools"
        description="Every school on the platform. Open one to change its plan, brand and status, help its admins, or export its data."
        actions={
          is("super_admin", "onboarding") && (
            <Button asChild>
              <Link href="/schools/new">
                <Plus /> New school
              </Link>
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, code or address" className="pl-9" aria-label="Search schools" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Status">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={status === f}
              onClick={() => setStatus(f)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition",
                status === f ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {f === "all" ? "All" : SCHOOL_STATUS_LABEL[f]}
            </button>
          ))}
        </div>
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title={term || status !== "all" ? "No schools match" : "No schools yet"}
            description={term || status !== "all" ? "Try another name or status." : "Set up the first school to see it here."}
          />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden transition-opacity", loading && "opacity-60")}>
          <Table>
            <THead>
              <TR>
                <TH>School</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">Plan</TH>
                <TH className="text-right">Students</TH>
                <TH className="hidden text-right lg:table-cell">Staff</TH>
                <TH className="hidden text-right lg:table-cell">Active, 7 days</TH>
                <TH className="hidden xl:table-cell">Set up</TH>
              </TR>
            </THead>
            <TBody>
              {data.map((s) => (
                <TR key={s.id} className="cursor-pointer" onClick={() => router.push(`/schools/${s.id}`)}>
                  <TD>
                    <div className="flex items-center gap-3" style={brandStyle(s.brand.color)}>
                      <SchoolMark name={s.name} logoUrl={s.brand.logoUrl} className="size-9" />
                      <div className="min-w-0">
                        <Link href={`/schools/${s.id}`} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                          {s.name}
                        </Link>
                        <div className="truncate text-xs text-muted-foreground">
                          {s.code} · {s.address?.city ?? s.slug}
                        </div>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <StatusBadge status={s.status} />
                  </TD>
                  <TD className="hidden md:table-cell">
                    {s.plan?.name ?? <span className="text-muted-foreground">No plan</span>}
                    {s.customModules && <span className="ml-1.5 text-xs text-muted-foreground">(custom features)</span>}
                  </TD>
                  <TD className="text-right tabular-nums">{number(s.counts.students)}</TD>
                  <TD className="hidden text-right tabular-nums lg:table-cell">{number(s.counts.staff)}</TD>
                  <TD className="hidden text-right tabular-nums lg:table-cell">{number(s.counts.activeLast7Days)}</TD>
                  <TD className="hidden text-muted-foreground xl:table-cell" title={formatDate(s.createdAt)}>
                    {timeAgo(s.createdAt)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
