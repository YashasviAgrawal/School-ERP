import Link from "next/link";
import { BellRing, CalendarRange, CheckCircle2, Clock, LayoutGrid, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { sectionsOverview } from "@/server/modules/timetable/service";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { clock12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Timetable" };

export default async function TimetableIndex() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("timetable")) return <ModuleOff name="Timetable" />;
  if (!ctx.perms.has("timetable.manage")) return <NoAccess what="the timetable" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const data = await withAdmin((tx) => sectionsOverview(tx, ctx.school.id, session.id));
  const total = data.sections.reduce((n, s) => n + s.total, 0);
  const filled = data.sections.reduce((n, s) => n + Math.min(s.filled, s.total), 0);
  const complete = data.sections.filter((s) => s.total && s.filled >= s.total).length;
  const noTeacher = data.sections.reduce((n, s) => n + s.noTeacher, 0);

  // one group per bell schedule (wing), in class order
  const byWing = new Map<string, typeof data.sections>();
  for (const s of data.sections) byWing.set(s.schedule?.name ?? "No schedule", [...(byWing.get(s.schedule?.name ?? "No schedule") ?? []), s]);

  return (
    <div>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Timetable"
        description="Each class's week, period by period. The system won't let a teacher be in two classes at the same time."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/timetable/teachers">
                <Users /> Teachers&apos; timetables
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/timetable/bells">
                <BellRing /> Bell schedule
              </Link>
            </Button>
          </>
        }
      />

      {!data.schedules.length ? (
        <EmptyState
          icon={BellRing}
          title="Start with the bell schedule"
          description="Set the periods, breaks and timings of a school day. Then fill each class's week."
          action={
            <Button asChild>
              <Link href="/admin/timetable/bells">Set up periods</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Classes complete" value={`${complete} / ${data.sections.length}`} icon={CheckCircle2} tone={complete === data.sections.length ? "success" : "warning"}>
              <Progress value={data.sections.length ? (complete / data.sections.length) * 100 : 0} className="mt-3" />
            </StatCard>
            <StatCard label="Periods filled" value={total ? `${Math.round((filled / total) * 100)}%` : "–"} icon={LayoutGrid} hint={`${filled} of ${total} periods this week`} />
            <StatCard label="Lessons without a teacher" value={noTeacher} icon={Users} tone={noTeacher ? "danger" : "success"} />
            <StatCard
              label={data.schedules.length > 1 ? "Bell schedules" : "School day"}
              value={data.schedules.length > 1 ? data.schedules.length : `${data.schedules[0].periodCount} periods`}
              icon={Clock}
              tone="info"
              hint={data.schedules.map((s) => `${s.name}: ${clock12(s.rows[0].start)}–${clock12(s.rows.at(-1)!.end)}`).join(" · ")}
            />
          </div>

          <div className="space-y-5">
            {[...byWing.entries()].map(([wing, list]) => (
              <section key={wing}>
                <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
                  {wing}
                  <span className="font-normal text-muted-foreground">
                    {list.length} classes · {list.filter((s) => s.total && s.filled >= s.total).length} complete
                  </span>
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {list.map((s) => {
                    const pct = s.total ? Math.min(100, Math.round((s.filled / s.total) * 100)) : 0;
                    const done = s.total > 0 && s.filled >= s.total;
                    return (
                      <Link
                        key={s.id}
                        href={`/admin/timetable/${s.id}`}
                        className="group rounded-xl border bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lifted"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-lg font-semibold tracking-tight">Class {s.label}</p>
                            <p className="text-xs text-muted-foreground">{s.className}</p>
                          </div>
                          {done ? (
                            <Badge tone="success">Complete</Badge>
                          ) : s.filled === 0 ? (
                            <Badge tone="warning">Not started</Badge>
                          ) : (
                            <Badge tone="neutral">{s.total - s.filled} empty</Badge>
                          )}
                        </div>
                        <Progress value={pct} className="mt-3" indicatorClassName={cn(done ? "bg-success" : s.filled === 0 ? "bg-warning" : undefined)} />
                        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                          <span>
                            {s.filled} of {s.total} periods
                          </span>
                          {s.noTeacher > 0 && <span className="font-medium text-danger">{s.noTeacher} need a teacher</span>}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
