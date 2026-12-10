import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarRange, Check, ChevronRight, PartyPopper, Sun } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { todayForSections } from "@/server/modules/attendance/service";
import { MobileEmpty, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { todayISO } from "@/lib/dates";
import type { T } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const metadata = { title: "Attendance" };

export default async function TeacherAttendance() {
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("attendance")) notFound();
  const t = ctx.t;
  const today = todayISO(ctx.school.timeZone);
  const mark = ctx.perms.sections("attendance.mark");
  const view = ctx.perms.sections("attendance.view");
  const mine = ctx.teaching.map((x) => x.sectionId);
  const markIds = mark === "all" ? mine : mark;
  const viewIds = (view === "all" ? mine : view).filter((id) => !markIds.includes(id));
  const [toMark, toView] = await withTeacher((tx) => Promise.all([todayForSections(tx, ctx.school.id, markIds, today), todayForSections(tx, ctx.school.id, viewIds, today)]));

  return (
    <div>
      <MobilePageTitle help={{ app: "teacher", topic: "attendance" }} title={t.attendance.title} subtitle={t.date(today, "weekday")} />
      {toMark.length ? (
        <div className="space-y-3">
          {toMark.map((s) => (
            <SectionCard key={s.sectionId} s={s} t={t} />
          ))}
        </div>
      ) : (
        <MobileEmpty>{t.teacher.att.notClassTeacher}</MobileEmpty>
      )}
      {toView.length > 0 && (
        <>
          <SectionTitle>{t.teacher.att.otherClasses}</SectionTitle>
          <div className="space-y-3">
            {toView.map((s) => (
              <SectionCard key={s.sectionId} s={s} t={t} viewOnly />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Row = Awaited<ReturnType<typeof todayForSections>>[number];

function SectionCard({ s, t, viewOnly }: { s: Row; t: T; viewOnly?: boolean }) {
  const A = t.teacher.att;
  const off = s.day.kind !== "working";
  const total = s.done ? s.done.present + s.done.absent + s.done.late + s.done.leave : 0;
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
      <Link href={`/teacher/attendance/${s.sectionId}`} className="flex items-center gap-3 p-4 transition active:bg-muted">
        <span
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-2xl text-[15px] font-semibold",
            off ? "bg-muted text-muted-foreground" : s.done ? "bg-success-soft text-success" : "bg-warning-soft text-warning",
          )}
        >
          {s.label}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t.common.classLabel(s.label)}</p>
          {off ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {s.day.kind === "holiday" ? <PartyPopper className="size-3.5" /> : <Sun className="size-3.5" />}
              {s.day.kind === "holiday" ? s.day.title : s.day.kind === "weekly_off" ? A.noSchoolDay(s.day.title ?? "") : A.outsideSession}
            </p>
          ) : s.done ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Check className="size-3.5 text-success" strokeWidth={3} />
              {A.inSchoolAt(s.done.present + s.done.late, total, t.time(s.done.markedAt))}
            </p>
          ) : (
            <p className="text-sm font-medium text-warning">{t.teacher.home.notTaken}</p>
          )}
        </div>
        {!off && !s.done && !viewOnly ? (
          <span className="rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-soft">{t.teacher.home.markNow}</span>
        ) : (
          <ChevronRight className="size-4 text-muted-foreground" />
        )}
      </Link>
      {s.done && (s.done.absent > 0 || s.done.late > 0 || s.done.leave > 0) && (
        <div className="flex gap-1.5 border-t bg-muted/30 px-4 py-2 text-xs">
          {s.done.absent > 0 && <span className="rounded-full bg-danger-soft px-2 py-0.5 font-medium text-danger">{A.absentN(s.done.absent)}</span>}
          {s.done.late > 0 && <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning">{A.lateN(s.done.late)}</span>}
          {s.done.leave > 0 && <span className="rounded-full bg-info-soft px-2 py-0.5 font-medium text-info">{A.leaveN(s.done.leave)}</span>}
        </div>
      )}
      <Link href={`/teacher/attendance/${s.sectionId}/month`} className="flex items-center gap-2 border-t px-4 py-2.5 text-[13px] font-medium text-muted-foreground transition active:bg-muted">
        <CalendarRange className="size-4" /> {A.thisMonth}
        <ChevronRight className="ml-auto size-3.5" />
      </Link>
    </div>
  );
}
