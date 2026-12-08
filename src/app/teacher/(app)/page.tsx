import { firstName } from "@/lib/utils";
import { BookOpen, Megaphone, NotebookPen, Sparkles, Users } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { Badge } from "@/components/ui/badge";
import { ListRow, MobileEmpty, SectionTitle, TodayCard } from "@/components/mobile/bits";
import { fmtDate, greeting, todayISO } from "@/lib/dates";

export default async function TeacherHome() {
  const ctx = await getTeacherContext();
  const tz = ctx.school.timeZone;
  return (
    <div className="space-y-4">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10 blur-2xl" />
        <p className="text-sm opacity-85">{fmtDate(todayISO(tz), "weekday")}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          {greeting(tz)}, {firstName(ctx.user.name)}
        </h1>
        <p className="mt-1 text-sm opacity-85">
          {ctx.teaching.length ? `You teach ${ctx.teaching.length} section${ctx.teaching.length > 1 ? "s" : ""} this session.` : "You have no classes assigned yet."}
        </p>
      </div>

      <TodayCard title="Pending" icon={Sparkles} tone="warning">
        <MobileEmpty>You&apos;re all caught up. Attendance, marks entry and requests will appear here when they need you.</MobileEmpty>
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
