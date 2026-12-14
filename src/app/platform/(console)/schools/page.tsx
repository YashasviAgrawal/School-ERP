import Link from "next/link";
import { Building2, PlusCircle } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { listSchools } from "@/server/core/platform/console";
import { EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { SCHOOL_STATUS, SchoolBadge } from "@/components/platform/school-mark";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Schools" };

export default async function SchoolsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q = "", status = "" } = await searchParams;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.schools.view")) return <NoAccess what="schools" back="/platform" />;
  const [all, rows] = await withSystem(async (tx) => [await listSchools(tx), await listSchools(tx, { q, status })] as const, ctx.user.id);
  const count = (s: string) => all.filter((x) => !s || x.status === s).length;
  const chip = (value: string, label: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (value) params.set("status", value);
    return (
      <Link
        key={value || "all"}
        href={`/platform/schools${params.size ? `?${params}` : ""}`}
        className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition hover:bg-muted", status === value && "border-primary/40 bg-primary/10 text-primary")}
      >
        {label} <span className="tabular-nums text-muted-foreground">{count(value)}</span>
      </Link>
    );
  };

  return (
    <div>
      <PageHeader
        title="Schools"
        description="Every school on the platform. Each school's data is kept strictly apart."
        actions={
          ctx.can("platform.schools.manage") && (
            <Button asChild>
              <Link href="/platform/schools/new">
                <PlusCircle /> Onboard a school
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <UrlSearch placeholder="Search name, code or city" />
        <div className="flex flex-wrap gap-1.5">
          {chip("", "All")}
          {chip("active", "Live")}
          {chip("onboarding", "Onboarding")}
          {chip("suspended", "Suspended")}
        </div>
      </div>
      {rows.length ? (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          <Table>
            <THead>
              <TR>
                <TH>School</TH>
                <TH>Plan</TH>
                <TH>Status</TH>
                <TH className="text-right">Students</TH>
                <TH className="text-right">Staff</TH>
                <TH>Since</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((s) => (
                <TR key={s.id} className="group">
                  <TD>
                    <Link href={`/platform/schools/${s.id}`} className="flex items-center gap-3">
                      <SchoolBadge name={s.shortName || s.name} color={s.brandColor} logoUrl={s.logoUrl} size={38} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium group-hover:underline">{s.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          <span className="font-mono">{s.code}</span>
                          {s.city ? ` · ${s.city}` : ""} · {s.board}
                        </span>
                      </span>
                    </Link>
                  </TD>
                  <TD className="capitalize">{s.planKey}</TD>
                  <TD>
                    <Badge tone={SCHOOL_STATUS[s.status].tone}>{SCHOOL_STATUS[s.status].label}</Badge>
                    {s.deletionDueAt && <Badge tone="danger" className="ml-1.5">Deleting {fmtDate(s.deletionDueAt, "dayMonth")}</Badge>}
                    {s.setup && (
                      <div className="mt-1.5 flex w-32 items-center gap-2">
                        <Progress value={(s.setup.done / s.setup.total) * 100} className="h-1.5" />
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {s.setup.done}/{s.setup.total}
                        </span>
                      </div>
                    )}
                  </TD>
                  <TD className="text-right tabular-nums">{s.students.toLocaleString("en-IN")}</TD>
                  <TD className="text-right tabular-nums">{s.staff}</TD>
                  <TD className="text-muted-foreground">{fmtDate(s.createdAt, "medium")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : (
        <div className="rounded-2xl border bg-card">
          <EmptyState icon={Building2} title="No schools match" description="Try another search or status." />
        </div>
      )}
    </div>
  );
}
