import Link from "next/link";
import { cn, firstName } from "@/lib/utils";
import { BookOpen, CalendarCheck, CalendarClock, CalendarDays, Check, Inbox, Megaphone, NotebookPen, PartyPopper, PenLine, Plus, Sparkles, Sun, Users } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { upcoming } from "@/server/core/calendar";
import { todayForSections } from "@/server/modules/attendance/service";
import { teacherToday } from "@/server/modules/teacher-today";
import { Badge } from "@/components/ui/badge";
import { ListRow, MobileEmpty, SectionTitle, TodayCard } from "@/components/mobile/bits";
import { UpcomingList } from "@/components/calendar/agenda";
import { fmtDate, fmtTime, greeting, todayISO } from "@/lib/dates";
import { clock, nowMinutes, periodState, toMinutes } from "@/lib/timetable";
import { subjectWash } from "@/components/timetable/week-view";
import { schoolList } from "@/server/modules/requests/service";
import { canAnnounce, inbox } from "@/server/modules/announcements/service";
import { KIND_STYLE } from "@/components/requests/styles";
import { NoticeRow } from "@/components/announcements/notice-card";

export default async function TeacherHome() {
  const ctx = await getTeacherContext();
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const mark = ctx.perms.sections("attendance.mark");
  const markIds = mark === "all" ? ctx.teaching.filter((t) => t.isClassTeacher).map((t) => t.sectionId) : mark;
  const mine = ctx.teaching.map((t) => t.sectionId);
  const session = ctx.session;
  const handles = ctx.perms.moduleEnabled("requests") && ctx.perms.has("requests.act");
  const { registers, next, day, requests, notices } = await withTeacher(async (tx) => ({
    requests: handles ? await schoolList(tx, ctx.school.id, ctx.perms, { view: "open" }, 20) : [],
    notices: ctx.perms.moduleEnabled("announcements") ? (await inbox(tx, ctx.school.id, { userId: ctx.user.id, role: "staff" }, { limit: 10 })).filter((n) => !n.read) : [],
    registers: ctx.perms.moduleEnabled("attendance") ? await todayForSections(tx, ctx.school.id, markIds, today) : [],
    next: session ? await upcoming(tx, ctx.school.id, session.id, today, mine, 21, 4) : [],
    day: await teacherToday(tx, { schoolId: ctx.school.id, timeZone: tz, session, staffId: ctx.staff?.id ?? null, perms: ctx.perms, classTeacherOf: ctx.teaching.filter((t) => t.isClassTeacher).map((t) => t.sectionId) }),
  }));
  const toDo = registers.filter((r) => r.day.kind === "working" && !r.done);
  const now = nowMinutes(tz);
  const lessons = day.periods;
  const nextStart = lessons.find((l) => toMinutes(l.start) > now)?.start ?? null;
  const left = lessons.filter((l) => toMinutes(l.end) > now);
  const shown = (left.length ? left : lessons).slice(0, 4);
  const diaryToDo = day.pending.filter((p) => p.type === "diary");
  const marksToDo = day.pending.filter((p) => p.type === "marks" || p.type === "check");
  return (
    <div className="space-y-4">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10 blur-2xl" />
        <p className="text-sm opacity-85">{fmtDate(today, "weekday")}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          {greeting(tz)}, {firstName(ctx.user.name)}
        </h1>
        <p className="mt-1 text-sm opacity-85">
          {ctx.teaching.length ? `You teach ${ctx.teaching.length} section${ctx.teaching.length > 1 ? "s" : ""} this session.` : "You have no classes assigned yet."}
        </p>
      </div>


      {ctx.perms.moduleEnabled("timetable") && lessons.length > 0 && (
        <TodayCard
          title={left.length ? `${left.length} lesson${left.length > 1 ? "s" : ""} left today` : "Lessons done for today"}
          icon={CalendarClock}
          tone="info"
          href="/teacher/timetable"
          action="Week"
        >
          <ul className="space-y-1.5">
            {shown.map((l, i) => {
              const st = periodState(l, now, nextStart);
              return (
                <li key={i} className={cn("flex items-center gap-3 rounded-xl px-2.5 py-2", st === "now" && "ring-2 ring-primary", st === "done" && "opacity-55")} style={subjectWash(l.subject?.color, 10)}>
                  <span className="w-11 text-sm font-semibold tabular-nums">{clock(l.start)}</span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                    {l.section.label} · {l.subject?.name ?? l.label}
                  </span>
                  {st === "now" && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Now</span>}
                  {st === "next" && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Next</span>}
                </li>
              );
            })}
          </ul>
        </TodayCard>
      )}

      {registers.length > 0 && (
        <TodayCard title="Attendance" icon={CalendarCheck} tone={toDo.length ? "warning" : "success"} href="/teacher/attendance" action="Open">
          <div className="space-y-2">
            {registers.map((r) => {
              const off = r.day.kind !== "working";
              const total = r.done ? r.done.present + r.done.absent + r.done.late + r.done.leave : 0;
              return (
                <Link
                  key={r.sectionId}
                  href={`/teacher/attendance/${r.sectionId}`}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-3 py-2.5 transition active:scale-[0.99]",
                    off ? "bg-muted/60" : r.done ? "bg-success-soft/60" : "bg-warning-soft/60",
                  )}
                >
                  <span className={cn("flex size-9 items-center justify-center rounded-full", off ? "bg-card text-muted-foreground" : r.done ? "bg-success text-white" : "bg-warning text-white")}>
                    {off ? r.day.kind === "holiday" ? <PartyPopper className="size-4" /> : <Sun className="size-4" /> : r.done ? <Check className="size-4" strokeWidth={3} /> : <CalendarCheck className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">Class {r.label}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {off
                        ? r.day.kind === "holiday"
                          ? r.day.title
                          : "No school today"
                        : r.done
                          ? `${r.done.present + r.done.late} of ${total} in school${r.done.absent ? ` · ${r.done.absent} absent` : ""} · ${fmtTime(r.done.markedAt)}`
                          : "Not taken yet"}
                    </p>
                  </div>
                  {!off && !r.done && <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-soft">Mark now</span>}
                </Link>
              );
            })}
          </div>
        </TodayCard>
      )}

      {notices.length > 0 && (
        <TodayCard title={notices.length > 1 ? `${notices.length} new notices from school` : "New notice from school"} icon={Megaphone} tone={notices.some((n) => n.urgent) ? "danger" : "warning"} href="/teacher/announcements" action="All">
          <div className="space-y-2">
            {notices.slice(0, 2).map((n) => (
              <NoticeRow key={n.id} n={n} href={`/teacher/announcements/${n.id}`} timeZone={tz} />
            ))}
          </div>
        </TodayCard>
      )}

      {requests.length > 0 && (
        <TodayCard title={`${requests.length} request${requests.length > 1 ? "s" : ""} from parents`} icon={Inbox} tone="primary" href="/teacher/requests" action="All">
          <div className="space-y-2">
            {requests.slice(0, 3).map((r) => {
              const K = KIND_STYLE[r.kind];
              return (
                <Link key={r.id} href={`/teacher/requests/${r.id}`} className="flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 transition active:scale-[0.99]">
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", K.tone)}>
                    <K.icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {r.student.name.split(" ")[0]} · {r.type}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{r.summary}</p>
                  </div>
                  <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-soft">{r.kind === "query" ? "Answer" : "Review"}</span>
                </Link>
              );
            })}
            {requests.length > 3 && <p className="px-1 text-xs text-muted-foreground">and {requests.length - 3} more</p>}
          </div>
        </TodayCard>
      )}

      {marksToDo.length > 0 && (
        <TodayCard title="Marks" icon={PenLine} tone="warning" href="/teacher/marks" action="All">
          <div className="space-y-2">
            {marksToDo.slice(0, 4).map((m) =>
              m.type === "marks" || m.type === "check" ? (
                <Link
                  key={m.assessmentId}
                  href={`/teacher/marks/${m.assessmentId}`}
                  className="flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 transition active:scale-[0.99]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {m.label} · {m.subject}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.title} · {m.type === "check" ? "submitted, needs your check" : m.type === "marks" && m.returned ? "sent back for changes" : m.type === "marks" && m.left ? `${m.left} marks to enter` : "ready to submit"}
                    </p>
                  </div>
                  <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-soft">{m.type === "check" ? "Check" : "Enter"}</span>
                </Link>
              ) : null,
            )}
            {marksToDo.length > 4 && <p className="px-1 text-xs text-muted-foreground">and {marksToDo.length - 4} more</p>}
          </div>
        </TodayCard>
      )}

      {diaryToDo.length > 0 ? (
        <TodayCard title="Diary to post" icon={NotebookPen} tone="warning" href="/teacher/diary" action="Diary">
          <div className="flex flex-wrap gap-2">
            {diaryToDo.map((g) =>
              g.type === "diary" ? (
                <Link
                  key={`${g.sectionId}:${g.subjectId}`}
                  href={`/teacher/diary/new?section=${g.sectionId}&subject=${g.subjectId}`}
                  className="flex items-center gap-1.5 rounded-full border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary transition active:scale-95"
                >
                  <Plus className="size-3.5" /> {g.label} · {g.subject}
                </Link>
              ) : null,
            )}
          </div>
        </TodayCard>
      ) : (
        !toDo.length &&
        !marksToDo.length &&
        !requests.length && (
          <TodayCard title="Pending" icon={Sparkles} tone="warning">
            <MobileEmpty>You&apos;re all caught up. Marks to enter and requests will appear here when they need you.</MobileEmpty>
          </TodayCard>
        )
      )}

      <TodayCard title="Coming up" icon={CalendarDays} tone="info" href="/teacher/calendar" action="Calendar">
        {next.length ? <UpcomingList items={next} today={today} showAudience /> : <MobileEmpty>Nothing on the calendar for the next three weeks.</MobileEmpty>}
      </TodayCard>

      <SectionTitle>My classes</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 py-1 shadow-soft">
        {ctx.teaching.length ? (
          ctx.teaching.map((t) => (
            <ListRow
              key={t.sectionId}
              href={`/teacher/classes/${t.sectionId}`}
              icon={Users}
              tone="bg-primary/10 text-primary"
              title={
                <span className="flex items-center gap-2">
                  Class {t.label} {t.isClassTeacher && <Badge tone="primary">Class teacher</Badge>}
                </span>
              }
              subtitle={t.subjects.map((s) => s.name).join(", ") || "Class teacher"}
            />
          ))
        ) : (
          <div className="py-2">
            <MobileEmpty>Your school admin hasn&apos;t assigned you to a section yet.</MobileEmpty>
          </div>
        )}
      </div>

      <SectionTitle>Quick actions</SectionTitle>
      <div className="grid grid-cols-3 gap-3">
        {[
          { href: "/teacher/diary/new", label: "Post homework", icon: NotebookPen, on: ctx.perms.moduleEnabled("diary") },
          { href: "/teacher/announcements/new", label: "Send notice", icon: Megaphone, on: canAnnounce(ctx.perms) },
          { href: "/teacher/marks", label: "Tests & marks", icon: BookOpen, on: ctx.perms.moduleEnabled("tests") || ctx.perms.moduleEnabled("marks") },
        ]
          .filter((a) => a.on)
          .map((a) => (
            <Link key={a.href} href={a.href} className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-3.5 text-center text-xs font-medium shadow-soft transition active:scale-[0.97]">
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <a.icon className="size-5" />
              </span>
              {a.label}
            </Link>
          ))}
      </div>
    </div>
  );
}
