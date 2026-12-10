import Link from "next/link";
import { notFound } from "next/navigation";
import { AppWindow, ArrowLeft, CheckCircle2, Circle, ExternalLink, FileArchive, GraduationCap, History, LifeBuoy, Mail, Phone, Trash2, TriangleAlert, UserCog, Users } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { schoolDetail } from "@/server/core/platform/console";
import { listExports } from "@/server/core/data/export";
import { ExportList } from "@/components/data/export-list";
import { exportItems } from "@/components/data/export-items";
import { AppError } from "@/server/core/http/errors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatCard } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { SCHOOL_STATUS, SchoolBadge } from "@/components/platform/school-mark";
import { DeletionControls, EditProfileButton, ExportDataButton, ModuleSwitches, PlanControl, ResetPasswordButton, StatusButton } from "@/components/platform/school-controls";
import { fmtDate, fmtRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "School" };

export default async function SchoolDetailPage({ params }: { params: Promise<{ schoolId: string }> }) {
  const { schoolId } = await params;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.schools.view")) return <NoAccess what="schools" back="/platform" />;
  const d = await withSystem(async (tx) => {
    try {
      const detail = await schoolDetail(tx, schoolId);
      return { ...detail, exports: exportItems(await listExports(tx, schoolId, 5)) };
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      throw e;
    }
  }, ctx.user.id);
  if (!d) notFound();
  const { school, checklist } = d;
  const manage = ctx.can("platform.schools.manage");
  const plan = d.plans.find((p) => p.key === school.planKey);

  return (
    <div>
      <Link href="/platform/schools" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> All schools
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <SchoolBadge name={school.shortName || school.name} color={school.brandColor} logoUrl={school.logoUrl} size={60} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{school.name}</h1>
            <Badge tone={SCHOOL_STATUS[school.status].tone}>{SCHOOL_STATUS[school.status].label}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="font-mono">{school.code}</span> · {school.board} · {[school.city, school.state].filter(Boolean).join(", ") || "No address"} · since {fmtDate(school.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ctx.can("platform.support_access") && (
            <Button asChild variant="outline">
              <Link href={`/platform/support?school=${school.id}`}>
                <LifeBuoy /> Support access
              </Link>
            </Button>
          )}
          {manage && (
            <EditProfileButton
              schoolId={school.id}
              initial={{
                name: school.name,
                shortName: school.shortName,
                board: school.board,
                addressLine: school.addressLine,
                city: school.city,
                state: school.state,
                pincode: school.pincode,
                phone: school.phone,
                email: school.email,
                website: school.website,
                timeZone: school.timeZone,
                brandColor: school.brandColor,
              }}
            />
          )}
          {manage && <StatusButton schoolId={school.id} name={school.shortName || school.name} status={school.status} />}
          {manage && <ExportDataButton schoolId={school.id} name={school.shortName || school.name} />}
        </div>
      </div>

      {school.deletionDueAt && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft px-5 py-4 text-danger" data-testid="deletion-banner">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" />
          <div className="text-sm">
            <p className="font-semibold">All of this school&apos;s data will be deleted on {fmtDate(school.deletionDueAt, "long")}.</p>
            <p className="mt-0.5 opacity-90">
              Scheduled by {school.deletionRequestedBy} · “{school.deletionReason}”. It can be cancelled until then, under Delete school data.
            </p>
          </div>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Active students" value={d.counts.students.toLocaleString("en-IN")} icon={GraduationCap} tone="primary" />
        <StatCard label="Staff" value={d.counts.staff} icon={UserCog} tone="info" />
        <StatCard label="Parents with access" value={d.counts.parents.toLocaleString("en-IN")} icon={Users} tone="success" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <header className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="font-semibold">Setup checklist</h2>
                <p className="text-xs text-muted-foreground">
                  {school.status === "onboarding" ? "Stage 2 — the school completes these steps, then goes live." : school.goLiveAt ? `Went live ${fmtDate(school.goLiveAt)}` : "Live"}
                </p>
              </div>
              <span className="text-sm font-semibold tabular-nums">
                {checklist.requiredDone}/{checklist.requiredTotal}
              </span>
            </header>
            <div className="px-5 pt-4">
              <Progress value={(checklist.requiredDone / checklist.requiredTotal) * 100} />
            </div>
            <ul className="grid gap-x-6 px-5 py-3 sm:grid-cols-2">
              {checklist.steps.map((s) => (
                <li key={s.key} className="flex items-start gap-2.5 py-2">
                  {s.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/50" />}
                  <div className="min-w-0">
                    <p className={cn("text-sm", s.done ? "text-foreground" : "text-muted-foreground")}>
                      {s.title}
                      {!s.required && <span className="ml-1 text-xs text-muted-foreground">(optional)</span>}
                    </p>
                    {s.detail && <p className="text-xs text-muted-foreground">{s.detail}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="overflow-hidden">
            <header className="border-b px-5 py-4">
              <h2 className="font-semibold">Modules</h2>
              <p className="text-xs text-muted-foreground">Switch modules on or off for this school. Core modules (students, staff, academics) are always on.</p>
            </header>
            <ModuleSwitches schoolId={school.id} modules={d.modules} planModules={plan?.modules ?? []} canManage={manage} />
          </Card>

          {manage && (
            <Card className="overflow-hidden">
              <header className="border-b px-5 py-4">
                <h2 className="flex items-center gap-2 font-semibold">
                  <FileArchive className="size-4 text-muted-foreground" /> School data
                </h2>
                <p className="text-xs text-muted-foreground">Full exports made for this school, by the school or by VPS. Each is in the school&apos;s audit log.</p>
              </header>
              <div className="p-5">
                <ExportList items={d.exports} downloadBase={`/platform/schools/${school.id}/exports/`} timeZone={school.timeZone} />
              </div>
            </Card>
          )}

          <Card className="overflow-hidden">
            <header className="flex items-center gap-2 border-b px-5 py-4">
              <History className="size-4 text-muted-foreground" />
              <h2 className="font-semibold">Recent activity</h2>
            </header>
            {d.recent.length ? (
              <ul className="divide-y">
                {d.recent.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{a.summary ?? a.action}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.actorName ?? "System"} · <span className="font-mono">{a.action}</span>
                        {a.reason && <> · “{a.reason}”</>}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{fmtRelative(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-muted-foreground">No activity yet.</p>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Plan</h2>
            {manage ? <PlanControl schoolId={school.id} planKey={school.planKey} plans={d.plans.map((p) => ({ key: p.key, name: p.name, modules: p.modules }))} /> : <p className="text-sm">{plan?.name}</p>}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Principal</h2>
            {d.principals.length ? (
              <ul className="space-y-3">
                {d.principals.map((p) => (
                  <li key={p.userId}>
                    <p className="text-sm font-medium">{p.name}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Mail className="size-3" /> {p.email ?? "—"}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Phone className="size-3" /> {p.mobile ?? "—"} · {p.lastLoginAt ? `last seen ${fmtRelative(p.lastLoginAt)}` : "never signed in"}
                    </p>
                    {manage && (
                      <div className="-ml-2 mt-1">
                        <ResetPasswordButton schoolId={school.id} userId={p.userId} name={p.name} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No principal yet.</p>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <AppWindow className="size-4 text-muted-foreground" /> Apps
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Admin panel</dt>
                <dd className="flex items-center gap-1.5">
                  <Link href={`/admin/login?school=${school.code}`} className="font-medium text-primary hover:underline" target="_blank">
                    {school.subdomain}.vps.school
                  </Link>
                  <ExternalLink className="size-3 text-muted-foreground" />
                </dd>
              </div>
              {d.clients.map((c) => (
                <div key={c.id}>
                  <dt className="text-xs text-muted-foreground">Branded parent app</dt>
                  <dd className="flex items-center gap-1.5">
                    <Link href={`/family/login?school=${school.code}`} target="_blank" className="font-medium text-primary hover:underline">
                      {c.name}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
                  </dd>
                </div>
              ))}
              <div>
                <dt className="text-xs text-muted-foreground">Common apps</dt>
                <dd>VPS Parent · VPS Teacher</dd>
              </div>
            </dl>
          </Card>
          {(ctx.can("platform.schools.delete") || school.deletionDueAt) && (
            <Card className="border-danger/30 p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-danger">
                <Trash2 className="size-4" /> Delete school data
              </h2>
              <DeletionControls
                schoolId={school.id}
                name={school.shortName || school.name}
                code={school.code}
                status={school.status}
                dueAt={school.deletionDueAt?.toISOString() ?? null}
                canDelete={ctx.can("platform.schools.delete")}
              />
            </Card>
          )}
          {d.grants.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <LifeBuoy className="size-4 text-muted-foreground" /> Support access
              </h2>
              <ul className="space-y-2 text-xs">
                {d.grants.map((g) => (
                  <li key={g.id}>
                    <p className="font-medium text-foreground">{g.userName}</p>
                    <p className="text-muted-foreground">
                      {fmtRelative(g.createdAt)} · “{g.reason}”
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
