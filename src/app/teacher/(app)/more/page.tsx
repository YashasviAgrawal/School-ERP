import { BellRing, Briefcase, CalendarCheck, CalendarDays, Inbox, LayoutDashboard, Mail, Megaphone, NotebookPen, PenLine, Phone, UserPen } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { AccountActions } from "@/components/mobile/account-actions";
import { prettyMobile } from "@/lib/utils";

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
      <SectionTitle>My work</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {ctx.perms.moduleEnabled("attendance") && (
          <ListRow href="/teacher/attendance" icon={CalendarCheck} tone="bg-success-soft text-success" title="Attendance" subtitle="Mark your class and see each month" />
        )}
        {ctx.perms.moduleEnabled("diary") && (
          <ListRow href="/teacher/diary" icon={NotebookPen} tone="bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" title="Diary" subtitle="Homework and notes you've posted" />
        )}
        {ctx.perms.moduleEnabled("marks") && (
          <ListRow href="/teacher/marks" icon={PenLine} tone="bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" title="Marks" subtitle="Class tests and exam papers" />
        )}
        {ctx.perms.moduleEnabled("announcements") && (
          <ListRow href="/teacher/announcements" icon={Megaphone} tone="bg-warning-soft text-warning" title="Notices" subtitle="From the school, and ones you send to parents" />
        )}
        {ctx.perms.moduleEnabled("requests") && ctx.perms.has("requests.act") && (
          <ListRow href="/teacher/requests" icon={Inbox} tone="bg-primary/10 text-primary" title="Parent requests" subtitle="Leave, meetings and questions from your class" />
        )}
        <ListRow href="/teacher/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title="School calendar" subtitle="Holidays, events, PTMs and exams" />
      </div>
      <SectionTitle>Contact</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow href="/teacher/notifications/settings" icon={BellRing} tone="bg-info-soft text-info" title="Notification settings" subtitle="Alerts on this phone, English or Hindi" />
        <ListRow href="/teacher/profile" icon={UserPen} tone="bg-primary/10 text-primary" title="Edit my profile" subtitle="Name, email, mobile number" />
        <ListRow icon={Phone} title={ctx.user.mobile ? `+91 ${prettyMobile(ctx.user.mobile)}` : "No mobile"} subtitle="Mobile" />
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
