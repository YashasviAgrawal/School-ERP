import { BellRing, Briefcase, CalendarCheck, CalendarDays, Inbox, LayoutDashboard, Mail, Megaphone, NotebookPen, PenLine, Phone, UserPen } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { AccountActions } from "@/components/mobile/account-actions";
import { InstallAppRow } from "@/components/pwa/install-row";
import { LanguageSwitch } from "@/components/common/language-switch";
import { TourReplay } from "@/components/onboarding/tour";
import { AppLockRow } from "@/components/lock/pin-pad";
import { appLock } from "@/server/core/identity/pin";
import { LOCK_AFTER_SEC } from "@/server/core/identity/lock";
import { prettyMobile } from "@/lib/utils";

export default async function TeacherMore() {
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const lock = await appLock(ctx.user.id, ctx.claims.did);
  const M = t.teacher.more;
  return (
    <div>
      <MobilePageTitle title={t.more.title} />
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={56} />
        <div className="min-w-0">
          <div className="text-lg font-semibold">{ctx.user.name}</div>
          <div className="text-sm text-muted-foreground">
            {ctx.staff?.designation ?? "Teacher"} · {ctx.staff?.employeeNo}
          </div>
        </div>
      </div>
      <LanguageSwitch surface="teacher" initial={t.lang} className="mt-5" />
      <SectionTitle>{M.myWork}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {ctx.perms.moduleEnabled("attendance") && (
          <ListRow href="/teacher/attendance" icon={CalendarCheck} tone="bg-success-soft text-success" title={t.attendance.title} subtitle={M.attendanceHint} />
        )}
        {ctx.perms.moduleEnabled("diary") && (
          <ListRow href="/teacher/diary" icon={NotebookPen} tone="bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" title={t.diary.title} subtitle={M.diaryHint} />
        )}
        {ctx.perms.moduleEnabled("marks") && (
          <ListRow href="/teacher/marks" icon={PenLine} tone="bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" title={M.marks} subtitle={M.marksHint} />
        )}
        {ctx.perms.moduleEnabled("announcements") && (
          <ListRow href="/teacher/announcements" icon={Megaphone} tone="bg-warning-soft text-warning" title={t.notices.title} subtitle={M.noticesHint} />
        )}
        {ctx.perms.moduleEnabled("requests") && ctx.perms.has("requests.act") && (
          <ListRow href="/teacher/requests" icon={Inbox} tone="bg-primary/10 text-primary" title={M.requests} subtitle={M.requestsHint} />
        )}
        <ListRow href="/teacher/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title={t.calendar.title} subtitle={t.more.calendarHint} />
      </div>
      <SectionTitle>{M.contact}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow href="/teacher/profile" icon={UserPen} tone="bg-primary/10 text-primary" title={M.editProfile} subtitle={M.editProfileHint} />
        <ListRow icon={Phone} title={ctx.user.mobile ? `+91 ${prettyMobile(ctx.user.mobile)}` : M.noMobile} subtitle={M.mobile} />
        <ListRow icon={Mail} title={ctx.user.email ?? M.noEmail} subtitle={M.email} />
        <ListRow icon={Briefcase} title={ctx.school.name} subtitle={M.school} />
      </div>
      <SectionTitle>{t.more.settings}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <AppLockRow surface="teacher" on={lock.on} fingerprint={lock.fingerprint} minutes={LOCK_AFTER_SEC / 60} />
        <ListRow href="/teacher/notifications/settings" icon={BellRing} tone="bg-info-soft text-info" title={t.more.notificationSettings} subtitle={M.notificationsHint} />
        <InstallAppRow />
        <TourReplay app="teacher" />
      </div>
      {ctx.perms.canUseAdminPanel() && (
        <>
          <SectionTitle>{M.schoolWork}</SectionTitle>
          <div className="rounded-2xl border bg-card px-3 shadow-soft">
            <ListRow
              href={`/admin/login?school=${ctx.school.code}`}
              icon={LayoutDashboard}
              tone="bg-primary/10 text-primary"
              title={M.adminPanel}
              subtitle={M.adminPanelHint}
            />
          </div>
        </>
      )}
      <SectionTitle>{t.more.account}</SectionTitle>
      <AccountActions surface="teacher" />
    </div>
  );
}
