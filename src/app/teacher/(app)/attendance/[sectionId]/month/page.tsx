import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { access, attendanceTotals, sectionMonth } from "@/server/modules/attendance/service";
import { getSettings } from "@/server/core/settings";
import { MonthHeatmap, MonthNav, PercentBadge } from "@/components/attendance/month-bits";
import { MobileEmpty, SectionTitle } from "@/components/mobile/bits";
import { isMonth, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Month attendance" };

export default async function TeacherMonth({ params, searchParams }: { params: Promise<{ sectionId: string }>; searchParams: Promise<{ month?: string }> }) {
  const [{ sectionId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(sectionId)) notFound();
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("attendance") || !access(ctx.perms, sectionId).view) notFound();
  const t = ctx.t;
  const A = t.teacher.att;
  const today = todayISO(ctx.school.timeZone);
  const thisMonth = today.slice(0, 7);
  const month = isMonth(sp.month) && sp.month <= thisMonth ? sp.month : thisMonth;
  const data = await withTeacher(async (tx) => {
    const m = await sectionMonth(tx, ctx.school.id, sectionId, month, today);
    const [session, settings] = await Promise.all([
      attendanceTotals(tx, ctx.school.id, { sessionId: m.section.sessionId, sectionIds: [sectionId], studentIds: m.students.map((s) => s.id) }),
      getSettings(tx, ctx.school.id),
    ]);
    return { ...m, session, below: settings["attendance.defaulterBelow"] };
  });
  const base = `/teacher/attendance/${sectionId}`;
  const startMonth = data.section.startDate.slice(0, 7);
  const ranked = data.students.filter((s) => s.percent !== null);
  const avg = ranked.length ? Math.round((ranked.reduce((a, s) => a + (s.percent ?? 0), 0) / ranked.length) * 10) / 10 : null;

  return (
    <div className="space-y-4">
      <Link href={base} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {A.register2}
      </Link>
      <div className="rounded-3xl border bg-card p-4 shadow-soft">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-sm text-muted-foreground">{t.common.classLabel(data.section.label)}</p>
            <MonthNav month={month} href={(m) => `${base}/month?month=${m}`} min={startMonth} max={thisMonth} t={t} />
          </div>
          {avg !== null && (
            <div className="text-right">
              <p className="text-2xl font-semibold tabular-nums">{avg}%</p>
              <p className="text-xs text-muted-foreground">{A.classAverage}</p>
            </div>
          )}
        </div>
        <MonthHeatmap month={month} days={data.days} dayCounts={data.dayCounts} taken={data.taken} today={today} href={(d) => `${base}?date=${d}`} t={t} />
      </div>

      <SectionTitle>{A.students}</SectionTitle>
      {data.students.length ? (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          {data.students.map((s) => {
            const yearly = data.session.get(s.id);
            return (
              <li key={s.id} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
                <span className="w-6 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.counts.absent ? <span className="font-medium text-danger">{A.absentN(s.counts.absent)}</span> : A.noAbsences}
                    {s.counts.late > 0 && A.lateDot(s.counts.late)}
                    {s.counts.leave > 0 && A.leaveDot(s.counts.leave)}
                    {yearly?.percent != null && A.yearDot(yearly.percent)}
                  </p>
                </div>
                <PercentBadge value={s.percent} below={data.below} />
              </li>
            );
          })}
        </ul>
      ) : (
        <MobileEmpty>{A.noStudentsMonth(t.month(month))}</MobileEmpty>
      )}
    </div>
  );
}
