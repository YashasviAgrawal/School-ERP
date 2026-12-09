import Link from "next/link";
import { CalendarClock, PartyPopper } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { sectionWeek, teacherWeek } from "@/server/modules/timetable/service";
import { dayInfo } from "@/server/core/calendar";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { ClassDay, DayChips, TeacherDay } from "@/components/timetable/week-view";
import { DAY_NAMES, isoDay, nowMinutes } from "@/lib/timetable";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Timetable" };

export default async function TeacherTimetable({ searchParams }: { searchParams: Promise<{ day?: string; view?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("timetable"))
    return (
      <div>
        <MobilePageTitle title="Timetable" />
        <EmptyState icon={CalendarClock} title="Not used by the school" description={`${ctx.school.name} doesn't keep the timetable in the app.`} />
      </div>
    );
  const session = ctx.session;
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const todayDay = isoDay(today);
  const myClass = ctx.teaching.find((t) => t.isClassTeacher) ?? null;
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
      <MobilePageTitle title="Timetable" subtitle={view === "class" ? `Class ${myClass!.label}'s week` : `${weekTotal} lessons a week`} />

      {myClass && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1" role="tablist">
          {(
            [
              ["mine", "My lessons", `/teacher/timetable?day=${day}`],
              ["class", `Class ${myClass.label}`, `/teacher/timetable?day=${day}&view=class`],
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
        <EmptyState icon={CalendarClock} title="No timetable yet" description="The school office hasn't published the timetable for this session." />
      ) : (
        <>
          <DayChips days={days} selected={day} today={todayDay} href={href} />
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-lg font-semibold">{isToday ? "Today" : DAY_NAMES[day]}</h2>
            <span className="text-sm text-muted-foreground">
              {view === "class" ? `${data.cls?.days.find((d) => d.day === day)?.rows.filter((r) => r.subject).length ?? 0} lessons` : `${lessons.length} lessons`}
            </span>
          </div>
          {off && (
            <div className="flex items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              <PartyPopper className="size-5 shrink-0" />
              {data.info.kind === "holiday" ? `${data.info.title ?? "Holiday"} — no classes today.` : "No school today."}
            </div>
          )}
          {view === "class" && data.cls ? (
            <ClassDay rows={data.cls.days.find((d) => d.day === day)?.rows ?? []} isToday={isToday && !off} now={now} />
          ) : lessons.length ? (
            <TeacherDay lessons={lessons} rows={rows} isToday={isToday && !off} now={now} />
          ) : (
            <EmptyState icon={CalendarClock} compact title={`No lessons on ${DAY_NAMES[day]}`} description="Enjoy the free day, or check with the office if this looks wrong." />
          )}
        </>
      )}
    </div>
  );
}
