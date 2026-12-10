import { CalendarClock } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { sectionWeek } from "@/server/modules/timetable/service";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { ClassDay, DayChips } from "@/components/timetable/week-view";
import { isoDay, nowMinutes } from "@/lib/timetable";
import { DEFAULT_TZ, todayISO } from "@/lib/dates";

export const metadata = { title: "Timetable" };

export default async function FamilyTimetable({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams;
  const { child, t } = await getFamilyContext();
  if (!child.modules.includes("timetable") || !child.sectionId)
    return (
      <div>
        <MobilePageTitle title={t.timetable.title} />
        <EmptyState
          icon={CalendarClock}
          title={child.sectionId ? t.common.notUsed : t.common.notInClassYet}
          description={child.sectionId ? t.timetable.notShared(child.school.name) : t.common.notPlaced(child.firstName)}
        />
      </div>
    );
  const sectionId = child.sectionId;
  const week = await withChild(child.id, (tx) => sectionWeek(tx, child.schoolId, sectionId));
  // a past year's timetable has no "today"
  const todayDay = child.pastYear ? 0 : isoDay(todayISO());
  const days = week.schedule?.days ?? [];
  const asked = Number(sp.day);
  const day = days.includes(asked) ? asked : days.includes(todayDay) ? todayDay : (days[0] ?? 1);
  const rows = week.days.find((d) => d.day === day)?.rows ?? [];

  return (
    <div className="space-y-4">
      <MobilePageTitle help={{ app: "family", topic: "timetable" }} title={t.timetable.title} subtitle={`${child.firstName} · ${t.common.classLabel(child.classLabel ?? "")}`} />
      {!week.filled ? (
        <EmptyState icon={CalendarClock} title={t.timetable.notPublished} description={t.timetable.notPublishedHint} />
      ) : (
        <>
          <DayChips days={days} selected={day} today={todayDay} href={(d) => `/family/timetable?day=${d}`} t={t} />
          <h2 className="px-1 text-lg font-semibold">{day === todayDay ? t.common.today : t.days.long[day]}</h2>
          <ClassDay rows={rows} isToday={day === todayDay} now={nowMinutes(DEFAULT_TZ)} t={t} />
        </>
      )}
    </div>
  );
}
