import Link from "next/link";
import { Award, CalendarCheck, Check, Clock, Megaphone, NotebookPen, PartyPopper, Sparkles, Sun } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { upcoming } from "@/server/core/calendar";
import { todayForStudents } from "@/server/modules/attendance/service";
import { sectionWeek } from "@/server/modules/timetable/service";
import { dueOn, sectionDiary } from "@/server/modules/diary/service";
import { studentResults } from "@/server/modules/assessments/results";
import { inbox } from "@/server/modules/announcements/service";
import { NoticeRow } from "@/components/announcements/notice-card";
import { DIARY_STYLE } from "@/components/diary/entry-card";
import { isoDay, clock } from "@/lib/timetable";
import { Avatar } from "@/components/ui/misc";
import { MobileEmpty, TodayCard } from "@/components/mobile/bits";
import { UpcomingList } from "@/components/calendar/agenda";
import { STATUS_STYLE } from "@/components/calendar/styles";
import { addDays, fmtDate, fmtTime, todayISO } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { cn } from "@/lib/utils";

export default async function FamilyHome() {
  const { child, user } = await getFamilyContext();
  const today = todayISO();
  const attendanceOn = child.modules.includes("attendance");
  const timetableOn = child.modules.includes("timetable") && !!child.sectionId;
  const diaryOn = child.modules.includes("diary") && !!child.sectionId;
  const marksOn = child.modules.includes("marks") && !!child.sectionId && !!child.sessionId;
  const noticesOn = child.modules.includes("announcements");
  const sectionId = child.sectionId;
  const data = await withChild(child.id, async (tx) => {
    const [att, next, week, diary, due, results, notices] = await Promise.all([
      attendanceOn ? todayForStudents(tx, child.schoolId, [{ studentId: child.id, sectionId: child.sectionId }], today) : null,
      child.sessionId ? upcoming(tx, child.schoolId, child.sessionId, today, child.sectionId ? [child.sectionId] : [], 30, 4) : [],
      timetableOn ? sectionWeek(tx, child.schoolId, sectionId!) : null,
      diaryOn ? sectionDiary(tx, child.schoolId, sectionId!, today, child.id) : [],
      diaryOn ? dueOn(tx, child.schoolId, sectionId!, today, child.id) : [],
      marksOn ? studentResults(tx, child.schoolId, child.id, child.sessionId!, today) : null,
      noticesOn ? inbox(tx, child.schoolId, { userId: user.id, role: "family", studentId: child.id }, { limit: 12 }) : [],
    ]);
    return { att: att?.get(child.id) ?? null, next, week, diary, due, results, notices };
  });
  const att = data.att;
  const schoolToday = !att?.day || att.day.kind === "working";
  const periods = (data.week?.days.find((d) => d.day === isoDay(today))?.rows ?? []).filter((r) => r.kind === "period" && (r.subject || r.slotLabel));
  // a double period reads as one chip: "Mathematics ×2"
  const chips: { key: string; name: string; color: string | null; n: number }[] = [];
  for (const r of periods) {
    const name = r.subject?.name ?? r.slotLabel ?? "";
    const last = chips.at(-1);
    if (last && last.name === name) last.n++;
    else chips.push({ key: `${chips.length}`, name, color: r.subject?.color ?? null, n: 1 });
  }
  // results published in the last fortnight
  const since = addDays(today, -14);
  const fresh = (d: Date | string | null) => !!d && new Date(d).toISOString().slice(0, 10) >= since;
  const recent = [
    ...(data.results?.exams ?? [])
      .filter((e) => fresh(e.publishedAt))
      .map((e) => ({ id: e.id, href: `/family/results/exam/${e.id}`, color: "var(--primary)", title: `${e.name} results`, score: e.percent != null ? `${e.percent}%` : "" })),
    ...(data.results?.tests ?? [])
      .filter((t) => fresh(t.publishedAt))
      .slice(0, 3)
      .map((t) => ({ id: t.id, href: "/family/results", color: t.color, title: `${t.subject} · ${t.title}`, score: t.flag === "AB" ? "Absent" : t.flag === "EX" ? "Exempt" : `${fmtMarks(t.value)}/${fmtMarks(t.max)}` })),
  ];
  // unread, plus any still waiting for an acknowledgement
  const unreadNotices = data.notices.filter((n) => !n.read || (n.needsAck && !n.acknowledgedAt));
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
      {timetableOn && (
        <TodayCard title="Today's periods" icon={Clock} tone="info" href="/family/timetable" action="Week">
          {!schoolToday ? (
            <MobileEmpty>No classes today.</MobileEmpty>
          ) : periods.length ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {chips.map((c) => (
                  <span
                    key={c.key}
                    className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium", !c.color && "bg-muted text-muted-foreground")}
                    style={c.color ? { background: `color-mix(in oklab, ${c.color} 14%, transparent)` } : undefined}
                  >
                    {c.color && <span className="size-2 rounded-full" style={{ background: c.color }} />}
                    {c.name}
                    {c.n > 1 && <span className="text-xs opacity-70">×{c.n}</span>}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {periods.length} periods · {clock(periods[0].start)} to {clock(periods.at(-1)!.end)}
              </p>
            </>
          ) : (
            <MobileEmpty>The class timetable will appear here once the school publishes it.</MobileEmpty>
          )}
        </TodayCard>
      )}
      {diaryOn && (
        <TodayCard title="Diary" icon={NotebookPen} tone="primary" href="/family/diary" action="Open">
          {data.diary.length || data.due.length ? (
            <ul className="space-y-2">
              {data.diary.slice(0, 3).map((e) => (
                <li key={e.id} className="flex items-start gap-2.5">
                  <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: e.subject?.color ?? "var(--muted-foreground)" }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium">
                      {e.subject?.name ?? "Class teacher"} <span className="text-xs font-normal text-muted-foreground">· {DIARY_STYLE[e.type].label}</span>
                    </p>
                    <p className="line-clamp-1 text-sm text-muted-foreground">{e.body}</p>
                  </div>
                </li>
              ))}
              {data.diary.length > 3 && <li className="text-xs font-medium text-primary">+{data.diary.length - 3} more today</li>}
              {data.due.length > 0 && (
                <li className="rounded-xl bg-warning-soft/70 px-3 py-2 text-sm font-medium text-warning">
                  {data.due.length} homework due today ({[...new Set(data.due.map((e) => e.subject?.name ?? "Class"))].join(", ")})
                </li>
              )}
            </ul>
          ) : (
            <MobileEmpty>Nothing in the diary yet today. Teachers post homework through the day.</MobileEmpty>
          )}
        </TodayCard>
      )}
      {recent.length > 0 && (
        <TodayCard title="New results" icon={Award} tone="success" href="/family/results" action="Results">
          <div className="space-y-2">
            {recent.map((r) => (
              <Link key={r.id} href={r.href} className="flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 transition active:scale-[0.99]">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{r.title}</span>
                <span className="text-[15px] font-semibold tabular-nums">{r.score}</span>
              </Link>
            ))}
          </div>
        </TodayCard>
      )}
      {noticesOn && (
        <TodayCard
          title={unreadNotices.length ? `${unreadNotices.length} new notice${unreadNotices.length > 1 ? "s" : ""}` : "Notices"}
          icon={Megaphone}
          tone={unreadNotices.some((n) => n.urgent) ? "danger" : "warning"}
          href="/family/notices"
          action="All"
        >
          {unreadNotices.length ? (
            <div className="space-y-2">
              {unreadNotices.slice(0, 2).map((n) => (
                <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} />
              ))}
              {unreadNotices.length > 2 && <p className="px-1 text-xs font-medium text-primary">+{unreadNotices.length - 2} more</p>}
            </div>
          ) : (
            <MobileEmpty>{data.notices.length ? `You've read everything. Latest: “${data.notices[0].title}”.` : "No notices from the school yet."}</MobileEmpty>
          )}
        </TodayCard>
      )}
      <TodayCard title="Coming up" icon={Sparkles} tone="info" href="/family/calendar" action="Calendar">
        {data.next.length ? <UpcomingList items={data.next} today={today} /> : <MobileEmpty>Nothing on the calendar for the next few weeks.</MobileEmpty>}
      </TodayCard>
    </div>
  );
}
