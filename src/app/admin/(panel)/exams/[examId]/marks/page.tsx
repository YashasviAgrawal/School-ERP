import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, ClipboardCheck, PenLine } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { examProgress } from "@/server/modules/assessments/results";
import { publishReadiness } from "@/server/modules/assessments/marks";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExamTabs } from "@/components/marks/exam-controls";
import { PublishResults } from "@/components/marks/publish-results";
import { fmtDate, todayISO } from "@/lib/dates";
import { EXAM_BADGE, SHEET_BADGE } from "@/lib/grades";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Marks progress" };

export default async function ExamMarksPage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  if (!isUuid(examId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("exams")) return <ModuleOff name="Exams" />;
  if (!ctx.perms.has("exams.manage") && !ctx.perms.has("marks.publish")) return <NoAccess what="exam marks" />;
  const today = todayISO(ctx.school.timeZone);
  const data = await withAdmin(async (tx) => {
    const p = await examProgress(tx, ctx.school.id, examId, today).catch(() => null);
    if (!p) return null;
    return { ...p, readiness: await publishReadiness(tx, ctx.school.id, examId) };
  });
  if (!data) notFound();
  const { exam, totals, readiness } = data;
  const b = EXAM_BADGE[exam.status];
  const inSheets = totals.submitted + totals.verified + totals.published;

  return (
    <div>
      <Link href="/admin/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All exams
      </Link>
      <PageHeader
        eyebrow="Marks progress"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {exam.name}
            <Badge tone={b.tone} dot>
              {b.label}
            </Badge>
          </span>
        }
        description="Every class and paper at a glance. Open a cell to see or check its marks."
      />
      <ExamTabs examId={exam.id} active="marks" />

      {exam.status === "draft" ? (
        <EmptyState icon={CalendarClock} title="The date sheet isn't published yet" description="Marks sheets open for teachers once the date sheet is published, on each paper's date." />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Papers held so far" value={`${totals.due} / ${totals.sheets}`} icon={CalendarClock} tone="info" />
            <StatCard label="Marks in" value={`${inSheets} / ${totals.sheets}`} icon={PenLine} tone={inSheets >= totals.due ? "success" : "warning"} hint={`${totals.open} not submitted yet`}>
              <Progress value={totals.sheets ? (inSheets / totals.sheets) * 100 : 0} className="mt-3" />
            </StatCard>
            <StatCard label={readiness.verifyStep ? "Waiting to be checked" : "Submitted"} value={readiness.verifyStep ? totals.submitted : totals.submitted + totals.verified} icon={ClipboardCheck} tone="warning" />
            <StatCard label="Published" value={totals.published} icon={CheckCircle2} tone="success" />
          </div>

          <div className="mb-8">
            <PublishResults examId={exam.id} name={exam.name} sections={readiness.sections} verifyStep={readiness.verifyStep} canPublish={ctx.perms.has("marks.publish")} />
          </div>

          <div className="space-y-6">
            {data.classes.map((c) => (
              <section key={c.short}>
                <h2 className="mb-2 text-sm font-semibold">Class {c.short}</h2>
                <div className="overflow-x-auto rounded-xl border bg-card shadow-soft">
                  <table className="w-full min-w-max text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                        <th className="sticky left-0 bg-muted/50 px-4 py-2 font-medium">Section</th>
                        {c.subjects.map((s) => (
                          <th key={s.id} className="px-3 py-2 font-medium">
                            <span className="flex items-center gap-1.5">
                              <span className="size-2 rounded-full" style={{ background: s.color }} />
                              {s.name}
                            </span>
                            <span className="font-normal">{fmtDate(s.date, "dayMonth")}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {c.sections.map((s) => (
                        <tr key={s.id}>
                          <td className="sticky left-0 bg-card px-4 py-2.5">
                            <p className="font-medium">{s.label}</p>
                            {s.classTeacher && <p className="text-xs text-muted-foreground">{s.classTeacher}</p>}
                          </td>
                          {c.subjects.map((sub) => {
                            const cell = s.cells[sub.id];
                            if (!cell) return <td key={sub.id} className="px-3 py-2.5 text-muted-foreground">–</td>;
                            const sb = SHEET_BADGE[cell.status];
                            const late = cell.status === "open" && cell.due && cell.date < today;
                            return (
                              <td key={sub.id} className="px-2 py-1.5">
                                <Link href={`/admin/marks/${cell.id}`} className={cn("block rounded-lg px-2 py-1.5 transition hover:bg-muted", late && "bg-danger-soft/40")}>
                                  {cell.due || cell.status !== "open" ? (
                                    <Badge tone={late ? "danger" : sb.tone}>{late ? "Overdue" : sb.label}</Badge>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">On {fmtDate(cell.date, "dayMonth")}</span>
                                  )}
                                  <p className="mt-1 truncate text-xs text-muted-foreground">
                                    {cell.entered}/{cell.strength} · {cell.teacher ?? "No teacher"}
                                  </p>
                                </Link>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
