import Link from "next/link";
import { CalendarClock, PartyPopper } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { sectionWeek, teacherWeek } from "@/server/modules/timetable/service";
import { dayInfo } from "@/server/core/calendar";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { ClassDay, DayChips, TeacherDay } from "@/components/timetable/week-view";
import { isoDay, nowMinutes } from "@/lib/timetable";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Timetable" };

export default async function TeacherTimetable({ searchParams }: { searchParams: Promise<{ day?: string; view?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const TT = t.teacher.tt;
  if (!ctx.perms.moduleEnabled("timetable"))
    return (
      <div>
        <MobilePageTitle title={t.timetable.title} />
        <EmptyState icon={CalendarClock} title={t.common.notUsed} description={TT.notKept(ctx.school.name)} />
      </div>
    );
  const session = ctx.session;
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const todayDay = isoDay(today);
  const myClass = ctx.teaching.find((x) => x.isClassTeacher) ?? null;
  const view = sp.view === "class" && myClass ? "class" : "mine";

  const data =
    session && ctx.staff
      ? await withTeacher(async (tx) => {
          const [week, info] = await Promise.all([teacherWeek(tx, ctx.school.id, session.id, ctx.staff!.id), dayInfo(tx, ctx.school.id, today, null, session)]);
          const cls = view === "class" && myClass ? await sectionWeek(tx, ctx.school.id, myClass.sectionId) : null;
          return { week, info, cls };
        })
      : null;

  const days = data?.cls?.schedule?.days ?? data?.week.plan.map((p) => p.day) ?? [];
  const asked = Number(sp.day);
  const day = days.includes(asked) ? asked : days.includes(todayDay) ? todayDay : (days[0] ?? 1);
  const isToday = day === todayDay;
  const now = nowMinutes(tz);
  const href = (d: number) => `/teacher/timetable?day=${d}${view === "class" ? "&view=class" : ""}`;
  const off = isToday && data?.info && data.info.kind !== "working";

  // free periods are drawn against the bell schedule most of their lessons follow
  const rows = data?.week.schedule?.rows ?? [];
  const lessons = data?.week.plan.find((p) => p.day === day)?.periods ?? [];
  const weekTotal = data?.week.total ?? 0;

  return (
    <div className="space-y-4">
      <MobilePageTitle help={{ app: "teacher", topic: "timetable" }} title={t.timetable.title} subtitle={view === "class" ? TT.classWeek(myClass!.label) : TT.perWeek(weekTotal)} />

      {myClass && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1" role="tablist">
          {(
            [
              ["mine", TT.myLessons, `/teacher/timetable?day=${day}`],
              ["class", t.common.classLabel(myClass.label), `/teacher/timetable?day=${day}&view=class`],
            ] as const
          ).map(([k, label, to]) => (
            <Link
              key={k}
              href={to}
              replace
              role="tab"
              aria-selected={view === k}
              className={cn("rounded-xl py-2 text-center text-sm font-medium transition", view === k ? "bg-card shadow-soft" : "text-muted-foreground")}
            >
              {label}
            </Link>
          ))}
        </div>
      )}

      {!data || !days.length ? (
        <EmptyState icon={CalendarClock} title={TT.noTimetable} description={TT.noTimetableHint} />
      ) : (
        <>
          <DayChips days={days} selected={day} today={todayDay} href={href} t={t} />
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-lg font-semibold">{isToday ? t.common.today : t.days.long[day]}</h2>
            <span className="text-sm text-muted-foreground">
              {TT.lessons(view === "class" ? (data.cls?.days.find((d) => d.day === day)?.rows.filter((r) => r.subject).length ?? 0) : lessons.length)}
            </span>
          </div>
          {off && (
            <div className="flex items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              <PartyPopper className="size-5 shrink-0" />
              {data.info.kind === "holiday" ? TT.holidayNoClasses(data.info.title ?? t.common.holiday) : TT.noSchoolToday}
            </div>
          )}
          {view === "class" && data.cls ? (
            <ClassDay rows={data.cls.days.find((d) => d.day === day)?.rows ?? []} isToday={isToday && !off} now={now} t={t} />
          ) : lessons.length ? (
            <TeacherDay lessons={lessons} rows={rows} isToday={isToday && !off} now={now} t={t} />
          ) : (
            <EmptyState icon={CalendarClock} compact title={TT.noLessonsOn(t.days.long[day])} description={TT.freeDayHint} />
          )}
        </>
      )}
    </div>
  );
}
