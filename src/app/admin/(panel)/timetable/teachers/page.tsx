import Link from "next/link";
import { ArrowLeft, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { teacherLoads, teacherWeek } from "@/server/modules/timetable/service";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NavSelect } from "@/components/common/nav-select";
import { WeekColumns } from "@/components/timetable/week-view";
import { isoDay } from "@/lib/timetable";
import { todayISO } from "@/lib/dates";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Teachers' timetables" };

export default async function TeacherTimetables({ searchParams }: { searchParams: Promise<{ staff?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("timetable")) return <ModuleOff name="Timetable" />;
  if (!ctx.perms.has("timetable.manage")) return <NoAccess what="the timetable" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={Users} title="No session yet" />;
  const staffId = isUuid(sp.staff) ? sp.staff : null;
  const data = await withAdmin(async (tx) => {
    const loads = await teacherLoads(tx, ctx.school.id, session.id);
    const pick = loads.find((l) => l.id === staffId) ?? null;
    return { loads, pick, week: pick ? await teacherWeek(tx, ctx.school.id, session.id, pick.id) : null };
  });
  const max = Math.max(1, ...data.loads.map((l) => l.lessons));
  const busiest = [...data.loads].sort((a, b) => b.lessons - a.lessons);

  return (
    <div>
      <Link href={data.pick ? "/admin/timetable/teachers" : "/admin/timetable"} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {data.pick ? "All teachers" : "Timetable"}
      </Link>
      <PageHeader
        title={data.pick ? data.pick.name : "Teachers' timetables"}
        description={
          data.pick
            ? `${data.pick.designation} · ${data.pick.lessons} lessons a week in ${data.pick.sections} class${data.pick.sections === 1 ? "" : "es"}. Useful for arranging a substitute.`
            : "How many lessons each teacher has in a week. Open one to see their week."
        }
        actions={
          <NavSelect
            label="Choose a teacher"
            value={data.pick?.id ?? ""}
            className="w-56"
            groups={[{ label: "", options: [{ value: "", label: "All teachers", href: "/admin/timetable/teachers" }, ...data.loads.map((l) => ({ value: l.id, label: l.name, href: `/admin/timetable/teachers?staff=${l.id}` }))] }]}
          />
        }
      />
      {data.pick && data.week ? (
        data.week.total ? (
          <WeekColumns plan={data.week.plan} todayDay={isoDay(todayISO(ctx.school.timeZone))} />
        ) : (
          <EmptyState icon={Users} title="No lessons yet" description={`${data.pick.name} isn't placed in any class's timetable this session.`} />
        )
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          <ul className="divide-y">
            {busiest.map((l) => (
              <li key={l.id}>
                <Link href={`/admin/timetable/teachers?staff=${l.id}`} className="flex items-center gap-4 px-4 py-3 transition hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">{l.designation}</p>
                  </div>
                  <div className="hidden w-48 sm:block">
                    <Progress value={(l.lessons / max) * 100} indicatorClassName={cn(l.lessons >= 44 && "bg-warning", l.lessons === 0 && "bg-muted")} />
                  </div>
                  <span className="w-28 text-right text-sm tabular-nums">
                    <span className="font-semibold">{l.lessons}</span> <span className="text-muted-foreground">a week</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
