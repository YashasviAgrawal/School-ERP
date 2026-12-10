import Link from "next/link";
import { CalendarCheck, CalendarClock, CalendarDays, FileText, History, Megaphone, NotebookPen } from "lucide-react";
import { withChild, type Child } from "@/server/context/family";
import { attendanceTotals } from "@/server/modules/attendance/service";
import { studentResults } from "@/server/modules/assessments/results";
import { getSettings } from "@/server/core/settings";
import { Avatar } from "@/components/ui/misc";
import { ListRow, MobileEmpty, SectionTitle } from "@/components/mobile/bits";
import type { T } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Home while a past year is on screen: there is no "today" in it, so the year at a glance (its
 * attendance and results) and the way into each screen as it was.
 */
export async function PastYearHome({ child, t }: { child: Child; t: T }) {
  const year = child.year!;
  const attendanceOn = child.modules.includes("attendance");
  const marksOn = child.modules.includes("marks") && !!child.sectionId;
  const data = await withChild(child.id, async (tx) => {
    const [totals, results, settings] = await Promise.all([
      attendanceOn ? attendanceTotals(tx, child.schoolId, { sessionId: year.sessionId, studentIds: [child.id] }) : null,
      marksOn ? studentResults(tx, child.schoolId, child.id, year.sessionId, year.asOf) : null,
      getSettings(tx, child.schoolId),
    ]);
    return { att: totals?.get(child.id) ?? null, exams: results?.exams ?? [], below: settings["attendance.defaulterBelow"] };
  });
  const att = data.att && data.att.days > 0 ? data.att : null;
  const pct = att?.percent ?? null;
  const tone = pct === null ? "" : pct < data.below ? "text-danger" : pct < data.below + 10 ? "text-warning" : "text-success";
  const left = year.asOf < year.endDate;

  return (
    <div className="space-y-4" data-testid="past-year-home">
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-12 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-center gap-4">
          <Avatar name={child.name} src={child.photoUrl} size={56} className="ring-white/30" />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm opacity-85">
              <History className="size-4" /> {year.name}
            </p>
            <h1 className="truncate text-xl font-semibold tracking-tight">{child.name}</h1>
            <p className="text-sm opacity-85">
              {child.classLabel ? t.common.classLabel(child.classLabel) : t.common.notEnrolledSession} · {child.school.shortName ?? child.school.name}
            </p>
            {left && <p className="mt-0.5 text-xs opacity-85">{t.years.left(t.date(year.asOf, "long"))}</p>}
          </div>
        </div>
      </div>

      <SectionTitle>{t.years.glance}</SectionTitle>
      <div className="grid grid-cols-2 gap-2.5">
        {attendanceOn && (
          <Link href="/family/attendance" className="rounded-2xl border bg-card p-4 shadow-soft transition active:scale-[0.99]">
            <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              <CalendarCheck className="size-4" /> {t.attendance.title}
            </p>
            {att ? (
              <>
                <p className={cn("mt-1 text-3xl font-semibold tracking-tight tabular-nums", tone)}>{pct}%</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t.years.inSchool(att.present + att.late, att.days)}</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t.years.noAttendance}</p>
            )}
          </Link>
        )}
        {child.modules.includes("marks") && (
          <Link href="/family/results" className="rounded-2xl border bg-card p-4 shadow-soft transition active:scale-[0.99]">
            <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              <FileText className="size-4" /> {t.years.results}
            </p>
            {data.exams[0] ? (
              <>
                <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{data.exams[0].percent != null ? `${data.exams[0].percent}%` : "—"}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{data.exams[0].name}</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t.years.noResults}</p>
            )}
          </Link>
        )}
      </div>

      {data.exams.length > 0 && (
        <>
          <SectionTitle>{t.years.results}</SectionTitle>
          <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            {data.exams.map((e) => (
              <li key={e.id} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
                <Link href={`/family/results/exam/${e.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-[15px] font-semibold text-primary">{e.grade ?? "–"}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{e.name}</span>
                    <span className="block text-xs text-muted-foreground">{e.percent != null ? `${e.percent}%` : "—"}{e.grade ? ` · ${e.grade}` : ""}</span>
                  </span>
                </Link>
                <a href={`/family/results/reportcard?exam=${e.id}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-medium transition hover:bg-muted">
                  <FileText className="size-3.5" /> {t.years.reportCard}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}

      <SectionTitle>{t.years.lookBack}</SectionTitle>
      <div className="rounded-2xl border bg-card px-3 shadow-soft">
        {child.modules.includes("diary") && <ListRow href="/family/diary" icon={NotebookPen} tone="bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" title={t.diary.title} />}
        {child.modules.includes("timetable") && <ListRow href="/family/timetable" icon={CalendarClock} tone="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" title={t.timetable.title} />}
        {child.modules.includes("announcements") && !child.studentLogin && <ListRow href="/family/notices" icon={Megaphone} tone="bg-warning-soft text-warning" title={t.notices.title} />}
        <ListRow href="/family/calendar" icon={CalendarDays} tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" title={t.calendar.title} />
      </div>
      {!attendanceOn && !child.modules.includes("marks") && <MobileEmpty>{t.years.pickHint}</MobileEmpty>}
    </div>
  );
}
