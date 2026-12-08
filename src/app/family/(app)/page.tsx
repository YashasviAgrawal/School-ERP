import { CalendarCheck, Clock, Megaphone, NotebookPen, Sparkles } from "lucide-react";
import { getFamilyContext } from "@/server/context/family";
import { Avatar } from "@/components/ui/misc";
import { MobileEmpty, TodayCard } from "@/components/mobile/bits";
import { fmtDate, todayISO } from "@/lib/dates";

export default async function FamilyHome() {
  const { child } = await getFamilyContext();
  return (
    <div className="space-y-4">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-12 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-center gap-4">
          <Avatar name={child.name} src={child.photoUrl} size={56} className="ring-white/30" />
          <div className="min-w-0">
            <p className="text-sm opacity-85">{fmtDate(todayISO(), "weekday")}</p>
            <h1 className="truncate text-xl font-semibold tracking-tight">{child.name}</h1>
            <p className="text-sm opacity-85">
              {child.classLabel ? `Class ${child.classLabel}` : "Not enrolled this session"} · {child.school.shortName ?? child.school.name}
            </p>
          </div>
        </div>
      </div>

      <TodayCard title="Today" icon={CalendarCheck} tone="success">
        <MobileEmpty>Attendance for today will show here once the class teacher marks it.</MobileEmpty>
      </TodayCard>
      <TodayCard title="Today's periods" icon={Clock} tone="info">
        <MobileEmpty>The class timetable will appear here once the school publishes it.</MobileEmpty>
      </TodayCard>
      <TodayCard title="Homework due" icon={NotebookPen} tone="primary">
        <MobileEmpty>No homework posted for today yet.</MobileEmpty>
      </TodayCard>
      <TodayCard title="New notices" icon={Megaphone} tone="warning">
        <MobileEmpty>No new notices from the school.</MobileEmpty>
      </TodayCard>
      <TodayCard title="Coming up" icon={Sparkles} tone="info">
        <MobileEmpty>Tests, exams and holidays will be listed here.</MobileEmpty>
      </TodayCard>
    </div>
  );
}
