import { BellRing, CalendarCheck, CalendarClock, CalendarDays, Inbox, Info, Megaphone, Phone, School, ShieldCheck, UserRound, Wallet } from "lucide-react";
import { getFamilyContext, yearPicker, type FamilyContext } from "@/server/context/family";
import { YearRow } from "@/components/family/years";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { AccountActions } from "@/components/mobile/account-actions";
import { InstallAppRow } from "@/components/pwa/install-row";
import { LanguageSwitch } from "@/components/common/language-switch";
import { TourReplay } from "@/components/onboarding/tour";
import { AppLockRow } from "@/components/lock/pin-pad";
import { appLock } from "@/server/core/identity/pin";
import { LOCK_AFTER_SEC } from "@/server/core/identity/lock";

export default async function FamilyMore() {
  const ctx = await getFamilyContext();
  if (ctx.student) return <StudentMore ctx={ctx} />;
  const t = ctx.t;
  const lock = await appLock(ctx.user.id, ctx.claims.did);
  return (
    <div>
      <MobilePageTitle title={t.more.title} />
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={56} />
        <div>
          <div className="text-lg font-semibold">{ctx.user.name}</div>
          <div className="text-sm text-muted-foreground">+91 {ctx.user.mobile}</div>
        </div>
      </div>
      <LanguageSwitch surface="family" initial={t.lang} className="mt-5" />
      <SectionTitle>{t.more.children}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {ctx.children.map((c) => (
          <ListRow
            key={c.id}
            href={`/family/child/${c.id}`}
            icon={UserRound}
            title={c.name}
            subtitle={`${c.classLabel ? t.common.classLabel(c.classLabel) : t.common.notEnrolled} · ${c.school.name}`}
          />
        ))}
      </div>
      <SectionTitle>{t.more.schoolOf(ctx.child.firstName)}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <YearRow {...yearPicker(ctx.child)} />
        {ctx.child.modules.includes("attendance") && (
          <ListRow href="/family/attendance" icon={CalendarCheck} tone="bg-success-soft text-success" title={t.attendance.title} subtitle={t.more.attendanceHint} />
        )}
        {ctx.child.modules.includes("timetable") && (
          <ListRow href="/family/timetable" icon={CalendarClock} tone="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" title={t.timetable.title} subtitle={t.more.timetableHint} />
        )}
        {ctx.child.modules.includes("announcements") && (
          <ListRow href="/family/notices" icon={Megaphone} tone="bg-warning-soft text-warning" title={t.notices.title} subtitle={t.more.noticesHint} />
        )}
        {ctx.child.modules.includes("requests") && (
          <ListRow href="/family/requests" icon={Inbox} tone="bg-primary/10 text-primary" title={t.requests.title} subtitle={t.more.requestsHint} />
        )}
        {ctx.child.modules.includes("fees") && <ListRow href="/family/fees" icon={Wallet} tone="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" title={t.fees.title} subtitle={t.fees.moreHint} />}
        <ListRow href="/family/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title={t.calendar.title} subtitle={t.more.calendarHint} />
      </div>
      <SectionTitle>{t.more.help}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <InstallAppRow />
        <TourReplay app="family" kids={ctx.children.map((c) => ({ id: c.id, firstName: c.firstName, photoUrl: c.photoUrl }))} />
        <ListRow icon={School} title={t.more.wrongDetails} subtitle={t.more.wrongDetailsHint} href="/family/requests" />
        <ListRow icon={Phone} title={t.more.contactOffice} subtitle={ctx.child.school.name} />
      </div>
      <SectionTitle>{t.more.settings}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <AppLockRow surface="family" on={lock.on} fingerprint={lock.fingerprint} minutes={LOCK_AFTER_SEC / 60} />
        <ListRow href="/family/notifications/settings" icon={BellRing} tone="bg-info-soft text-info" title={t.more.notificationSettings} subtitle={t.more.notificationSettingsHint} />
        <ListRow href="/family/privacy" icon={ShieldCheck} tone="bg-success-soft text-success" title={t.more.privacy} subtitle={t.more.privacyHint} />
      </div>
      <SectionTitle>{t.more.account}</SectionTitle>
      <AccountActions surface="family" />
    </div>
  );
}

/** More for a student's own login: their school's pages, language and sign-out; nothing a parent manages. */
function StudentMore({ ctx }: { ctx: FamilyContext }) {
  const t = ctx.t;
  const c = ctx.child;
  return (
    <div>
      <MobilePageTitle title={t.more.title} />
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Avatar name={c.name} src={c.photoUrl} size={56} />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{c.name}</div>
          <div className="truncate text-sm text-muted-foreground">
            {[c.classLabel ? t.common.classLabel(c.classLabel) : t.common.notEnrolled, t.studentLogin.admissionNo(c.admissionNo)].join(" · ")}
          </div>
        </div>
      </div>
      <p className="mt-3 flex items-start gap-2 rounded-2xl bg-muted/70 px-4 py-3 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        {t.studentLogin.readOnly}
      </p>
      <LanguageSwitch surface="family" initial={t.lang} className="mt-5" />
      <SectionTitle>{t.studentLogin.mySchool}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <YearRow {...yearPicker(c)} />
        {c.modules.includes("attendance") && (
          <ListRow href="/family/attendance" icon={CalendarCheck} tone="bg-success-soft text-success" title={t.attendance.title} subtitle={t.more.attendanceHint} />
        )}
        <ListRow href="/family/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title={t.calendar.title} subtitle={t.more.calendarHint} />
        <ListRow href={`/family/child/${c.id}`} icon={UserRound} title={t.child.details} subtitle={c.school.name} />
      </div>
      <SectionTitle>{t.more.help}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <InstallAppRow />
        <ListRow icon={Phone} title={t.more.contactOffice} subtitle={c.school.name} />
      </div>
      <SectionTitle>{t.more.account}</SectionTitle>
      <AccountActions surface="family" />
    </div>
  );
}
