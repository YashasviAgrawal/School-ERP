import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Award, Download, FileText, Percent, TrendingUp, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { examAnalysis } from "@/server/modules/assessments/results";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExamTabs } from "@/components/marks/exam-controls";
import { EXAM_BADGE, fmtMarks } from "@/lib/grades";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Results analysis" };

const pct = (n: number | null) => (n == null ? "–" : `${fmtMarks(n)}%`);

export default async function ExamResultsPage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  if (!isUuid(examId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("exams")) return <ModuleOff name="Exams" />;
  if (!ctx.perms.has("exams.manage") && !ctx.perms.has("marks.publish")) return <NoAccess what="exam results" />;
  const data = await withAdmin((tx) => examAnalysis(tx, ctx.school.id, examId).catch(() => null));
  if (!data) notFound();
  const { exam } = data;
  const b = EXAM_BADGE[exam.status];
  const appeared = data.sections.reduce((a, s) => a + s.appeared, 0);
  const withAvg = data.sections.filter((s) => s.average != null);
  const avg = appeared ? Math.round((withAvg.reduce((a, s) => a + s.average! * s.appeared, 0) / appeared) * 10) / 10 : null;
  const pass = appeared ? Math.round((withAvg.reduce((a, s) => a + (s.passPercent ?? 0) * s.appeared, 0) / appeared) * 10) / 10 : null;
  const top = data.sections.flatMap((s) => s.top.map((t) => ({ ...t, label: s.label }))).sort((a, b) => b.pct - a.pct)[0];
  const maxGrade = Math.max(1, ...data.grades.map((g) => g.n));

  return (
    <div>
      <Link href="/admin/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All exams
      </Link>
      <PageHeader
        eyebrow="Results analysis"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {exam.name}
            <Badge tone={b.tone} dot>
              {b.label}
            </Badge>
          </span>
        }
        description={`Grades use the ${data.scale.name} scale. Absent counts as 0; exempt papers are left out.`}
        actions={
          appeared > 0 && (
            <Button asChild variant="outline">
              <a href={`/admin/exams/${exam.id}/results/export`} download>
                <Download /> Marksheet (Excel)
              </a>
            </Button>
          )
        }
      />
      <ExamTabs examId={exam.id} active="results" />

      {!appeared ? (
        <EmptyState icon={Award} title="No marks yet" description="The analysis fills in as teachers enter and submit marks." />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Students with marks" value={appeared} icon={Users} />
            <StatCard label="Average" value={pct(avg)} icon={Percent} tone="info" />
            <StatCard label="Passed every paper" value={pct(pass)} icon={TrendingUp} tone={pass != null && pass >= 90 ? "success" : "warning"} />
            <StatCard label="Top score" value={top ? pct(top.pct) : "–"} icon={Award} tone="success" hint={top ? `${top.name}, ${top.label}` : undefined} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
            <div className="space-y-6">
              <section>
                <h2 className="mb-2 text-sm font-semibold">By class</h2>
                <Table>
                  <THead>
                    <TR>
                      <TH>Class</TH>
                      <TH className="text-right">Students</TH>
                      <TH className="text-right">Average</TH>
                      <TH>Passed</TH>
                      <TH>Top 3</TH>
                      <TH />
                    </TR>
                  </THead>
                  <TBody>
                    {data.sections.map((s) => (
                      <TR key={s.id}>
                        <TD>
                          <p className="font-medium">{s.label}</p>
                          {!s.published && <p className="text-xs text-warning">Not published</p>}
                        </TD>
                        <TD className="text-right tabular-nums">
                          {s.appeared}
                          <span className="text-muted-foreground">/{s.students}</span>
                        </TD>
                        <TD className="text-right font-medium tabular-nums">{pct(s.average)}</TD>
                        <TD className="min-w-32">
                          <div className="flex items-center gap-2">
                            <Progress value={s.passPercent ?? 0} className="h-1.5 flex-1" indicatorClassName={cn((s.passPercent ?? 0) < 75 && "bg-warning")} />
                            <span className="w-12 text-right text-xs tabular-nums">{pct(s.passPercent)}</span>
                          </div>
                        </TD>
                        <TD className="text-xs text-muted-foreground">{s.top.map((t) => `${t.name} (${fmtMarks(t.pct)}%)`).join(", ")}</TD>
                        <TD className="text-right">
                          {s.published && (
                            <Button asChild variant="ghost" size="sm">
                              <Link href={`/admin/marks/reportcards?section=${s.id}`}>
                                <FileText /> Report cards
                              </Link>
                            </Button>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </section>

              <section>
                <h2 className="mb-2 text-sm font-semibold">By subject</h2>
                <Table>
                  <THead>
                    <TR>
                      <TH>Subject</TH>
                      <TH className="text-right">Average</TH>
                      <TH className="text-right">Highest</TH>
                      <TH className="text-right">Lowest</TH>
                      <TH className="text-right">Passed</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {data.subjects.map((s) => (
                      <TR key={s.id}>
                        <TD>
                          <span className="flex items-center gap-2">
                            <span className="size-2.5 rounded-full" style={{ background: s.color }} />
                            <span className="font-medium">{s.name}</span>
                            <span className="text-xs text-muted-foreground">{s.className}</span>
                          </span>
                        </TD>
                        <TD className="text-right font-medium tabular-nums">{pct(s.average)}</TD>
                        <TD className="text-right tabular-nums">{pct(s.highest)}</TD>
                        <TD className="text-right tabular-nums">{pct(s.lowest)}</TD>
                        <TD className={cn("text-right tabular-nums", (s.passPercent ?? 100) < 75 && "font-medium text-warning")}>{pct(s.passPercent)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </section>
            </div>

            <aside className="h-fit rounded-xl border bg-card p-5 shadow-soft">
              <h2 className="text-sm font-semibold">Grades</h2>
              <p className="mb-4 text-xs text-muted-foreground">Overall % across the exam&apos;s papers</p>
              <ul className="space-y-2.5">
                {data.grades.map((g) => {
                  const band = data.scale.bands.find((x) => x.grade === g.grade);
                  return (
                    <li key={g.grade} className="grid grid-cols-[3.5rem_1fr_2rem] items-center gap-2 text-sm">
                      <span className="font-semibold">{g.grade}</span>
                      <div className="h-6 overflow-hidden rounded-md bg-muted">
                        <div className="flex h-full items-center rounded-md bg-primary/80 px-2 text-[11px] text-primary-foreground" style={{ width: `${Math.max(g.n ? 8 : 0, (g.n / maxGrade) * 100)}%` }}>
                          {band && g.n > 0 && (g.n / maxGrade) * 100 > 40 ? `${band.min}%+` : ""}
                        </div>
                      </div>
                      <span className="text-right tabular-nums text-muted-foreground">{g.n}</span>
                    </li>
                  );
                })}
              </ul>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
