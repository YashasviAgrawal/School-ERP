import Link from "next/link";
import { BarChart3, CalendarCheck, CircleAlert, ClipboardCheck, PartyPopper, Percent, UserX } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { dayOverview } from "@/server/modules/attendance/service";
import { DateNav } from "@/components/attendance/date-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { fmtDate, fmtTime, isISODate, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Attendance" };

export default async function AttendanceDay({ searchParams }: { searchParams: Promise<{ date?: string; show?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("attendance")) return <ModuleOff name="Attendance" />;
  if (!ctx.perms.has("attendance.view")) return <NoAccess what="attendance" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarCheck} title="No session yet" description="Create an academic session to start taking attendance." />;
  const today = todayISO(ctx.school.timeZone);
  const fallback = today < session.startDate ? session.startDate : today > session.endDate ? session.endDate : today;
  const date = isISODate(sp.date) && sp.date <= today ? sp.date : fallback;
  const scope = ctx.perms.sections("attendance.view");
  const data = await withAdmin((tx) => dayOverview(tx, ctx.school.id, session, date));
  const rows = data.rows.filter((r) => scope === "all" || scope.includes(r.sectionId));
  const onlyPending = sp.show === "pending";
  const pending = rows.filter((r) => r.day.kind === "working" && r.strength > 0 && !r.marked);
  const shown = onlyPending ? pending : rows;
  const s = data.summary;
  const inSchool = s.counts.present + s.counts.late;
  const markedTotal = inSchool + s.counts.absent + s.counts.leave;

  return (
    <div>
      <PageHeader
        eyebrow={fmtDate(date, "long")}
        title="Attendance"
        description="Every class's register for the day. Class teachers mark it on their phones; open a class to see or correct it."
        actions={
          <>
            <DateNav date={date} today={today} href="/admin/attendance" />
            <Button asChild variant="outline">
              <Link href="/admin/reports/attendance">
                <BarChart3 /> Reports
              </Link>
            </Button>
          </>
        }
      />

      {!s.schoolDay ? (
        <EmptyState icon={PartyPopper} title={s.dayTitle ? `No school — ${s.dayTitle}` : "No school on this day"} description="Attendance isn't taken on holidays and weekly offs." />
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Registers taken" value={`${s.marked} / ${s.sections}`} icon={ClipboardCheck} tone={s.marked === s.sections ? "success" : "warning"}>
              <Progress value={s.sections ? (s.marked / s.sections) * 100 : 0} className="mt-3" />
            </StatCard>
            <StatCard label="In school" value={s.percent === null ? "–" : `${s.percent}%`} icon={Percent} tone="success" hint={markedTotal ? `${inSchool} of ${markedTotal} students in taken registers` : "No register taken yet"} />
            <StatCard label="Absent" value={s.counts.absent} icon={UserX} tone="danger" hint={date === today ? "Parents were told when it was marked" : undefined} />
            <StatCard label="Late · on leave" value={`${s.counts.late} · ${s.counts.leave}`} icon={CalendarCheck} tone="info" />
          </div>

          <div className="mb-3 flex items-center gap-2">
            <Link
              href={`/admin/attendance?date=${date}`}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium transition", !onlyPending ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
            >
              All classes · {rows.length}
            </Link>
            <Link
              href={`/admin/attendance?date=${date}&show=pending`}
              className={cn("flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition", onlyPending ? "border-warning bg-warning-soft text-warning" : "hover:bg-muted")}
            >
              <CircleAlert className="size-3.5" /> Not taken · {pending.length}
            </Link>
          </div>

          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            <Table>
              <THead>
                <TR>
                  <TH>Class</TH>
                  <TH>Class teacher</TH>
                  <TH>Register</TH>
                  <TH className="text-right">Present</TH>
                  <TH className="text-right">Absent</TH>
                  <TH className="text-right">Late</TH>
                  <TH className="text-right">Leave</TH>
                  <TH className="w-40">In school</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {shown.map((r) => {
                  const m = r.marked;
                  const total = m ? m.present + m.absent + m.late + m.leave : 0;
                  const pct = m && total ? Math.round(((m.present + m.late) / total) * 1000) / 10 : null;
                  const off = r.day.kind !== "working";
                  return (
                    <TR key={r.sectionId} className={cn(!off && !m && r.strength > 0 && "bg-warning-soft/30")}>
                      <TD className="font-semibold">{r.label}</TD>
                      <TD className="text-muted-foreground">{r.classTeacher ?? <span className="text-warning">Not assigned</span>}</TD>
                      <TD>
                        {off ? (
                          <Badge tone="neutral">{r.day.title ?? "No school"}</Badge>
                        ) : r.strength === 0 ? (
                          <span className="text-xs text-muted-foreground">No students</span>
                        ) : m ? (
                          <span className="text-sm">
                            <Badge tone="success" dot>
                              Taken {fmtTime(m.markedAt, ctx.school.timeZone)}
                            </Badge>
                            {m.edited && <span className="ml-1.5 text-xs text-muted-foreground">edited</span>}
                          </span>
                        ) : (
                          <Badge tone="warning" dot>
                            Not taken
                          </Badge>
                        )}
                      </TD>
                      <TD className="text-right tabular-nums">{m ? m.present : "–"}</TD>
                      <TD className={cn("text-right tabular-nums", m?.absent && "font-semibold text-danger")}>{m ? m.absent : "–"}</TD>
                      <TD className="text-right tabular-nums">{m ? m.late : "–"}</TD>
                      <TD className="text-right tabular-nums">{m ? m.leave : "–"}</TD>
                      <TD>
                        {pct !== null ? (
                          <div className="flex items-center gap-2">
                            <Progress value={pct} className="h-1.5 flex-1" indicatorClassName={pct < 75 ? "bg-danger" : pct < 90 ? "bg-warning" : "bg-success"} />
                            <span className="w-11 text-right text-xs font-medium tabular-nums">{pct}%</span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">{off ? "" : `${r.strength} students`}</span>
                        )}
                      </TD>
                      <TD className="text-right">
                        {!off && r.strength > 0 && (
                          <Button asChild variant={m ? "ghost" : "soft"} size="sm">
                            <Link href={`/admin/attendance/${r.sectionId}?date=${date}`}>{m ? "Open" : "Mark"}</Link>
                          </Button>
                        )}
                      </TD>
                    </TR>
                  );
                })}
                {!shown.length && (
                  <TR>
                    <TD colSpan={9} className="py-10 text-center text-sm text-muted-foreground">
                      {onlyPending ? "Every register for this day is taken." : "No classes in this session yet."}
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
