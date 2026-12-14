import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { structureOverview } from "@/server/core/academics/structure";
import { examDetail } from "@/server/modules/assessments/exams";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExamMenu, ExamTabs, PublishDateSheetButton } from "@/components/marks/exam-controls";
import { DateSheetEditor } from "@/components/marks/date-sheet-editor";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { EXAM_BADGE } from "@/lib/grades";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Date sheet" };

export default async function ExamPage({ params, searchParams }: { params: Promise<{ examId: string }>; searchParams: Promise<{ class?: string }> }) {
  const [{ examId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(examId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("exams")) return <ModuleOff name="Exams" />;
  if (!ctx.perms.has("exams.manage")) return <NoAccess what="exams" />;
  const data = await withAdmin(async (tx) => {
    const d = await examDetail(tx, ctx.school.id, examId).catch(() => null);
    if (!d) return null;
    return { ...d, structure: await structureOverview(tx, ctx.school.id, d.exam.sessionId) };
  });
  if (!data) notFound();
  const { exam, session } = data;
  const b = EXAM_BADGE[exam.status];
  const classId = data.classes.find((c) => c.id === sp.class)?.id ?? data.classes.find((c) => !c.papers.length)?.id ?? data.classes[0]?.id;
  const papers = data.classes.reduce((a, c) => a + c.papers.length, 0);
  const sections = data.classes.reduce((a, c) => a + c.sections, 0);
  const missing = data.classes.filter((c) => !c.papers.length);
  const classes = data.structure.filter((c) => c.sections.length).map((c) => ({ id: c.id, name: c.name }));

  return (
    <div>
      <Link href="/admin/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All exams
      </Link>
      <PageHeader
        eyebrow={`Session ${session.name} · weight ${exam.weight}%`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {exam.name}
            <Badge tone={b.tone} dot>
              {b.label}
            </Badge>
          </span>
        }
        description={data.firstDate ? `${fmtDate(data.firstDate, "dayMonth")} – ${fmtDate(data.lastDate!)} · ${papers} papers across ${data.classes.length} classes` : "Add a paper for each subject, class by class."}
        actions={
          <>
            <ExamMenu sessionId={session.id} classes={classes} exam={{ id: exam.id, name: exam.name, classIds: exam.classIds, weight: exam.weight }} hasMarks={exam.status === "results_out"} />
            {exam.status === "draft" && <PublishDateSheetButton examId={exam.id} name={exam.name} papers={papers} sections={sections} />}
          </>
        }
      />
      <ExamTabs examId={exam.id} active="datesheet" />

      {exam.status === "draft" ? (
        missing.length > 0 &&
        papers > 0 && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              Still to do: {missing.map((c) => c.name).join(", ")}. Every class needs its papers before the date sheet can be published.
            </p>
          </div>
        )
      ) : (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-info" />
          <p>
            Published {exam.dateSheetPublishedAt ? fmtDateTime(exam.dateSheetPublishedAt, ctx.school.timeZone) : ""}. Changes you save now update the app and the calendar straight away, without notifying families again. A paper with marks in it can&apos;t be removed.
          </p>
        </div>
      )}

      {!classId ? (
        <EmptyState icon={Info} title="No classes" description="This exam covers no classes. Edit the exam to pick some." />
      ) : (
        <DateSheetEditor key={classId} examId={exam.id} classes={data.classes} classId={classId} session={{ startDate: session.startDate, endDate: session.endDate }} published={exam.status !== "draft"} />
      )}
    </div>
  );
}
