import Link from "next/link";
import { Activity, ArrowRight, Building2, CheckCircle2, Clock, GraduationCap, LifeBuoy, PlusCircle, UserCog, Users } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { listSchools, platformOverview } from "@/server/core/platform/console";
import { PageHeader, StatCard } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/misc";
import { SchoolBadge } from "@/components/platform/school-mark";
import { greeting, fmtRelative } from "@/lib/dates";
import { firstName } from "@/lib/utils";

export default async function PlatformHome() {
  const ctx = await getPlatformContext();
  const { o, onboarding } = await withSystem(async (tx) => ({ o: await platformOverview(tx), onboarding: await listSchools(tx, { status: "onboarding" }) }), ctx.user.id);
  const maxUsage = Math.max(1, o.schools.total);
  return (
    <>
      <PageHeader
        eyebrow="Platform console"
        title={`${greeting()}, ${firstName(ctx.user.name)}`}
        description="Every school on VPS, at a glance."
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
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Schools" value={o.schools.total} icon={Building2} hint={`${o.schools.active} live · ${o.schools.onboarding} onboarding${o.schools.suspended ? ` · ${o.schools.suspended} suspended` : ""}`} />
        <StatCard label="Active students" value={o.students.toLocaleString("en-IN")} icon={GraduationCap} tone="primary" />
        <StatCard label="Staff · Parents" value={`${o.staff} · ${o.parents.toLocaleString("en-IN")}`} icon={Users} tone="info" />
        <StatCard label="Signed in this week" value={o.activeUsers7d.toLocaleString("en-IN")} icon={Activity} tone="success" hint={o.activeSupport ? `${o.activeSupport} support session open` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <header className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="font-semibold">Onboarding</h2>
                <p className="text-xs text-muted-foreground">Schools still working through their setup checklist.</p>
              </div>
              <Clock className="size-4 text-muted-foreground" />
            </header>
            {onboarding.length ? (
              <ul className="divide-y">
                {onboarding.map((s) => (
                  <li key={s.id}>
                    <Link href={`/platform/schools/${s.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-muted/50">
                      <SchoolBadge name={s.shortName || s.name} color={s.brandColor} logoUrl={s.logoUrl} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{s.name}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <Progress value={s.setup ? (s.setup.done / s.setup.total) * 100 : 0} className="h-1.5 max-w-48" />
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {s.setup?.done ?? 0}/{s.setup?.total ?? 0} steps
                          </span>
                        </div>
                      </div>
                      <ArrowRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 text-success" /> Every school is live.
              </p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold">Module usage</h2>
            <p className="mb-4 text-xs text-muted-foreground">How many schools have each module switched on.</p>
            <ul className="space-y-3">
              {o.moduleUsage.map((m) => (
                <li key={m.key} className="grid grid-cols-[140px_minmax(0,1fr)_40px] items-center gap-3 text-sm">
                  <span className="truncate">{m.name}</span>
                  <Progress value={(m.schools / maxUsage) * 100} className="h-2" />
                  <span className="text-right tabular-nums text-muted-foreground">{m.schools}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <Card className="overflow-hidden self-start">
          <header className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="font-semibold">Recent activity</h2>
            {ctx.can("platform.audit.view") && (
              <Link href="/platform/audit" className="text-xs font-medium text-primary hover:underline">
                Audit log →
              </Link>
            )}
          </header>
          {o.recent.length ? (
            <ul className="divide-y">
              {o.recent.map((r) => (
                <li key={r.id} className="flex gap-3 px-5 py-3">
                  <span className="mt-1 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted">
                    {r.action.startsWith("support") ? <LifeBuoy className="size-3" /> : r.action.startsWith("school") ? <Building2 className="size-3" /> : <UserCog className="size-3" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm">{r.summary ?? r.action}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.school ?? r.schoolName ?? "Platform"} · {r.actorName ?? "System"} · {fmtRelative(r.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted-foreground">Nothing yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}
