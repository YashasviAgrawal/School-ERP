"use client";
import * as React from "react";
import { CircleCheck, Download, FileBarChart2, Megaphone, Search, TriangleAlert } from "lucide-react";
import { FLAG_SHORT, type ClassResults, type ExamClass, type ExamDetail, type StudentResult } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, Input, Select, Skeleton, Tooltip, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState } from "../page-state";
import { SHEET, marks } from "./shared";

type Sort = "roll" | "rank";

/**
 * A class's results for an exam: what families will see, before and after
 * they go out. Publishing waits until every mark sheet is checked.
 */
export function ClassResultsPanel({ exam, klass, onChanged }: { exam: ExamDetail; klass: ExamClass; onChanged: () => void }) {
  const path = klass.papers.length ? `/exams/${exam.id}/classes/${klass.id}/results` : null;
  const { data, error, loading, reload, setData } = useApi<ClassResults>(path);
  const [publishing, setPublishing] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [sort, setSort] = React.useState<Sort>("roll");
  const [section, setSection] = React.useState("");
  const [q, setQ] = React.useState("");

  if (!klass.papers.length)
    return (
      <Card>
        <EmptyState icon={FileBarChart2} title="No results yet" description={`${klass.name} has no papers in ${exam.name}.`} />
      </Card>
    );
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.class.id !== klass.id)
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    );

  const r = data;
  const sections = [...new Set(r.students.map((s) => s.student.section))];
  const counted = r.students.filter((s) => s.percent != null);
  const passed = counted.filter((s) => s.passed).length;
  const average = counted.length ? Math.round((counted.reduce((a, s) => a + (s.percent ?? 0), 0) / counted.length) * 10) / 10 : null;
  const ranked = [...counted].sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
  const rank = new Map<string, number>();
  ranked.forEach((s, i) => rank.set(s.student.id, i > 0 && ranked[i - 1]!.percent === s.percent ? rank.get(ranked[i - 1]!.student.id)! : i + 1));
  const top = ranked[0];
  const term = q.trim().toLowerCase();
  const rows = r.students
    .filter(
      (s) =>
        (!section || s.student.section === section) &&
        (!term || s.student.name.toLowerCase().includes(term) || s.student.admissionNo.toLowerCase().includes(term)),
    )
    .sort((a, b) =>
      sort === "rank"
        ? (rank.get(a.student.id) ?? 9999) - (rank.get(b.student.id) ?? 9999)
        : a.student.section.localeCompare(b.student.section) ||
          (a.student.rollNo ?? 9999) - (b.student.rollNo ?? 9999) ||
          a.student.name.localeCompare(b.student.name),
    );
  const canPublish = exam.canPublish && !r.released && r.waiting.length === 0 && r.students.length > 0;

  const publish = async () => {
    const out = await api.post<ClassResults>(`/exams/${exam.id}/classes/${klass.id}/publish`, {});
    setData(out);
    toast.success(`${klass.name}'s ${exam.name} results are out`);
    onChanged();
  };
  const exportSheet = async () => {
    setExporting(true);
    try {
      await downloadFile(`/exams/${exam.id}/classes/${klass.id}/results/export`, `${exam.name} results ${klass.name}.xlsx`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")}>
      {r.released ? (
        <Note tone="success" title="Results are out">
          Published on {formatDate(r.released.at)}
          {r.released.by ? ` by ${r.released.by}` : ""}. Families see the marks and report cards in the app. A mark changed now is in the audit log, and the
          class&apos;s report cards are made again.
        </Note>
      ) : r.waiting.length ? (
        <Note tone="warning" title={`Waiting for ${pluralize(r.waiting.length, "mark sheet")}`}>
          <span className="mt-1 flex flex-wrap gap-1.5">
            {r.waiting.slice(0, 12).map((w) => (
              <Badge key={`${w.section}-${w.subject}`} tone={SHEET[w.status].tone}>
                {w.section} {w.subject} · {SHEET[w.status].short.toLowerCase()}
              </Badge>
            ))}
            {r.waiting.length > 12 && <Badge tone="outline">and {r.waiting.length - 12} more</Badge>}
          </span>
          <span className="mt-2 block">Results can go out once every sheet is checked. This preview shows the marks entered so far.</span>
        </Note>
      ) : r.students.length ? (
        <Note tone="info" title="Every mark sheet is checked">
          {exam.canPublish
            ? "Look the results over, then publish them: families are told in the app, and report cards are made for every student."
            : "The principal can publish them now."}
        </Note>
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure label="Class average" value={average == null ? "–" : `${average}%`} hint={`Over ${pluralize(counted.length, "student")}`} />
        <Figure
          label="Passed every paper"
          value={`${passed} / ${counted.length}`}
          hint={counted.length ? `${Math.round((passed / counted.length) * 100)}% of the class` : "No marks yet"}
          tone={counted.length && passed < counted.length ? "warning" : "success"}
        />
        <Figure label="Top of the class" value={top ? `${top.percent}%` : "–"} hint={top ? top.student.name : "No marks yet"} />
        <GradeSpread students={counted} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-3 sm:px-4">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student" className="h-9 pl-9" aria-label="Find a student" />
          </div>
          {sections.length > 1 && (
            <Select value={section} onChange={(e) => setSection(e.target.value)} className="h-9 w-32" aria-label="Section">
              <option value="">All sections</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Order">
            {(
              [
                ["roll", "By roll no."],
                ["rank", "By marks"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={sort === v}
                onClick={() => setSort(v)}
                className={cn(
                  "rounded-md px-2.5 py-0.5 text-[13px] font-medium transition",
                  sort === v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={exportSheet} loading={exporting} disabled={!r.students.length}>
              <Download className="size-3.5" /> Excel
            </Button>
            {exam.canPublish && !r.released && (
              <Button size="sm" onClick={() => setPublishing(true)} disabled={!canPublish}>
                <Megaphone className="size-3.5" /> Publish results
              </Button>
            )}
          </div>
        </div>

        {r.students.length === 0 ? (
          <EmptyState compact icon={FileBarChart2} title="No students" description={`No students are in ${klass.name} this year.`} />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full min-w-max text-sm">
              <thead className="sticky top-0 z-20 border-b bg-card text-xs text-muted-foreground shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className="px-3 py-2.5 text-left font-medium">{sort === "rank" ? "Rank" : "Roll"}</th>
                  <th className="sticky left-0 z-10 bg-card px-3 py-2.5 text-left font-medium">Student</th>
                  {r.papers.map((p) => (
                    <th key={p.id} className="px-3 py-2.5 text-right font-medium">
                      <span className="block text-foreground">{p.subject.name}</span>
                      <span className="font-normal">out of {marks(p.maxMarks)}</span>
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right font-medium">Total</th>
                  <th className="px-3 py-2.5 text-right font-medium">%</th>
                  <th className="px-3 py-2.5 text-left font-medium">Grade</th>
                  <th className="px-3 py-2.5 text-left font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((s) => (
                  <ResultRow key={s.student.id} s={s} papers={r.papers} lead={sort === "rank" ? rank.get(s.student.id) : s.student.rollNo} />
                ))}
              </tbody>
              <tfoot className="border-t bg-muted/30 text-xs text-muted-foreground">
                <tr>
                  <td />
                  <th scope="row" className="sticky left-0 bg-muted/30 px-3 py-2 text-left font-medium">
                    Class average · highest
                  </th>
                  {r.papers.map((p) => (
                    <td key={p.id} className="px-3 py-2 text-right tabular-nums">
                      {marks(p.average)} · {marks(p.highest)}
                    </td>
                  ))}
                  <td colSpan={4} className="px-3 py-2">
                    Grades on the {r.scale}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={publishing}
        onOpenChange={setPublishing}
        tone="default"
        title={`Publish ${klass.name}'s ${exam.name} results?`}
        description={
          <>
            Families of {pluralize(r.students.length, "student")} are told in the app, and see the marks, grades and class averages. Report cards are made for
            every student. After this, a mark changes only with &quot;Change marks after publishing&quot;, and each change is in the audit log.
          </>
        }
        confirmLabel="Publish results"
        onConfirm={publish}
      />
    </div>
  );
}

function ResultRow({ s, papers, lead }: { s: StudentResult; papers: ClassResults["papers"]; lead: number | null | undefined }) {
  const failed = s.subjects.filter((x) => !x.passed);
  return (
    <tr className="hover:bg-muted/30">
      <td className="px-3 py-2 tabular-nums text-muted-foreground">{lead ?? "–"}</td>
      <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-normal">
        <span className="block font-medium">{s.student.name}</span>
        <span className="text-xs text-muted-foreground">
          {s.student.section} · {s.student.admissionNo}
        </span>
      </th>
      {papers.map((p) => {
        const x = s.subjects.find((y) => y.subject.id === p.subject.id);
        if (!x) return <td key={p.id} className="px-3 py-2 text-right text-muted-foreground" />;
        const shown = x.flag ? FLAG_SHORT[x.flag] : marks(x.value);
        return (
          <td key={p.id} className={cn("px-3 py-2 text-right tabular-nums", !x.passed && "text-danger")}>
            <span className={cn("font-medium", x.value == null && !x.flag && "text-muted-foreground")}>{shown}</span>
            {x.grade && <span className="ml-1.5 text-xs text-muted-foreground">{x.grade}</span>}
          </td>
        );
      })}
      <td className="px-3 py-2 text-right font-medium tabular-nums">
        {marks(s.total)}
        <span className="text-xs font-normal text-muted-foreground">/{marks(s.max)}</span>
      </td>
      <td className="px-3 py-2 text-right font-semibold tabular-nums">{s.percent ?? "–"}</td>
      <td className="px-3 py-2">{s.grade ? <Badge tone="primary">{s.grade}</Badge> : <span className="text-muted-foreground">–</span>}</td>
      <td className="px-3 py-2">
        {s.percent == null ? (
          <span className="text-xs text-muted-foreground">No marks</span>
        ) : s.passed ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
            <CircleCheck className="size-3.5" /> Passed
          </span>
        ) : (
          <Tooltip content={`Below the pass mark in ${failed.map((f) => f.subject.name).join(", ")}`}>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-danger">
              <TriangleAlert className="size-3.5" /> {failed.length === 1 ? failed[0]!.subject.name : `${failed.length} subjects`}
            </span>
          </Tooltip>
        )}
      </td>
    </tr>
  );
}

function Figure({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "success" | "warning" }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", tone === "warning" && "text-warning", tone === "success" && "text-success")}>
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

/** How many students got each grade, best grade first. */
function GradeSpread({ students }: { students: StudentResult[] }) {
  const by = new Map<string, { n: number; sum: number }>();
  for (const s of students) {
    if (!s.grade) continue;
    const g = by.get(s.grade) ?? { n: 0, sum: 0 };
    by.set(s.grade, { n: g.n + 1, sum: g.sum + (s.percent ?? 0) });
  }
  const grades = [...by.entries()].sort((a, b) => b[1].sum / b[1].n - a[1].sum / a[1].n);
  const most = Math.max(1, ...grades.map(([, g]) => g.n));
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">Grades</p>
      {grades.length ? (
        <div className="mt-2 flex h-12 items-end gap-1" role="img" aria-label={grades.map(([g, v]) => `${g}: ${v.n}`).join(", ")}>
          {grades.map(([g, v]) => (
            <Tooltip key={g} content={`${g}: ${pluralize(v.n, "student")}`}>
              <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5">
                <div className="w-full rounded-sm bg-primary/70" style={{ height: `${Math.max(8, (v.n / most) * 32)}px` }} />
                <span className="truncate text-[10px] font-medium text-muted-foreground">{g}</span>
              </div>
            </Tooltip>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">No marks yet</p>
      )}
    </Card>
  );
}
