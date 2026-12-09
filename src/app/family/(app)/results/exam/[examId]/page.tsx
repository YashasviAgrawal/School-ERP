import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { studentResults } from "@/server/modules/assessments/results";
import { SectionTitle } from "@/components/mobile/bits";
import { ScoreRing } from "@/components/marks/score-ring";
import { fmtDate, todayISO } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Exam result" };

export default async function FamilyExamResult({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  if (!isUuid(examId)) notFound();
  const { child } = await getFamilyContext();
  const sessionId = child.sessionId;
  if (!child.modules.includes("marks") || !sessionId) notFound();
  const data = await withChild(child.id, (tx) => studentResults(tx, child.schoolId, child.id, sessionId, todayISO()));
  const exam = data?.exams.find((e) => e.id === examId);
  if (!data || !exam) notFound();
  const failed = exam.papers.filter((p) => p.passing != null && p.flag !== "EX" && (p.value ?? 0) < p.passing);

  return (
    <div>
      <Link href="/family/results" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Results
      </Link>
      <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted">
        <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-center gap-4">
          <ScoreRing percent={exam.percent} grade={exam.grade} size={96} />
          <div className="min-w-0">
            <p className="text-sm opacity-85">
              {child.firstName} · Class {data.section.label}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">{exam.name}</h1>
            <p className="mt-0.5 text-sm opacity-85">
              {fmtMarks(exam.got)} of {fmtMarks(exam.max)} marks
            </p>
          </div>
        </div>
        <a
          href={`/family/results/reportcard?exam=${exam.id}`}
          target="_blank"
          rel="noopener"
          className="mt-4 flex h-11 items-center justify-center gap-2 rounded-xl bg-white/95 text-sm font-semibold text-foreground shadow-soft transition active:scale-[0.99]"
        >
          <FileText className="size-4" /> Download report card
        </a>
      </div>

      <SectionTitle>Subjects</SectionTitle>
      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        {exam.papers.map((p) => {
          const low = p.passing != null && p.flag !== "EX" && (p.value ?? 0) < p.passing;
          return (
            <div key={p.id} className="border-b px-3 py-3 last:border-0">
              <div className="flex items-center gap-3">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">{p.subject}</p>
                  <p className="text-[13px] text-muted-foreground">{fmtDate(p.date, "dayMonth")}</p>
                </div>
                <div className="text-right">
                  <p className={cn("text-lg font-semibold leading-tight tabular-nums", low && "text-warning")}>
                    {p.flag === "AB" ? <span className="text-danger">Absent</span> : p.flag === "EX" ? <span className="text-info">Exempt</span> : `${fmtMarks(p.value)}/${fmtMarks(p.max)}`}
                  </p>
                  {p.grade && <p className="text-xs font-medium text-muted-foreground">Grade {p.grade}</p>}
                </div>
              </div>
              {p.percent != null && (
                <div className="mt-2 pl-5">
                  <div className="relative h-1.5 rounded-full bg-muted">
                    <div className={cn("h-full rounded-full", low ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, p.percent)}%` }} />
                    {p.classAverage != null && <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-foreground/60" style={{ left: `${Math.min(100, (p.classAverage / p.max) * 100)}%` }} />}
                  </div>
                  {p.classAverage != null && <p className="mt-1 text-[11px] text-muted-foreground">Class average {fmtMarks(p.classAverage)}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {failed.length > 0 && (
        <p className="mt-3 rounded-xl bg-warning-soft px-3.5 py-3 text-sm">
          Below the pass mark in {failed.map((p) => p.subject).join(", ")}. The class teacher can suggest how to help.
        </p>
      )}
      <p className="mt-3 px-1 text-xs text-muted-foreground">The line on each bar is the class average. Absent counts as 0; exempt papers are left out of the total.</p>
    </div>
  );
}
