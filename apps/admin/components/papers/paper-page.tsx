"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, CircleAlert, Clock, FileKey2, FileText, Loader2, MoreHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, type QuestionPaperView, choiceLetter } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PageHeader,
  Skeleton,
  Switch,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { DIFF, MixBar, MixLegend, minutesText, num, openPaperFile } from "./shared";

export function PaperPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="papers.manage">
      <Paper id={id} />
    </RequirePermission>
  );
}

/**
 * A paper drawn from a blueprint, laid out as it prints, with the answers
 * and each question's difficulty and chapter a switch away. Checks back
 * while its PDFs are being made.
 */
function Paper({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, reload, setData } = useApi<QuestionPaperView>(`/papers/${id}`);
  const [answers, setAnswers] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const queued = data?.status === "queued";

  React.useEffect(() => {
    if (!queued) return;
    const t = setInterval(reload, 1500);
    return () => clearInterval(t);
  }, [queued, reload]);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.id !== id)
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-32" />
        <Skeleton className="mb-6 h-8 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <Skeleton className="h-[32rem]" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );

  const p = data;
  const ready = p.status === "ready";
  const remake = async () => {
    try {
      setData(await api.post<QuestionPaperView>(`/papers/${p.id}/remake`, {}));
      toast.success("Making the PDFs again");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  // how many questions each chapter gave, in the order they appear
  const byChapter = new Map<string, number>();
  for (const s of p.sections) for (const q of s.questions) byChapter.set(q.chapter ?? "No chapter", (byChapter.get(q.chapter ?? "No chapter") ?? 0) + 1);
  // where each section's numbering starts: questions are numbered right through the paper
  const starts = p.sections.map((_, i) => p.sections.slice(0, i).reduce((a, s) => a + s.questions.length, 0));

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link href={`/papers/blueprints/${p.blueprint.id}`} className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> {p.blueprint.name}
          </Link>
        }
        title={p.title}
        description={`${p.class.name} · ${p.subject.name} · ${num(p.totalMarks)} marks · ${pluralize(p.questions, "question")}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void openPaperFile(p.id, "paper")} disabled={!ready}>
              <FileText className="size-4" /> Paper PDF
            </Button>
            <Button variant="outline" onClick={() => void openPaperFile(p.id, "key")} disabled={!ready}>
              <FileKey2 className="size-4" /> Answer key
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={remake} disabled={queued}>
                  <RefreshCw className="size-4" /> Make the PDFs again
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setRemoving(true)} className="text-danger focus:text-danger">
                  <Trash2 className="size-4" /> Remove paper
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      {queued && (
        <div role="status" className="mb-6 flex items-center gap-2.5 rounded-xl border border-primary-ink/20 bg-primary/5 px-3.5 py-3 text-sm">
          <Loader2 className="size-4 animate-spin text-primary-ink" />
          Making the paper and its answer key as PDFs. This takes a few seconds.
        </div>
      )}
      {p.status === "failed" && (
        <Note tone="danger" className="mb-6" title="The PDFs couldn't be made">
          {p.error ? `${p.error}. ` : ""}
          <button type="button" onClick={remake} className="font-medium underline underline-offset-2">
            Try again
          </button>
        </Note>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {/* the paper, as it prints */}
        <Card className="min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-5 py-2.5">
            <span className="text-xs font-medium text-muted-foreground">As it prints</span>
            <label className="flex items-center gap-2 text-xs font-medium">
              Show answers
              <Switch checked={answers} onCheckedChange={setAnswers} aria-label="Show answers" />
            </label>
          </div>
          <div className="px-5 py-6 sm:px-10 sm:py-8">
            <div className="border-b-2 border-foreground/80 pb-4 text-center">
              <p className="text-lg font-semibold tracking-tight">{p.title}</p>
              <p className="mt-0.5 text-sm">
                {p.class.name} · {p.subject.name}
              </p>
              <div className="mt-3 flex justify-between text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5" /> Time: {minutesText(p.minutes)}
                </span>
                <span>Maximum marks: {num(p.totalMarks)}</span>
              </div>
            </div>

            {p.sections.map((s, si) => {
              const sectionMarks = s.questions.reduce((a, q) => a + q.marks, 0);
              return (
                <section key={s.title} className="mt-7">
                  <div className="mb-3 flex items-baseline justify-between gap-3 border-b pb-1.5">
                    <h2 className="font-semibold">
                      {s.title} <span className="text-sm font-normal text-muted-foreground">· {QUESTION_TYPE_LABEL[s.type]}</span>
                    </h2>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {s.questions.length} × {num(s.marks)} = {num(sectionMarks)} marks
                    </span>
                  </div>
                  <ol className="space-y-4">
                    {s.questions.map((q, qi) => {
                      const n = starts[si]! + qi + 1;
                      return (
                        <li key={q.id} className="flex gap-3">
                          <span className="w-7 shrink-0 pt-px text-sm font-medium tabular-nums">{n}.</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex gap-3">
                              <p className="min-w-0 flex-1 whitespace-pre-wrap text-[15px] leading-relaxed">{q.text}</p>
                              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">[{num(q.marks)}]</span>
                            </div>
                            {q.options.length > 0 && (
                              <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                                {q.options.map((o, i) => {
                                  const right = answers && o === q.answer;
                                  return (
                                    <li key={i} className={cn("flex items-start gap-1.5 rounded-md px-1.5 py-0.5", right && "bg-success-soft text-success")}>
                                      <span className="font-medium">({choiceLetter(i)})</span>
                                      <span className="min-w-0 flex-1">{o}</span>
                                      {right && <Check className="mt-0.5 size-3.5 shrink-0" aria-label="Right answer" />}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                            {answers && (
                              <div className="mt-2 space-y-1.5">
                                {q.options.length === 0 && (
                                  <p className="whitespace-pre-wrap rounded-lg border-l-2 border-success bg-success-soft/50 px-3 py-1.5 text-sm">
                                    {q.answer ?? <span className="text-muted-foreground">No answer in the bank.</span>}
                                  </p>
                                )}
                                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                  <Badge tone={DIFF[q.difficulty].tone} dot>
                                    {DIFFICULTY_LABEL[q.difficulty]}
                                  </Badge>
                                  {q.chapter && <span>{q.chapter}</span>}
                                </p>
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        </Card>

        {/* aside */}
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">This paper</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  {ready ? (
                    <Badge tone="success" dot>
                      PDFs ready
                    </Badge>
                  ) : queued ? (
                    <Badge tone="info" dot>
                      Being made
                    </Badge>
                  ) : (
                    <Badge tone="danger">
                      <CircleAlert /> Failed
                    </Badge>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Made</dt>
                <dd className="text-right">{formatDateTime(p.createdAt)}</dd>
              </div>
              {p.createdBy && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">By</dt>
                  <dd className="text-right">{p.createdBy}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Paper number</dt>
                <dd className="font-medium tabular-nums">{p.seed}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              The same number draws the same questions again from the blueprint, while the bank is unchanged.
            </p>
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold">How hard</h2>
            <MixBar mix={p.mix} className="mt-3 h-2.5" />
            <MixLegend mix={p.mix} className="mt-2.5" />
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold">Chapters</h2>
            <ul className="mt-2 space-y-1.5 text-sm">
              {[...byChapter].map(([name, count]) => (
                <li key={name} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{count}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${p.title}?`}
        description="The paper and its answer key go, PDFs and all. The questions stay in the bank."
        confirmLabel="Remove paper"
        onConfirm={async () => {
          await api.delete(`/papers/${p.id}`);
          toast.success("Paper removed");
          router.push(`/papers/blueprints/${p.blueprint.id}`);
        }}
      />
    </div>
  );
}
