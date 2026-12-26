"use client";
import * as React from "react";
import { Check, Copy, FileQuestion, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  type Difficulty,
  QUESTION_TYPES,
  type QuestionPage,
  type QuestionType,
  type QuestionView,
  choiceLetter,
} from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Select,
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { ConfirmDialog } from "../confirm";
import { ErrorState } from "../page-state";
import { type Pair, QuestionDialog, type QuestionDefaults } from "./question-dialog";
import { DEFAULT_MARKS, DIFF, MixBar, SHORT_TYPE, marksText } from "./shared";

type Chapter = { id: string; name: string };
type Filters = { q: string; chapterId: string; type: QuestionType | ""; difficulty: Difficulty | "" };
const NO_FILTERS: Filters = { q: "", chapterId: "", type: "", difficulty: "" };

/** Wait for typing to pause before searching. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * A class's question bank for one subject: what it holds by difficulty and
 * kind, filters by chapter, kind, difficulty and words, and the questions as
 * they will read on a paper, with their answers.
 */
export function QuestionBank({ pair, chapters, onChanged }: { pair: Pair; chapters: Chapter[]; onChanged: () => void }) {
  const [f, setF] = React.useState<Filters>(NO_FILTERS);
  const q = useDebounced(f.q.trim());
  const query = {
    classId: pair.classId,
    subjectId: pair.subjectId,
    chapterId: f.chapterId || undefined,
    type: f.type || undefined,
    difficulty: f.difficulty || undefined,
    q: q || undefined,
    limit: 50,
  };
  const { data, error, loading, reload } = useApi<QuestionPage>("/questions", query);
  const key = JSON.stringify(query);
  // pages after the first, for the filters they were loaded with
  const [more, setMore] = React.useState<{ key: string; items: QuestionView[]; cursor: string | null }>({ key: "", items: [], cursor: null });
  const [loadingMore, setLoadingMore] = React.useState(false);
  const extra = more.key === key ? more : null;
  const items = data ? [...data.items, ...(extra?.items ?? [])] : [];
  const cursor = extra ? extra.cursor : (data?.nextCursor ?? null);

  const [dialog, setDialog] = React.useState<{ question: QuestionView | null; copy?: boolean } | null>(null);
  const [removing, setRemoving] = React.useState<QuestionView | null>(null);
  const [defaults, setDefaults] = React.useState<QuestionDefaults>({
    type: "short",
    marks: DEFAULT_MARKS.short,
    difficulty: "medium",
    chapterId: null,
  });

  const showMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<QuestionPage>("/questions", { query: { ...query, cursor } });
      setMore({ key, items: [...(extra?.items ?? []), ...page.items], cursor: page.nextCursor });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const refresh = () => {
    setMore({ key: "", items: [], cursor: null });
    reload();
    onChanged();
  };

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div className="space-y-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-10" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );

  const byDiff = Object.fromEntries(DIFFICULTIES.map((d) => [d, data.counts.byDifficulty[d] ?? 0])) as Record<Difficulty, number>;
  const inBank = DIFFICULTIES.reduce((a, d) => a + byDiff[d], 0);
  const filtered = Boolean(f.q.trim() || f.type || f.difficulty);
  const empty = inBank === 0 && !f.chapterId;
  const chapterName = chapters.find((c) => c.id === f.chapterId)?.name;

  const add = () => setDialog({ question: null });

  return (
    <div className={cn("space-y-4 transition-opacity", loading && "opacity-70")}>
      {empty ? (
        <Card>
          <EmptyState
            icon={FileQuestion}
            title={`No questions for ${pair.className} ${pair.subjectName} yet`}
            description="Add questions chapter by chapter, with their marks, how hard they are and the answer for the key. Papers are drawn from here."
            action={
              <Button onClick={add}>
                <Plus className="size-4" /> Add the first question
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {/* what the bank holds */}
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-[14rem] flex-1">
                <p className="text-sm text-muted-foreground">{chapterName ? `In ${chapterName}` : "In the bank"}</p>
                <p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{pluralize(inBank, "question")}</p>
                <MixBar mix={byDiff} className="mt-3 max-w-md" />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DIFFICULTIES.map((d) => (
                    <FilterChip
                      key={d}
                      on={f.difficulty === d}
                      onClick={() => setF((x) => ({ ...x, difficulty: x.difficulty === d ? "" : d }))}
                      dot={DIFF[d].bar}
                      label={DIFFICULTY_LABEL[d]}
                      count={byDiff[d]}
                    />
                  ))}
                </div>
              </div>
              <div className="flex max-w-xl flex-wrap gap-1.5 sm:justify-end">
                {QUESTION_TYPES.map((t) => (
                  <FilterChip
                    key={t}
                    on={f.type === t}
                    onClick={() => setF((x) => ({ ...x, type: x.type === t ? "" : t }))}
                    label={SHORT_TYPE[t]}
                    count={data.counts.byType[t] ?? 0}
                  />
                ))}
              </div>
            </div>
          </Card>

          {/* filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={f.q}
                onChange={(ev) => setF((x) => ({ ...x, q: ev.target.value }))}
                placeholder="Find words in a question"
                className="pl-9"
                aria-label="Find a question"
              />
            </div>
            {chapters.length > 0 && (
              <div className="w-full sm:w-64">
                <Select value={f.chapterId} onChange={(ev) => setF((x) => ({ ...x, chapterId: ev.target.value }))} aria-label="Chapter">
                  <option value="">Every chapter</option>
                  {chapters.map((ch, i) => (
                    <option key={ch.id} value={ch.id}>
                      {i + 1}. {ch.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <Button onClick={add}>
              <Plus className="size-4" /> Add question
            </Button>
          </div>

          {/* the questions */}
          {items.length === 0 ? (
            <Card>
              <EmptyState
                compact
                icon={Search}
                title={filtered ? "No questions match" : `No questions in ${chapterName ?? "this chapter"} yet`}
                description={filtered ? "Try other words, or clear the filters." : "Add some, and pick this chapter for them."}
                action={
                  filtered ? (
                    <Button variant="outline" onClick={() => setF((x) => ({ ...NO_FILTERS, chapterId: x.chapterId }))}>
                      Clear filters
                    </Button>
                  ) : (
                    <Button
                      onClick={() => {
                        setDefaults((d) => ({ ...d, chapterId: f.chapterId || null }));
                        add();
                      }}
                    >
                      <Plus className="size-4" /> Add question
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {data.total === inBank && !filtered ? `Newest first.` : `${pluralize(data.total, "question")} match, newest first.`}
              </p>
              <ol className="space-y-3">
                {items.map((qn) => (
                  <QuestionCard
                    key={qn.id}
                    q={qn}
                    onEdit={() => setDialog({ question: qn })}
                    onCopy={() => setDialog({ question: qn, copy: true })}
                    onRemove={() => setRemoving(qn)}
                  />
                ))}
              </ol>
              {cursor && (
                <div className="flex justify-center">
                  <Button variant="outline" onClick={showMore} loading={loadingMore}>
                    Show more ({data.total - items.length} left)
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      <QuestionDialog
        open={dialog !== null}
        onOpenChange={(v) => !v && setDialog(null)}
        pair={pair}
        chapters={chapters}
        question={dialog?.question}
        copy={dialog?.copy}
        defaults={defaults}
        onSaved={(_, next) => {
          setDefaults(next);
          refresh();
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(v) => !v && setRemoving(null)}
        title="Remove this question from the bank?"
        description={
          removing?.used
            ? `It was used in ${pluralize(removing.used, "paper")}. Those papers keep it; new papers won't draw it.`
            : "New papers won't draw it. This can't be undone."
        }
        confirmLabel="Remove question"
        onConfirm={async () => {
          await api.delete(`/questions/${removing!.id}`);
          toast.success("Question removed");
          setRemoving(null);
          refresh();
        }}
      />
    </div>
  );
}

function FilterChip({ on, onClick, label, count, dot }: { on: boolean; onClick: () => void; label: string; count: number; dot?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={!count && !on}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:opacity-40",
        on ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {dot && <span className={cn("size-2 rounded-full", dot)} />}
      {label}
      <span className={cn("tabular-nums", on ? "text-primary-ink" : "text-foreground")}>{count}</span>
    </button>
  );
}

/** A question as it reads on a paper, with its answer and what the bank knows about it. */
function QuestionCard({ q, onEdit, onCopy, onRemove }: { q: QuestionView; onEdit: () => void; onCopy: () => void; onRemove: () => void }) {
  const mcq = q.type === "mcq";
  return (
    <li>
      <Card className="group p-4 sm:p-5">
        <div className="flex gap-3">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <Badge tone={DIFF[q.difficulty].tone} dot>
                {DIFFICULTY_LABEL[q.difficulty]}
              </Badge>
              <Badge tone="outline">{SHORT_TYPE[q.type]}</Badge>
              <span className="text-xs font-medium text-foreground/80">{marksText(q.marks)}</span>
              {q.chapter && <span className="truncate text-xs text-muted-foreground">· {q.chapter.name}</span>}
            </div>
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{q.text}</p>
            {mcq ? (
              <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {q.options.map((o, i) => {
                  const right = o === q.answer;
                  return (
                    <li
                      key={i}
                      className={cn(
                        "flex items-start gap-2 rounded-lg border px-3 py-1.5 text-sm",
                        right ? "border-success/40 bg-success-soft/60" : "border-border/70",
                      )}
                    >
                      <span className="font-medium text-muted-foreground">({choiceLetter(i)})</span>
                      <span className="min-w-0 flex-1">{o}</span>
                      {right && <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Right answer" />}
                    </li>
                  );
                })}
              </ul>
            ) : q.answer ? (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">Answer</summary>
                <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-muted/60 px-3 py-2">{q.answer}</p>
              </details>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">No answer for the key.</p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {q.used ? `In ${pluralize(q.used, "paper")}` : "Not in a paper yet"}
              {q.createdBy && ` · by ${q.createdBy}`}
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Question actions" className="-mr-1 -mt-1 shrink-0">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil className="size-4" /> Change
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCopy}>
                <Copy className="size-4" /> Add one like it
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onRemove} className="text-danger focus:text-danger">
                <Trash2 className="size-4" /> Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Card>
    </li>
  );
}
