import { CalendarCheck, CalendarClock, CalendarDays, Phone, School, UserRound } from "lucide-react";
import { getFamilyContext } from "@/server/context/family";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { AccountActions } from "@/components/mobile/account-actions";

export default async function FamilyMore() {
  const ctx = await getFamilyContext();
  return (
    <div>
      <MobilePageTitle title="More" />
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft">
        <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={56} />
        <div>
          <div className="text-lg font-semibold">{ctx.user.name}</div>
          <div className="text-sm text-muted-foreground">+91 {ctx.user.mobile}</div>
        </div>
      </div>
      <SectionTitle>My children</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {ctx.children.map((c) => (
          <ListRow
            key={c.id}
            href={`/family/child/${c.id}`}
            icon={UserRound}
            title={c.name}
            subtitle={`${c.classLabel ? `Class ${c.classLabel}` : "Not enrolled"} · ${c.school.name}`}
          />
        ))}
      </div>
      <SectionTitle>{ctx.child.firstName}&apos;s school</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {ctx.child.modules.includes("attendance") && (
          <ListRow href="/family/attendance" icon={CalendarCheck} tone="bg-success-soft text-success" title="Attendance" subtitle="Each day present, absent, late or on leave" />
        )}
        {ctx.child.modules.includes("timetable") && (
          <ListRow href="/family/timetable" icon={CalendarClock} tone="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" title="Timetable" subtitle="Periods for each day of the week" />
        )}
        <ListRow href="/family/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title="School calendar" subtitle="Holidays, events, PTMs and exams" />
      </div>
      <SectionTitle>Help</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        <ListRow icon={School} title="Wrong details?" subtitle="Ask the school to correct your child's profile from Requests." href="/family/requests" />
        <ListRow icon={Phone} title="Contact the school office" subtitle={ctx.child.school.name} />
      </div>
      <SectionTitle>Account</SectionTitle>
      <AccountActions surface="family" />
    </div>
  );
}
