import Link from "next/link";
import { cn, firstName } from "@/lib/utils";
import { BookOpen, CalendarCheck, CalendarDays, Check, Megaphone, NotebookPen, PartyPopper, Sparkles, Sun, Users } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { upcoming } from "@/server/core/calendar";
import { todayForSections } from "@/server/modules/attendance/service";
import { Badge } from "@/components/ui/badge";
import { ListRow, MobileEmpty, SectionTitle, TodayCard } from "@/components/mobile/bits";
import { UpcomingList } from "@/components/calendar/agenda";
import { fmtDate, fmtTime, greeting, todayISO } from "@/lib/dates";

export default async function TeacherHome() {
  const ctx = await getTeacherContext();
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const mark = ctx.perms.sections("attendance.mark");
  const markIds = mark === "all" ? ctx.teaching.filter((t) => t.isClassTeacher).map((t) => t.sectionId) : mark;
  const mine = ctx.teaching.map((t) => t.sectionId);
  const session = ctx.session;
  const { registers, next } = await withTeacher(async (tx) => ({
    registers: ctx.perms.moduleEnabled("attendance") ? await todayForSections(tx, ctx.school.id, markIds, today) : [],
    next: session ? await upcoming(tx, ctx.school.id, session.id, today, mine, 21, 4) : [],
  }));
  const toDo = registers.filter((r) => r.day.kind === "working" && !r.done);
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

      {!toDo.length && (
        <TodayCard title="Pending" icon={Sparkles} tone="warning">
          <MobileEmpty>You&apos;re all caught up. Marks entry and requests will appear here when they need you.</MobileEmpty>
        </TodayCard>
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
          { href: "/teacher/diary/new", label: "Post homework", icon: NotebookPen },
          { href: "/teacher/announcements/new", label: "Send notice", icon: Megaphone },
          { href: "/teacher/tests", label: "Tests & marks", icon: BookOpen },
        ].map((a) => (
          <a key={a.href} href={a.href} className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-3.5 text-center text-xs font-medium shadow-soft transition active:scale-[0.97]">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <a.icon className="size-5" />
            </span>
            {a.label}
          </a>
        ))}
      </div>
    </div>
  );
}
