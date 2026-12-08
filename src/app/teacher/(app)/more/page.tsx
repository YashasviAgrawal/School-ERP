import { Briefcase, LayoutDashboard, Mail, Phone } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { AccountActions } from "@/components/mobile/account-actions";

export default async function TeacherMore() {
  const ctx = await getTeacherContext();
  return (
    <div>
      <MobilePageTitle title="More" />
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={56} />
        <div className="min-w-0">
          <div className="text-lg font-semibold">{ctx.user.name}</div>
          <div className="text-sm text-muted-foreground">
            {ctx.staff?.designation ?? "Teacher"} · {ctx.staff?.employeeNo}
          </div>
        </div>
      </div>
      <SectionTitle>Contact</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow icon={Phone} title={ctx.user.mobile ? `+91 ${ctx.user.mobile}` : "No mobile"} subtitle="Mobile" />
        <ListRow icon={Mail} title={ctx.user.email ?? "No email"} subtitle="Email" />
        <ListRow icon={Briefcase} title={ctx.school.name} subtitle="School" />
      </div>
      {ctx.perms.canUseAdminPanel() && (
        <>
          <SectionTitle>School work</SectionTitle>
          <div className="rounded-2xl border bg-card px-3 shadow-soft">
            <ListRow
              href={`/admin/login?school=${ctx.school.code}`}
              icon={LayoutDashboard}
              tone="bg-primary/10 text-primary"
              title="Open the admin panel"
              subtitle="Your role includes school-wide work — best on a computer"
            />
          </div>
        </>
      )}
      <SectionTitle>Account</SectionTitle>
      <AccountActions surface="teacher" />
    </div>
  );
}
