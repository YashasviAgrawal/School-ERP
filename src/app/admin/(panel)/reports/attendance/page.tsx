import Link from "next/link";
import { BarChart3, Download, UserX } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { defaulters, sectionMonth } from "@/server/modules/attendance/service";
import { structureOverview } from "@/server/core/academics/structure";
import { getSettings } from "@/server/core/settings";
import { MonthNav, PercentBadge } from "@/components/attendance/month-bits";
import { STATUS_STYLE } from "@/components/calendar/styles";
import { NavSelect } from "@/components/common/nav-select";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { isMonth, todayISO } from "@/lib/dates";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Attendance reports" };

const WD = "SMTWTFS";

export default async function AttendanceReports({ searchParams }: { searchParams: Promise<{ tab?: string; section?: string; month?: string; class?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("attendance")) return <ModuleOff name="Attendance" />;
  if (!ctx.perms.has("attendance.view")) return <NoAccess what="attendance reports" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={BarChart3} title="No session yet" description="Reports appear once attendance is being taken." />;
  const tab = sp.tab === "defaulters" ? "defaulters" : "register";
  const today = todayISO(ctx.school.timeZone);
  const scope = ctx.perms.sections("attendance.view");
  const structure = await withAdmin((tx) => structureOverview(tx, ctx.school.id, session.id));
  const classes = structure
    .map((c) => ({ ...c, sections: c.sections.filter((s) => scope === "all" || scope.includes(s.id)).map((s) => ({ ...s, label: `${c.shortName}-${s.name}` })) }))
    .filter((c) => c.sections.length);
  const allSections = classes.flatMap((c) => c.sections);
  if (!allSections.length) return <EmptyState icon={BarChart3} title="No classes yet" description="Add sections to this session to see their attendance." />;

  const tabs = (
    <div className="mb-5 flex gap-1 border-b">
      {[
        ["register", "Monthly register"],
        ["defaulters", "Below threshold"],
      ].map(([k, label]) => (
        <Link
          key={k}
          href={`/admin/reports/attendance${k === "defaulters" ? "?tab=defaulters" : ""}`}
          className={cn("-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition", tab === k ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {label}
        </Link>
      ))}
    </div>
  );

  if (tab === "defaulters") {
    const classId = classes.some((c) => c.id === sp.class) ? sp.class! : null;
    const sectionIds = classId ? classes.find((c) => c.id === classId)!.sections.map((s) => s.id) : scope === "all" ? undefined : scope;
    const data = await withAdmin(async (tx) => defaulters(tx, ctx.school.id, session.id, { sectionIds }));
    return (
      <div>
        <PageHeader
          eyebrow="Reports"
          title="Attendance reports"
          description={`Session ${session.name} so far. Late counts as attended; holidays and days not taken are left out.`}
          actions={
            <Button asChild variant="outline">
              <a href={`/admin/reports/attendance/export?kind=defaulters${classId ? `&class=${classId}` : ""}`}>
                <Download /> Export to Excel
              </a>
            </Button>
          }
        />
        {tabs}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <NavSelect
            label="Class"
            value={classId ?? "all"}
            className="w-48"
            groups={[{ label: "", options: [{ value: "all", label: "All classes", href: "/admin/reports/attendance?tab=defaulters" }, ...classes.map((c) => ({ value: c.id, label: c.name, href: `/admin/reports/attendance?tab=defaulters&class=${c.id}` }))] }]}
          />
          <p className="text-sm text-muted-foreground">
            Students under <b className="text-foreground">{data.below}%</b>
            {ctx.perms.has("settings.manage") && (
              <>
                {" "}
                ·{" "}
                <Link href="/admin/settings" className="text-primary">
                  change
                </Link>
              </>
            )}
          </p>
        </div>
        {data.rows.length ? (
          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Class</th>
                  <th className="px-3 py-2.5 text-right">School days</th>
                  <th className="px-3 py-2.5 text-right">Absent</th>
                  <th className="px-3 py-2.5 text-right">Late</th>
                  <th className="px-3 py-2.5 text-right">Leave</th>
                  <th className="px-4 py-2.5 text-right">Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.rows.map((r) => (
                  <tr key={r.id} className="transition hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <Link href={`/admin/students/${r.id}`} className="flex items-center gap-3">
                        <Avatar name={r.name} src={r.photo} size={32} />
                        <span>
                          <span className="block font-medium">{r.name}</span>
                          <span className="text-xs text-muted-foreground">{r.admissionNo}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <Link href={`/admin/reports/attendance?section=${r.sectionId}&month=${today.slice(0, 7)}`} className="font-medium hover:text-primary">
                        {r.classLabel}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.days}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-danger">{r.absent}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.late}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.leave}</td>
                    <td className="px-4 py-2.5 text-right">
                      <PercentBadge value={r.percent} below={data.below} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={UserX} title="Nobody is below the threshold" description={`Every student${classId ? " in this class" : ""} has at least ${data.below}% attendance this session.`} />
        )}
      </div>
    );
  }

  const sectionId = isUuid(sp.section) && allSections.some((s) => s.id === sp.section) ? sp.section : allSections[0].id;
  const thisMonth = today.slice(0, 7);
  const want = isMonth(sp.month) ? sp.month : thisMonth;
  const first = session.startDate.slice(0, 7);
  const last = session.endDate.slice(0, 7) < thisMonth ? session.endDate.slice(0, 7) : thisMonth;
  const month = want < first ? first : want > last ? last : want;
  const { m, below } = await withAdmin(async (tx) => ({
    m: await sectionMonth(tx, ctx.school.id, sectionId, month, today),
    below: (await getSettings(tx, ctx.school.id))["attendance.defaulterBelow"],
  }));
  const working = m.days.filter((d) => d.kind === "working" && d.date <= today);
  const takenDays = working.filter((d) => m.taken.has(d.date)).length;

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Attendance reports"
        description={`Session ${session.name}. Late counts as attended; holidays and days not taken are left out.`}
        actions={
          <Button asChild variant="outline">
            <a href={`/admin/reports/attendance/export?section=${sectionId}&month=${month}`}>
              <Download /> Export to Excel
            </a>
          </Button>
        }
      />
      {tabs}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <NavSelect
            label="Class"
            value={sectionId}
            className="w-40"
            groups={classes.map((c) => ({ label: c.name, options: c.sections.map((s) => ({ value: s.id, label: s.label, href: `/admin/reports/attendance?section=${s.id}&month=${month}` })) }))}
          />
          <MonthNav month={month} href={(x) => `/admin/reports/attendance?section=${sectionId}&month=${x}`} min={first} max={last} />
        </div>
        <p className="text-sm text-muted-foreground">
          {takenDays} of {working.length} school days taken
          {month === thisMonth && " so far"}
        </p>
      </div>
      {m.students.length ? (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b bg-muted/40 text-muted-foreground">
                <th className="sticky left-0 z-10 min-w-44 bg-muted px-3 py-2 text-left font-medium">Student</th>
                {m.days.map((d) => (
                  <th key={d.date} title={d.title} className={cn("w-6 min-w-6 px-0 py-1.5 text-center font-medium", d.kind === "holiday" && "bg-rose-50 text-rose-600 dark:bg-rose-500/10", d.kind === "weekly_off" && "bg-muted text-muted-foreground/60")}>
                    <span className="block text-[10px] opacity-70">{WD[new Date(`${d.date}T00:00:00Z`).getUTCDay()]}</span>
                    <Link href={`/admin/attendance/${sectionId}?date=${d.date}`} className="hover:text-primary">
                      {Number(d.date.slice(8))}
                    </Link>
                  </th>
                ))}
                <th className="px-2 text-right font-medium">A</th>
                <th className="px-2 text-right font-medium">L</th>
                <th className="px-3 text-right font-medium">%</th>
              </tr>
            </thead>
            <tbody>
              {m.students.map((s) => (
                <tr key={s.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="sticky left-0 z-10 bg-card px-3 py-1.5">
                    <Link href={`/admin/students/${s.id}`} className="flex items-center gap-2 hover:text-primary">
                      <span className="w-5 text-right tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</span>
                      <span className="max-w-40 truncate text-[13px] font-medium">{s.name}</span>
                    </Link>
                  </td>
                  {m.days.map((d) => {
                    const st = s.marks.get(d.date);
                    const enrolled = s.fromDate <= d.date && (!s.toDate || s.toDate >= d.date);
                    return (
                      <td key={d.date} className={cn("p-0.5 text-center", d.kind === "holiday" && "bg-rose-50/60 dark:bg-rose-500/5", d.kind === "weekly_off" && "bg-muted/60")}>
                        {d.kind === "working" && enrolled && st ? (
                          <span className={cn("mx-auto flex h-5 w-5 items-center justify-center rounded text-[9px] font-bold", st === "present" ? "text-success/80" : STATUS_STYLE[st].cell)}>
                            {st === "present" ? "•" : STATUS_STYLE[st].short}
                          </span>
                        ) : d.kind === "working" && d.date <= today && enrolled && !m.taken.has(d.date) ? (
                          <span className="mx-auto block h-5 w-5 rounded border border-dashed border-warning/50" />
                        ) : null}
                      </td>
                    );
                  })}
                  <td className={cn("px-2 text-right tabular-nums", s.counts.absent && "font-semibold text-danger")}>{s.counts.absent || ""}</td>
                  <td className="px-2 text-right tabular-nums">{s.counts.late || ""}</td>
                  <td className="px-3 py-1 text-right">
                    <PercentBadge value={s.percent} below={below} className="min-w-12 text-xs" />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/30 text-[10px] text-muted-foreground">
                <td className="sticky left-0 z-10 bg-muted px-3 py-1.5 text-xs font-medium">In school</td>
                {m.days.map((d) => {
                  const c = m.dayCounts.get(d.date);
                  const t = c ? c.present + c.absent + c.late + c.leave : 0;
                  return (
                    <td key={d.date} className="py-1.5 text-center tabular-nums">
                      {c && t ? Math.round(((c.present + c.late) / t) * 100) : ""}
                    </td>
                  );
                })}
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <EmptyState icon={BarChart3} title="No students" description="Nobody was in this class during the month." />
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <b className="text-success">•</b> present
        </span>
        {(["absent", "late", "leave"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className={cn("rounded px-1 text-[10px] font-bold", STATUS_STYLE[s].cell)}>{STATUS_STYLE[s].short}</span> {STATUS_STYLE[s].label.toLowerCase()}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-4 rounded border border-dashed border-warning/60" /> not taken
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-4 rounded bg-rose-100 dark:bg-rose-500/20" /> holiday
        </span>
      </div>
    </div>
  );
}
