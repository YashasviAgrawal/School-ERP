import { count } from "drizzle-orm";
import { Crown } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { ensurePlans } from "@/server/core/platform/onboarding";
import { plans, schools } from "@/server/core/platform/schema";
import { MODULES, TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NoAccess } from "@/components/common/states";
import { PlanModulesEditor } from "@/components/platform/console-forms";
import { ModuleIcon } from "@/components/rbac/module-icon";

export const metadata = { title: "Plans & modules" };

export default async function PlansPage() {
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.schools.view")) return <NoAccess what="plans" back="/platform" />;
  const { rows, counts } = await withSystem(async (tx) => {
    await ensurePlans(tx);
    return {
      rows: await tx.select().from(plans).orderBy(plans.sortOrder),
      counts: await tx.select({ planKey: schools.planKey, n: count() }).from(schools).groupBy(schools.planKey),
    };
  }, ctx.user.id);
  const canEdit = ctx.can("platform.plans.manage");
  const all = TOGGLEABLE_MODULES.map((m) => ({ key: m.key, name: m.name, icon: m.icon }));
  return (
    <div>
      <PageHeader title="Plans & modules" description="Each plan is a bundle of modules. Core modules are part of every plan; per-school add-ons are set on the school's page." />
      <div className="grid gap-4 lg:grid-cols-3">
        {rows.map((p) => (
          <Card key={p.id} className="p-5">
            <div className="mb-1 flex items-center gap-2">
              <h2 className="text-lg font-semibold">{p.name}</h2>
              {p.key === "premium" && <Crown className="size-4 text-warning" />}
              <Badge className="ml-auto">{counts.find((c) => c.planKey === p.key)?.n ?? 0} schools</Badge>
            </div>
            <p className="mb-4 text-sm text-muted-foreground">{p.description}</p>
            <PlanModulesEditor planKey={p.key} modules={p.modules} all={all} canEdit={canEdit} />
          </Card>
        ))}
      </div>
      <h2 className="mb-3 mt-8 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Always included</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {MODULES.filter((m) => m.core || m.comingSoon).map((m) => (
          <div key={m.key} className="flex gap-3 rounded-2xl border bg-card/60 p-4">
            <ModuleIcon name={m.icon} className="mt-0.5 size-4 text-primary" />
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold">
                {m.name} {m.comingSoon && <Badge tone="info">Coming soon</Badge>}
              </p>
              <p className="text-xs text-muted-foreground">{m.description}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
