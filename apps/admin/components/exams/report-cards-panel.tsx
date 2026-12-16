"use client";
import * as React from "react";
import { CircleAlert, FileDown, FileText, Hourglass, Loader2, PackageX, RefreshCw, Search } from "lucide-react";
import type { ExamClass, ExamDetail, FileLink, ReportCardList, ReportCardRow } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, Input, Progress, Select, Skeleton, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState } from "../page-state";

/** Open a report card's PDF in a new tab (the tab opens first, so it isn't taken for a pop-up). */
export async function openReportCard(id: string) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await api.get<FileLink>(`/report-cards/${id}/file`);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

/** A class's report cards in the exam page. */
export function ReportCardsPanel({ exam, klass }: { exam: ExamDetail; klass: ExamClass }) {
  if (!klass.papers.length)
    return (
      <Card>
        <EmptyState icon={FileText} title="No report cards" description={`${klass.name} has no papers in ${exam.name}.`} />
      </Card>
    );
  return <ReportCards examId={exam.id} classId={klass.id} />;
}

/**
 * The report cards of one class for one exam: made by the worker when the
 * results go out and again when a published mark changes. Checks back every
 * two seconds while any is still being made.
 */
export function ReportCards({ examId, classId }: { examId: string; classId: string }) {
  const { data, error, loading, reload, setData } = useApi<ReportCardList>(`/exams/${examId}/classes/${classId}/report-cards`);
  const [q, setQ] = React.useState("");
  const [section, setSection] = React.useState("");
  const [remaking, setRemaking] = React.useState(false);
  const making = (data?.counts.queued ?? 0) > 0;

  React.useEffect(() => {
    if (!making) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [making, reload]);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.class.id !== classId || data.exam.id !== examId)
    return (
      <div className="space-y-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-72" />
      </div>
    );

  const d = data;
  if (!d.enabled)
    return (
      <Card>
        <EmptyState
          icon={PackageX}
          title="Report cards aren't in your plan"
          description="Results still reach families in the app. Ask us to add report cards."
        />
      </Card>
    );
  if (!d.released)
    return (
      <Card>
        <EmptyState
          icon={Hourglass}
          title="Made when the results go out"
          description={`Once ${d.class.name}'s ${d.exam.name} results are published, a report card is made for every student on the school's letterhead, ready to print or download.`}
        />
      </Card>
    );

  const sections = [...new Set(d.cards.map((c) => c.student.section))];
  const term = q.trim().toLowerCase();
  const rows = d.cards.filter(
    (c) =>
      (!section || c.student.section === section) &&
      (!term || c.student.name.toLowerCase().includes(term) || c.student.admissionNo.toLowerCase().includes(term)),
  );
  const done = d.counts.ready + d.counts.failed;

  const remake = async () => {
    const fresh = await api.post<ReportCardList>(`/exams/${examId}/classes/${classId}/report-cards`, {});
    setData(fresh);
    toast.success(`Making ${pluralize(fresh.counts.total, "report card")} again`);
  };

  return (
    <div className={cn("space-y-4 transition-opacity", loading && !making && "opacity-60")}>
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full",
            making ? "bg-info-soft text-info" : d.counts.failed ? "bg-danger-soft text-danger" : "bg-success-soft text-success",
          )}
        >
          {making ? <Loader2 className="size-5 animate-spin" /> : d.counts.failed ? <CircleAlert className="size-5" /> : <FileText className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {making
              ? `Making report cards: ${done} of ${d.counts.total}`
              : d.counts.total === 0
                ? "No report cards yet"
                : `${pluralize(d.counts.ready, "report card")} ready${d.counts.failed ? `, ${d.counts.failed} couldn't be made` : ""}`}
          </p>
          {making ? (
            <Progress value={d.counts.total ? (done / d.counts.total) * 100 : 0} className="mt-2 h-1.5 max-w-sm" />
          ) : (
            <p className="text-sm text-muted-foreground">
              {d.counts.total === 0
                ? d.canRemake
                  ? "Make them now: one PDF a student, on the school's letterhead."
                  : "The principal makes them."
                : "Families download them in the app. Each one has the marks, class averages, attendance and the year so far."}
            </p>
          )}
        </div>
        {d.canRemake && (
          <Button variant="outline" size="sm" onClick={() => (d.counts.total ? setRemaking(true) : void remake())} disabled={making}>
            <RefreshCw className="size-3.5" /> {d.counts.total ? "Make again" : "Make report cards"}
          </Button>
        )}
      </Card>

      {d.counts.failed > 0 && !making && (
        <Note tone="danger" title="Some report cards couldn't be made">
          The reason is next to each one. Fix it (a student&apos;s details, the school&apos;s logo), then make them again.
        </Note>
      )}

      {d.cards.length > 0 && (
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
          </div>
          <ul className="divide-y">
            {rows.map((c) => (
              <CardRow key={c.id} c={c} />
            ))}
            {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No student matches.</li>}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={remaking}
        onOpenChange={setRemaking}
        tone="default"
        title={`Make ${d.class.name}'s report cards again?`}
        description="Every card is made afresh from the marks, attendance and school details as they are now. Families get the new one in the app."
        confirmLabel="Make again"
        onConfirm={remake}
      />
    </div>
  );
}

function CardRow({ c }: { c: ReportCardRow }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
      <span className="w-8 text-sm tabular-nums text-muted-foreground">{c.student.rollNo ?? "–"}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{c.student.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {c.student.section} · {c.student.admissionNo}
          {c.status === "failed" && c.error ? <span className="text-danger"> · {c.error}</span> : null}
        </p>
      </div>
      {c.status === "ready" ? (
        <>
          <span className="hidden text-xs text-muted-foreground sm:inline">{c.madeAt ? `Made ${formatDateTime(c.madeAt)}` : ""}</span>
          <Button size="sm" variant="ghost" onClick={() => openReportCard(c.id)}>
            <FileDown className="size-3.5" /> Open PDF
          </Button>
        </>
      ) : c.status === "queued" ? (
        <Badge tone="info">
          <Loader2 className="animate-spin" /> Being made
        </Badge>
      ) : (
        <Badge tone="danger">Couldn&apos;t be made</Badge>
      )}
    </li>
  );
}
