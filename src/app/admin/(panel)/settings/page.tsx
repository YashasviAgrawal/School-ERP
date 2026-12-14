import { Building2, Image as ImageIcon, Layers, SlidersHorizontal } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getSettings } from "@/server/core/settings";
import { TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NoAccess } from "@/components/common/states";
import { SchoolProfileForm } from "@/components/common/school-profile-form";
import { LogoUploader, SettingsForm } from "@/components/admin/settings-forms";
import { ModuleIcon } from "@/components/rbac/module-icon";

export const metadata = { title: "School settings" };

function Section({ icon: Icon, title, text, children }: { icon: React.ComponentType<{ className?: string }>; title: string; text: string; children: React.ReactNode }) {
  return (
    <Card className="grid gap-6 p-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon className="size-4 text-primary" /> {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      </div>
      <div>{children}</div>
    </Card>
  );
}

export default async function SettingsPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("settings.manage")) return <NoAccess what="school settings" />;
  const settings = await withAdmin((tx) => getSettings(tx, ctx.school.id));
  const s = ctx.school;
  const enabled = [...ctx.perms.enabledModules];
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Settings" title="School settings" description="Your school's profile, branding and how the apps behave. Every change is written to the audit log." />
      <Section icon={ImageIcon} title="Logo" text="Your logo replaces the initials everywhere.">
        <LogoUploader logoUrl={s.logoUrl} name={s.shortName || s.name} color={s.brandColor} />
      </Section>
      <Section icon={Building2} title="School profile" text="Shown on report cards, certificates and to parents.">
        <SchoolProfileForm
          mode="admin"
          initial={{ name: s.name, shortName: s.shortName, board: s.board, addressLine: s.addressLine, city: s.city, state: s.state, pincode: s.pincode, phone: s.phone, email: s.email, website: s.website, timeZone: s.timeZone, brandColor: s.brandColor }}
        />
      </Section>
      <Section icon={SlidersHorizontal} title="Preferences" text="Sensible defaults are already set. Change only what your school does differently.">
        <SettingsForm
          modules={enabled}
          initial={{
            "attendance.teacherCanEditUntil": settings["attendance.teacherCanEditUntil"],
            "attendance.defaulterBelow": settings["attendance.defaulterBelow"],
            "calendar.weeklyOff": settings["calendar.weeklyOff"],
            "marks.testResultsPublishedBy": settings["marks.testResultsPublishedBy"],
            "marks.verifyStep": settings["marks.verifyStep"],
            "marks.reportCardTemplate": settings["marks.reportCardTemplate"],
            "privacy.hideGuardianContactsFromTeachers": settings["privacy.hideGuardianContactsFromTeachers"],
            "requests.reminderAfterHours": settings["requests.reminderAfterHours"],
            "diary.digestTime": settings["diary.digestTime"],
            "diary.seenAcknowledgement": settings["diary.seenAcknowledgement"],
            "family.leaverAccessDays": settings["family.leaverAccessDays"],
            "auth.studentLogin": settings["auth.studentLogin"],
            "auth.studentLoginFrom": settings["auth.studentLoginFrom"],
            "announcements.smsForUrgent": settings["announcements.smsForUrgent"],
            "rollover.rollNumberRule": settings["rollover.rollNumberRule"],
          }}
        />
      </Section>
      <Section icon={Layers} title="Modules" text={`Your ${s.planKey} plan. Contact VPS to add a module.`}>
        <div className="grid gap-2 sm:grid-cols-2">
          {TOGGLEABLE_MODULES.map((m) => {
            const on = ctx.perms.moduleEnabled(m.key);
            return (
              <div key={m.key} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
                <ModuleIcon name={m.icon} className={on ? "size-4 text-primary" : "size-4 text-muted-foreground"} />
                <span className={on ? "flex-1 text-sm font-medium" : "flex-1 text-sm text-muted-foreground"}>{m.name}</span>
                {on ? <Badge tone="success">On</Badge> : <Badge>Not in plan</Badge>}
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
