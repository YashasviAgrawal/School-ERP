import Link from "next/link";
import { ArrowLeft, CalendarRange } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audienceChoices, canAnnounce } from "@/server/modules/announcements/service";
import { getSetting } from "@/server/core/settings";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { AnnouncementComposer } from "@/components/announcements/composer";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "New notice" };

export default async function NewAnnouncement({ searchParams }: { searchParams: Promise<{ section?: string; class?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("announcements")) return <ModuleOff name="Announcements" />;
  if (!canAnnounce(ctx.perms)) return <NoAccess what="announcements" back="/admin/announcements" />;
  const session = ctx.currentSession ?? ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const [choices, sms] = await withAdmin((tx) =>
    Promise.all([audienceChoices(tx, { schoolId: ctx.school.id, sessionId: session.id, perms: ctx.perms }), getSetting(tx, ctx.school.id, "announcements.smsForUrgent")]),
  );
  const role = [...ctx.roles].sort((a, b) => Number(/principal/i.test(b.name)) - Number(/principal/i.test(a.name)))[0]?.name ?? "School office";
  const preset = isUuid(sp.section) ? { kind: "section" as const, ids: [sp.section] } : isUuid(sp.class) ? { kind: "class" as const, ids: [sp.class] } : undefined;

  return (
    <div>
      <Link href="/admin/announcements" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Announcements
      </Link>
      <PageHeader title="New notice" description="Pick who it's for, write it once, and see it as parents will before it goes." />
      <AnnouncementComposer
        surface="admin"
        choices={choices}
        timeZone={ctx.school.timeZone}
        today={todayISO(ctx.school.timeZone)}
        sender={{ name: ctx.user.name, label: role }}
        preset={preset}
        smsForUrgent={sms}
        backHref="/admin/announcements"
      />
    </div>
  );
}
