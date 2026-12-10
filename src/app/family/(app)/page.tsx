import Link from "next/link";
import { Award, CalendarCheck, Check, Clock, Megaphone, NotebookPen, PartyPopper, Sparkles, Sun, Wallet } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { upcoming } from "@/server/core/calendar";
import { todayForStudents } from "@/server/modules/attendance/service";
import { sectionWeek } from "@/server/modules/timetable/service";
import { dueOn, sectionDiary } from "@/server/modules/diary/service";
import { studentResults } from "@/server/modules/assessments/results";
import { inbox } from "@/server/modules/announcements/service";
import { NoticeRow } from "@/components/announcements/notice-card";
import { isoDay, clock } from "@/lib/timetable";
import { Avatar } from "@/components/ui/misc";
import { MobileEmpty, TodayCard } from "@/components/mobile/bits";
import { UpcomingList } from "@/components/calendar/agenda";
import { STATUS_STYLE } from "@/components/calendar/styles";
import { addDays, todayISO } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { cn } from "@/lib/utils";
import { HelpButton } from "@/components/onboarding/help-clip";
import { PastYearHome } from "@/components/family/past-year-home";
import { feesGlance } from "@/server/modules/fees/family";
import { inr } from "@/components/fees/bits";

export default async function FamilyHome() {
  const { child, user, t } = await getFamilyContext();
  if (child.pastYear && child.year) return <PastYearHome child={child} t={t} />;
  const today = todayISO();
  const attendanceOn = child.modules.includes("attendance");
  const timetableOn = child.modules.includes("timetable") && !!child.sectionId;
  const diaryOn = child.modules.includes("diary") && !!child.sectionId;
  const marksOn = child.modules.includes("marks") && !!child.sectionId && !!child.sessionId;
  // notices are addressed to parents; a student's own login doesn't see them
  const noticesOn = child.modules.includes("announcements") && !child.studentLogin;
  // fees are for parents too
  const feesOn = child.modules.includes("fees") && !child.studentLogin && !!child.sessionId;
  const sectionId = child.sectionId;
  const data = await withChild(child.id, async (tx) => {
    const [att, next, week, diary, due, results, notices, fees] = await Promise.all([
      attendanceOn ? todayForStudents(tx, child.schoolId, [{ studentId: child.id, sectionId: child.sectionId }], today) : null,
      child.sessionId ? upcoming(tx, child.schoolId, child.sessionId, today, child.sectionId ? [child.sectionId] : [], 30, 4) : [],
      timetableOn ? sectionWeek(tx, child.schoolId, sectionId!) : null,
      diaryOn ? sectionDiary(tx, child.schoolId, sectionId!, today, child.id) : [],
      diaryOn ? dueOn(tx, child.schoolId, sectionId!, today, child.id) : [],
      marksOn ? studentResults(tx, child.schoolId, child.id, child.sessionId!, today) : null,
      noticesOn ? inbox(tx, child.schoolId, { userId: user.id, role: "family", studentId: child.id }, { limit: 12 }) : [],
      feesOn ? feesGlance(tx, child.schoolId, child.id, child.sessionId!, today) : null,
    ]);
    return { att: att?.get(child.id) ?? null, next, week, diary, due, results, notices, fees };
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
      .map((e) => ({ id: e.id, href: `/family/results/exam/${e.id}`, color: "var(--primary)", title: t.home.examResults(e.name), score: e.percent != null ? `${e.percent}%` : "" })),
    ...(data.results?.tests ?? [])
      .filter((x) => fresh(x.publishedAt))
      .slice(0, 3)
      .map((x) => ({ id: x.id, href: "/family/results", color: x.color, title: `${x.subject} · ${x.title}`, score: x.flag === "AB" ? t.common.absent : x.flag === "EX" ? t.common.exempt : `${fmtMarks(x.value)}/${fmtMarks(x.max)}` })),
  ];
  // unread, plus any still waiting for an acknowledgement
  const unreadNotices = data.notices.filter((n) => !n.read || (n.needsAck && !n.acknowledgedAt));
  return (
    <div className="space-y-4">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-12 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
        <HelpButton help={{ app: "family", topic: "home" }} tone="onBrand" className="absolute right-3 top-3 z-10" />
        <div className="flex items-center gap-4 pr-9">
          <Avatar name={child.name} src={child.photoUrl} size={56} className="ring-white/30" />
          <div className="min-w-0">
            <p className="text-sm opacity-85">{t.date(today, "weekday")}</p>
            <h1 className="truncate text-xl font-semibold tracking-tight">{child.name}</h1>
            <p className="text-sm opacity-85">
              {child.classLabel ? t.common.classLabel(child.classLabel) : t.common.notEnrolledSession} · {child.school.shortName ?? child.school.name}
            </p>
          </div>
        </div>
      </div>

      {attendanceOn && (
        <TodayCard title={t.home.today} icon={CalendarCheck} tone={att?.status === "absent" ? "danger" : "success"} href="/family/attendance" action={t.home.attendance}>
          {!att?.day ? (
            <MobileEmpty>{t.home.notInClass(child.firstName)}</MobileEmpty>
          ) : att.day.kind !== "working" ? (
            <div className="flex items-center gap-3 rounded-xl bg-rose-50/70 px-3.5 py-3 dark:bg-rose-500/10">
              {att.day.kind === "holiday" ? <PartyPopper className="size-5 text-rose-600" /> : <Sun className="size-5 text-muted-foreground" />}
              <p className="text-sm font-medium">{att.day.kind === "holiday" ? t.home.closed(att.day.title ?? t.common.holiday) : att.day.kind === "weekly_off" ? t.home.weeklyOff(att.day.title ?? "") : t.home.noSchool}</p>
            </div>
          ) : att.status ? (
            <div className={cn("flex items-center gap-3 rounded-xl px-3.5 py-3", STATUS_STYLE[att.status].row || "bg-success-soft/60")}>
              <span className={cn("flex size-9 items-center justify-center rounded-full", STATUS_STYLE[att.status].cell)}>
                {att.status === "present" ? <Check className="size-5" strokeWidth={3} /> : <span className="text-xs font-bold">{t.statusShort[att.status]}</span>}
              </span>
              <div>
                <p className="font-semibold">
                  {att.status === "present" ? t.home.inSchool(child.firstName) : att.status === "absent" ? t.home.markedAbsent(child.firstName) : att.status === "late" ? t.home.cameLate(child.firstName) : t.home.onLeave(child.firstName)}
                </p>
                <p className="text-xs text-muted-foreground">{att.markedAt ? t.home.markedAt(t.time(att.markedAt)) : att.approvedLeave ? t.home.leaveApproved : ""}</p>
              </div>
            </div>
          ) : (
            <MobileEmpty>{t.home.notMarkedYet}</MobileEmpty>
          )}
        </TodayCard>
      )}
      {timetableOn && (
        <TodayCard title={t.home.periods} icon={Clock} tone="info" href="/family/timetable" action={t.common.week}>
          {!schoolToday ? (
            <MobileEmpty>{t.home.noClasses}</MobileEmpty>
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
                {t.home.periodsSpan(periods.length, clock(periods[0].start), clock(periods.at(-1)!.end))}
              </p>
            </>
          ) : (
            <MobileEmpty>{t.home.timetableSoon}</MobileEmpty>
          )}
        </TodayCard>
      )}
      {diaryOn && (
        <TodayCard title={t.home.diary} icon={NotebookPen} tone="primary" href="/family/diary" action={t.common.open}>
          {data.diary.length || data.due.length ? (
            <ul className="space-y-2">
              {data.diary.slice(0, 3).map((e) => (
                <li key={e.id} className="flex items-start gap-2.5">
                  <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: e.subject?.color ?? "var(--muted-foreground)" }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium">
                      {e.subject?.name ?? t.home.classTeacher} <span className="text-xs font-normal text-muted-foreground">· {t.diaryType[e.type]}</span>
                    </p>
                    <p className="line-clamp-1 text-sm text-muted-foreground">{e.body}</p>
                  </div>
                </li>
              ))}
              {data.diary.length > 3 && <li className="text-xs font-medium text-primary">{t.home.moreToday(data.diary.length - 3)}</li>}
              {data.due.length > 0 && (
                <li className="rounded-xl bg-warning-soft/70 px-3 py-2 text-sm font-medium text-warning">
                  {t.home.dueToday(data.due.length, [...new Set(data.due.map((e) => e.subject?.name ?? t.home.classWord))].join(", "))}
                </li>
              )}
            </ul>
          ) : (
            <MobileEmpty>{t.home.diaryEmpty}</MobileEmpty>
          )}
        </TodayCard>
      )}
      {recent.length > 0 && (
        <TodayCard title={t.home.newResults} icon={Award} tone="success" href="/family/results" action={t.nav.results}>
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
          title={unreadNotices.length ? t.home.newNotices(unreadNotices.length) : t.home.notices}
          icon={Megaphone}
          tone={unreadNotices.some((n) => n.urgent) ? "danger" : "warning"}
          href="/family/notices"
          action={t.common.all}
        >
          {unreadNotices.length ? (
            <div className="space-y-2">
              {unreadNotices.slice(0, 2).map((n) => (
                <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} t={t} />
              ))}
              {unreadNotices.length > 2 && <p className="px-1 text-xs font-medium text-primary">{t.common.moreCount(unreadNotices.length - 2)}</p>}
            </div>
          ) : (
            <MobileEmpty>{data.notices.length ? t.home.allRead(data.notices[0].title) : t.home.noNotices}</MobileEmpty>
          )}
        </TodayCard>
      )}
      {data.fees && (
        <TodayCard title={data.fees.overdue ? t.fees.overdueNow : t.fees.title} icon={Wallet} tone={data.fees.overdue ? "danger" : "warning"} href="/family/fees" action={t.common.open}>
          <Link href="/family/fees" className="flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 transition active:scale-[0.99]" data-testid="home-fees">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{data.fees.names.join(", ")}</span>
              <span className={cn("block text-[13px]", data.fees.overdue ? "text-danger" : "text-muted-foreground")}>{t.fees.dueOn(t.date(data.fees.dueDate, "medium"))}</span>
            </span>
            <span className="text-lg font-semibold tabular-nums">{inr(data.fees.amount)}</span>
          </Link>
        </TodayCard>
      )}
      <TodayCard title={t.home.comingUp} icon={Sparkles} tone="info" href="/family/calendar" action={t.home.calendar}>
        {data.next.length ? <UpcomingList items={data.next} today={today} t={t} /> : <MobileEmpty>{t.home.nothingSoon}</MobileEmpty>}
      </TodayCard>
    </div>
  );
}
