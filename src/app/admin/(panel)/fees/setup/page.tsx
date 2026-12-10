import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getSetting } from "@/server/core/settings";
import { secretsReady } from "@/server/core/secrets";
import { listConcessions, listHeads } from "@/server/modules/fees/setup";
import { getGateway, testGatewayAllowed } from "@/server/modules/fees/gateway";
import { PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ConcessionsCard, HeadsCard, OnlineCard, SettingsCard } from "@/components/fees/setup-forms";

export const metadata = { title: "Fee setup" };

export default async function FeeSetupPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.manage")) return <NoAccess what="fee setup" />;
  const canManage = ctx.perms.has("fees.manage");
  const data = await withAdmin(async (tx) => {
    const [heads, concessions, receiptPrefix, lateFine, reminderDaysBefore, overdueReminder, gateway] = await Promise.all([
      listHeads(tx, ctx.school.id, { withArchived: true }),
      listConcessions(tx, ctx.school.id, ctx.session?.id ?? null),
      getSetting(tx, ctx.school.id, "fees.receiptPrefix"),
      getSetting(tx, ctx.school.id, "fees.lateFine"),
      getSetting(tx, ctx.school.id, "fees.reminderDaysBefore"),
      getSetting(tx, ctx.school.id, "fees.overdueReminder"),
      getGateway(tx, ctx.school.id),
    ]);
    return { heads, concessions, settings: { receiptPrefix, lateFine, reminderDaysBefore, overdueReminder }, gateway };
  });
  const heads = data.heads.map((h) => ({ id: h.id, name: h.name, kind: h.kind, applies: h.applies, archived: !!h.archivedAt }));
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

  return (
    <div>
      <PageHeader eyebrow="Fees" title="Fee setup" description="Fee heads, concessions, late fines, reminders and online payment. These apply across every session." />
      <div className="grid gap-5 xl:grid-cols-2">
        <HeadsCard heads={heads} canManage={canManage} />
        <ConcessionsCard concessions={data.concessions.map((c) => ({ id: c.id, name: c.name, mode: c.mode, value: c.value, headIds: c.headIds, students: c.students, archived: !!c.archivedAt }))} heads={heads} canManage={canManage} />
        <div className="xl:col-span-2">
          <SettingsCard initial={data.settings} schoolCode={ctx.school.code} sessionName={ctx.session?.name ?? "2026-27"} canManage={canManage} />
        </div>
        <div className="xl:col-span-2">
          <OnlineCard
            gateway={data.gateway ? { ...data.gateway, updatedAt: data.gateway.updatedAt.toISOString() } : null}
            webhookUrl={`${base}/api/payments/v1/razorpay/${ctx.school.id}`}
            testAllowed={testGatewayAllowed()}
            secretsReady={secretsReady()}
            canManage={canManage}
            timeZone={ctx.school.timeZone}
          />
        </div>
      </div>
    </div>
  );
}
