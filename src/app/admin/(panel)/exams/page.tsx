import Link from "next/link";
import { Award, CalendarRange, CheckCircle2, ClipboardCheck, FileSpreadsheet, Scale } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { structureOverview } from "@/server/core/academics/structure";
import { examList } from "@/server/modules/assessments/results";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NewExamButton } from "@/components/marks/exam-controls";
import { fmtDate } from "@/lib/dates";
import { EXAM_BADGE } from "@/lib/grades";

export const metadata = { title: "Exams" };

export default async function ExamsPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("exams")) return <ModuleOff name="Exams" />;
  if (!ctx.perms.has("exams.manage")) return <NoAccess what="exams" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const [list, structure] = await withAdmin((tx) => Promise.all([examList(tx, ctx.school.id, session.id), structureOverview(tx, ctx.school.id, session.id)]));
  const classes = structure.filter((c) => c.sections.length).map((c) => ({ id: c.id, name: c.name }));
  const nameOf = new Map(structure.map((c) => [c.id, c.shortName]));
  const sheets = list.reduce((a, e) => a + e.sheets.total, 0);
  const published = list.reduce((a, e) => a + e.sheets.published, 0);
  const waiting = list.reduce((a, e) => a + e.sheets.submitted + e.sheets.verified, 0);
  const weightSum = list.reduce((a, e) => a + e.weight, 0);

  return (
    <div>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Exams & date sheets"
        description="Set each exam's papers, publish the date sheet to families, then follow marks entry and publish results class by class."
        actions={
          <>
            {ctx.perms.has("marks.publish") && (
              <Button asChild variant="outline">
                <Link href="/admin/marks/grading">
                  <Scale /> Grading scale
                </Link>
              </Button>
            )}
            <NewExamButton sessionId={session.id} classes={classes} taken={list.map((e) => e.name)} />
          </>
        }
      />

      {!list.length ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="No exams this session yet"
          description={classes.length ? "Create the first exam, like Periodic Test 1 or Half-yearly. Class tests are set by teachers from their app." : "Add classes and sections for this session first."}
          action={classes.length ? <NewExamButton sessionId={session.id} classes={classes} taken={[]} /> : undefined}
        />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Exams" value={list.length} icon={FileSpreadsheet} hint={`${list.filter((e) => e.status === "results_out").length} with results out`} />
            <StatCard label="Marks sheets published" value={sheets ? `${published} / ${sheets}` : "–"} icon={CheckCircle2} tone="success">
              <Progress value={sheets ? (published / sheets) * 100 : 0} className="mt-3" />
            </StatCard>
            <StatCard label="Waiting to publish" value={waiting} icon={ClipboardCheck} tone={waiting ? "warning" : "success"} hint="Submitted by teachers" />
            <StatCard
              label="Report card weights"
              value={`${weightSum}%`}
              icon={Award}
              tone={weightSum === 100 || weightSum === 0 ? "info" : "warning"}
              hint={weightSum === 0 ? "All exams count equally" : weightSum === 100 ? "Adds up to 100%" : "Should add up to 100%"}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.map((e) => {
              const b = EXAM_BADGE[e.status];
              const done = e.sheets.total ? Math.round((e.sheets.published / e.sheets.total) * 100) : 0;
              const entered = e.sheets.total ? Math.round(((e.sheets.total - e.sheets.open) / e.sheets.total) * 100) : 0;
              return (
                <Link key={e.id} href={`/admin/exams/${e.id}`} className="group flex flex-col rounded-xl border bg-card p-5 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lifted">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold tracking-tight">{e.name}</p>
                      <p className="text-sm text-muted-foreground">{e.from ? (e.from === e.to ? fmtDate(e.from) : `${fmtDate(e.from, "dayMonth")} – ${fmtDate(e.to!)}`) : "No dates yet"}</p>
                    </div>
                    <Badge tone={b.tone} dot>
                      {b.label}
                    </Badge>
                  </div>
                  <p className="mt-3 line-clamp-1 text-xs text-muted-foreground">
                    Classes {e.classIds.map((id) => nameOf.get(id) ?? "?").join(", ")} · {e.papers} papers · weight {e.weight}%
                  </p>
                  <div className="mt-auto pt-4">
                    {e.status === "draft" ? (
                      <p className="text-sm font-medium text-primary">{e.papers ? "Review and publish the date sheet →" : "Add the date sheet →"}</p>
                    ) : (
                      <>
                        <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
                          <span>Marks in {entered}%</span>
                          <span>Published {done}%</span>
                        </div>
                        <Progress value={done} />
                      </>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
