import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { ensurePlans } from "@/server/core/platform/onboarding";
import { plans } from "@/server/core/platform/schema";
import { TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { PageHeader } from "@/components/ui/display";
import { NoAccess } from "@/components/common/states";
import { OnboardWizard } from "@/components/platform/onboard-wizard";

export const metadata = { title: "Onboard a school" };

export default async function NewSchoolPage() {
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.schools.manage")) return <NoAccess what="onboarding schools" back="/platform" />;
  const planRows = await withSystem(async (tx) => {
    await ensurePlans(tx);
    return tx.select().from(plans).orderBy(plans.sortOrder);
  }, ctx.user.id);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow="Stage 1 of onboarding" title="Onboard a new school" description="Five short steps. The principal then finishes setup from their own checklist." />
      <OnboardWizard
        plans={planRows.map((p) => ({ key: p.key, name: p.name, description: p.description, modules: p.modules }))}
        modules={TOGGLEABLE_MODULES.map((m) => ({ key: m.key, name: m.name, description: m.description, icon: m.icon }))}
      />
    </div>
  );
}
