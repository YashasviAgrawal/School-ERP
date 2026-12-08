import { CalendarCheck, Check, Clock, Megaphone, NotebookPen, PartyPopper, Sparkles, Sun } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { upcoming } from "@/server/core/calendar";
import { todayForStudents } from "@/server/modules/attendance/service";
import { Avatar } from "@/components/ui/misc";
import { MobileEmpty, TodayCard } from "@/components/mobile/bits";
import { UpcomingList } from "@/components/calendar/agenda";
import { STATUS_STYLE } from "@/components/calendar/styles";
import { fmtDate, fmtTime, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export default async function FamilyHome() {
  const { child } = await getFamilyContext();
  const today = todayISO();
  const attendanceOn = child.modules.includes("attendance");
  const data = await withChild(child.id, async (tx) => {
    const [att, next] = await Promise.all([
      attendanceOn ? todayForStudents(tx, child.schoolId, [{ studentId: child.id, sectionId: child.sectionId }], today) : null,
      child.sessionId ? upcoming(tx, child.schoolId, child.sessionId, today, child.sectionId ? [child.sectionId] : [], 30, 4) : [],
    ]);
    return { att: att?.get(child.id) ?? null, next };
  });
  const att = data.att;
  return (
    <div className="space-y-4">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-12 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-center gap-4">
          <Avatar name={child.name} src={child.photoUrl} size={56} className="ring-white/30" />
          <div className="min-w-0">
            <p className="text-sm opacity-85">{fmtDate(today, "weekday")}</p>
            <h1 className="truncate text-xl font-semibold tracking-tight">{child.name}</h1>
            <p className="text-sm opacity-85">
              {child.classLabel ? `Class ${child.classLabel}` : "Not enrolled this session"} · {child.school.shortName ?? child.school.name}
            </p>
          </div>
        </div>
      </div>

      {attendanceOn && (
        <TodayCard title="Today" icon={CalendarCheck} tone={att?.status === "absent" ? "danger" : "success"} href="/family/attendance" action="Attendance">
          {!att?.day ? (
            <MobileEmpty>{child.firstName} isn&apos;t in a class this session.</MobileEmpty>
          ) : att.day.kind !== "working" ? (
            <div className="flex items-center gap-3 rounded-xl bg-rose-50/70 px-3.5 py-3 dark:bg-rose-500/10">
              {att.day.kind === "holiday" ? <PartyPopper className="size-5 text-rose-600" /> : <Sun className="size-5 text-muted-foreground" />}
              <p className="text-sm font-medium">{att.day.kind === "holiday" ? `School is closed — ${att.day.title}` : att.day.kind === "weekly_off" ? `No school today (${att.day.title})` : "No school today"}</p>
            </div>
          ) : att.status ? (
            <div className={cn("flex items-center gap-3 rounded-xl px-3.5 py-3", STATUS_STYLE[att.status].row || "bg-success-soft/60")}>
              <span className={cn("flex size-9 items-center justify-center rounded-full", STATUS_STYLE[att.status].cell)}>
                {att.status === "present" ? <Check className="size-5" strokeWidth={3} /> : <span className="text-xs font-bold">{STATUS_STYLE[att.status].short}</span>}
              </span>
              <div>
                <p className="font-semibold">
                  {att.status === "present" ? `${child.firstName} is in school` : att.status === "absent" ? `${child.firstName} is marked absent` : att.status === "late" ? `${child.firstName} came in late` : `${child.firstName} is on leave`}
                </p>
                <p className="text-xs text-muted-foreground">{att.markedAt ? `Marked at ${fmtTime(att.markedAt)}` : att.approvedLeave ? "Leave approved by the school" : ""}</p>
              </div>
            </div>
          ) : (
            <MobileEmpty>The class teacher hasn&apos;t marked today&apos;s attendance yet.</MobileEmpty>
          )}
        </TodayCard>
      )}
      <TodayCard title="Today's periods" icon={Clock} tone="info">
        <MobileEmpty>The class timetable will appear here once the school publishes it.</MobileEmpty>
      </TodayCard>
      <TodayCard title="Homework due" icon={NotebookPen} tone="primary">
        <MobileEmpty>No homework posted for today yet.</MobileEmpty>
      </TodayCard>
      <TodayCard title="New notices" icon={Megaphone} tone="warning">
        <MobileEmpty>No new notices from the school.</MobileEmpty>
      </TodayCard>
      <TodayCard title="Coming up" icon={Sparkles} tone="info" href="/family/calendar" action="Calendar">
        {data.next.length ? <UpcomingList items={data.next} today={today} /> : <MobileEmpty>Nothing on the calendar for the next few weeks.</MobileEmpty>}
      </TodayCard>
    </div>
  );
}
