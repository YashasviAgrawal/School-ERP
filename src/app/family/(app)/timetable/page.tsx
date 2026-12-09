import { CalendarClock } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { sectionWeek } from "@/server/modules/timetable/service";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { ClassDay, DayChips } from "@/components/timetable/week-view";
import { DAY_NAMES, isoDay, nowMinutes } from "@/lib/timetable";
import { DEFAULT_TZ, todayISO } from "@/lib/dates";

export const metadata = { title: "Timetable" };

export default async function FamilyTimetable({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams;
  const { child } = await getFamilyContext();
  if (!child.modules.includes("timetable") || !child.sectionId)
    return (
      <div>
        <MobilePageTitle title="Timetable" />
        <EmptyState
          icon={CalendarClock}
          title={child.sectionId ? "Not used by the school" : "Not in a class yet"}
          description={child.sectionId ? `${child.school.name} doesn't share the timetable in the app.` : `${child.firstName} isn't placed in a class for this session.`}
        />
      </div>
    );
  const sectionId = child.sectionId;
  const week = await withChild(child.id, (tx) => sectionWeek(tx, child.schoolId, sectionId));
  const today = todayISO();
  const todayDay = isoDay(today);
  const days = week.schedule?.days ?? [];
  const asked = Number(sp.day);
  const day = days.includes(asked) ? asked : days.includes(todayDay) ? todayDay : (days[0] ?? 1);
  const rows = week.days.find((d) => d.day === day)?.rows ?? [];

  return (
    <div className="space-y-4">
      <MobilePageTitle title="Timetable" subtitle={`${child.firstName} · Class ${child.classLabel}`} />
      {!week.filled ? (
        <EmptyState icon={CalendarClock} title="Not published yet" description="The school hasn't put up this class's timetable yet." />
      ) : (
        <>
          <DayChips days={days} selected={day} today={todayDay} href={(d) => `/family/timetable?day=${d}`} />
          <h2 className="px-1 text-lg font-semibold">{day === todayDay ? "Today" : DAY_NAMES[day]}</h2>
          <ClassDay rows={rows} isToday={day === todayDay} now={nowMinutes(DEFAULT_TZ)} />
        </>
      )}
    </div>
  );
}
