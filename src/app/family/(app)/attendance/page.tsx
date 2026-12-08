import { CalendarCheck } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { attendanceTotals, studentMonth } from "@/server/modules/attendance/service";
import { getSettings } from "@/server/core/settings";
import { MonthNav, StudentMonthGrid } from "@/components/attendance/month-bits";
import { STATUS_STYLE, type Status } from "@/components/calendar/styles";
import { MobileEmpty, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { fmtDate, isMonth, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Attendance" };

const ORDER: Status[] = ["present", "absent", "late", "leave"];

export default async function FamilyAttendance({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const { child } = await getFamilyContext();
  if (!child.modules.includes("attendance"))
    return (
      <div>
        <MobilePageTitle title="Attendance" />
        <EmptyState icon={CalendarCheck} title="Not used by the school" description={`${child.school.name} doesn't keep attendance in the app.`} />
      </div>
    );
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const month = isMonth(sp.month) && sp.month <= thisMonth ? sp.month : thisMonth;
  const data = await withChild(child.id, async (tx) => {
    const m = await studentMonth(tx, child.schoolId, child.id, month, today);
    const sessionId = child.sessionId ?? m.sessionId;
    const [totals, settings] = await Promise.all([
      sessionId ? attendanceTotals(tx, child.schoolId, { sessionId, studentIds: [child.id] }) : null,
      getSettings(tx, child.schoolId),
    ]);
    return { ...m, year: totals?.get(child.id) ?? null, below: settings["attendance.defaulterBelow"] };
  });
  const year = data.year;
  const pct = year?.percent ?? null;
  const tone = pct === null ? "text-foreground" : pct < data.below ? "text-danger" : pct < data.below + 10 ? "text-warning" : "text-success";
  const bar = pct === null ? "bg-muted" : pct < data.below ? "bg-danger" : pct < data.below + 10 ? "bg-warning" : "bg-success";
  const missed = data.days.filter((d) => d.status === "absent" || d.status === "late" || (d.status === "leave" && !d.future));

  return (
    <div className="space-y-4">
      <MobilePageTitle title="Attendance" subtitle={child.classLabel ? `${child.firstName} · Class ${child.classLabel}` : child.firstName} />

      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-sm text-muted-foreground">This school year</p>
        {year && year.days > 0 ? (
          <>
            <div className="mt-1 flex items-end justify-between gap-3">
              <p className={cn("text-4xl font-semibold tracking-tight tabular-nums", tone)}>{pct}%</p>
              <p className="pb-1 text-right text-sm text-muted-foreground">
                In school {year.present + year.late} of {year.days} days
              </p>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full transition-all", bar)} style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {ORDER.map((s) => (
                <div key={s} className="rounded-xl bg-muted/60 py-2">
                  <p className="text-lg font-semibold tabular-nums">{year[s]}</p>
                  <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                    <span className={cn("size-1.5 rounded-full", STATUS_STYLE[s].dot)} />
                    {STATUS_STYLE[s].label}
                  </p>
                </div>
              ))}
            </div>
            {pct !== null && pct < data.below && (
              <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                Below the school&apos;s {data.below}% requirement. Please talk to the class teacher if there&apos;s a reason.
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nothing marked yet this year.</p>
        )}
      </section>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <MonthNav month={month} href={(m) => `/family/attendance?month=${m}`} max={thisMonth} className="mb-2 justify-center" />
        <StudentMonthGrid month={month} days={data.days} today={today} />
        <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 border-t pt-3 text-[11px] text-muted-foreground">
          {ORDER.map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className={cn("size-2.5 rounded-full", STATUS_STYLE[s].dot)} />
              {STATUS_STYLE[s].label} {data.counts[s] > 0 && <b className="font-semibold text-foreground">{data.counts[s]}</b>}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-rose-200 dark:bg-rose-500/40" />
            Holiday
          </span>
        </div>
      </section>

      <SectionTitle>Days away or late in this month</SectionTitle>
      {missed.length ? (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          {missed.map((d) => (
            <li key={d.date} className="flex items-center justify-between gap-3 border-b px-4 py-3 last:border-0">
              <span className="text-[15px]">{fmtDate(d.date, "weekday")}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[d.status!].pill)}>
                {STATUS_STYLE[d.status!].label}
                {d.approvedLeave && " · approved"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <MobileEmpty>{data.counts.present ? `${child.firstName} was in school every day marked this month.` : "Nothing marked this month yet."}</MobileEmpty>
      )}
    </div>
  );
}
