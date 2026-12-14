import { CalendarCheck } from "lucide-react";
import { asOfDay, getFamilyContext, withChild, yearPicker } from "@/server/context/family";
import { YearChip } from "@/components/family/years";
import { attendanceTotals, studentMonth } from "@/server/modules/attendance/service";
import { getSettings } from "@/server/core/settings";
import { MonthNav, StudentMonthGrid } from "@/components/attendance/month-bits";
import { STATUS_STYLE, type Status } from "@/components/calendar/styles";
import { MobileEmpty, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { isMonth } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Attendance" };

const ORDER: Status[] = ["present", "absent", "late", "leave"];

export default async function FamilyAttendance({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const { child, t } = await getFamilyContext();
  if (!child.modules.includes("attendance"))
    return (
      <div>
        <MobilePageTitle title={t.attendance.title} />
        <EmptyState icon={CalendarCheck} title={t.common.notUsed} description={t.attendance.notKept(child.school.name)} />
      </div>
    );
  // the year on screen: this one up to today, or a past one up to its last day
  const today = asOfDay(child);
  const thisMonth = today.slice(0, 7);
  const firstMonth = child.year?.startDate.slice(0, 7);
  const month = isMonth(sp.month) && sp.month <= thisMonth && (!firstMonth || sp.month >= firstMonth) ? sp.month : thisMonth;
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
      <MobilePageTitle
        help={{ app: "family", topic: "attendance" }}
        title={t.attendance.title}
        subtitle={child.classLabel ? `${child.firstName} · ${t.common.classLabel(child.classLabel)}` : child.firstName}
        action={<YearChip {...yearPicker(child)} />}
      />

      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-sm text-muted-foreground">{child.pastYear && child.year ? child.year.name : t.attendance.thisYear}</p>
        {year && year.days > 0 ? (
          <>
            <div className="mt-1 flex items-end justify-between gap-3">
              <p className={cn("text-4xl font-semibold tracking-tight tabular-nums", tone)}>{pct}%</p>
              <p className="pb-1 text-right text-sm text-muted-foreground">
                {t.attendance.inSchoolOf(year.present + year.late, year.days)}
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
                    {t.status[s]}
                  </p>
                </div>
              ))}
            </div>
            {pct !== null && pct < data.below && (
              <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                {t.attendance.below(data.below)}
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{t.attendance.nothingYear}</p>
        )}
      </section>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <MonthNav month={month} href={(m) => `/family/attendance?month=${m}`} min={firstMonth} max={thisMonth} className="mb-2 justify-center" t={t} />
        <StudentMonthGrid month={month} days={data.days} today={today} ringToday={!child.pastYear} t={t} />
        <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 border-t pt-3 text-[11px] text-muted-foreground">
          {ORDER.map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className={cn("size-2.5 rounded-full", STATUS_STYLE[s].dot)} />
              {t.status[s]} {data.counts[s] > 0 && <b className="font-semibold text-foreground">{data.counts[s]}</b>}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-rose-200 dark:bg-rose-500/40" />
            {t.common.holiday}
          </span>
        </div>
      </section>

      <SectionTitle>{t.attendance.awayThisMonth}</SectionTitle>
      {missed.length ? (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          {missed.map((d) => (
            <li key={d.date} className="flex items-center justify-between gap-3 border-b px-4 py-3 last:border-0">
              <span className="text-[15px]">{t.date(d.date, "weekday")}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[d.status!].pill)}>
                {t.status[d.status!]}
                {d.approvedLeave && t.attendance.approved}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <MobileEmpty>{data.counts.present ? t.attendance.everyDay(child.firstName) : t.attendance.nothingMonth}</MobileEmpty>
      )}
    </div>
  );
}
