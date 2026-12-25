"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  CircleAlert,
  CircleCheck,
  Clock,
  FileKey2,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type BlueprintView, DIFFICULTIES, type PaperSubjects, QUESTION_TYPE_LABEL, type QuestionPaperSummary, type QuestionPaperView } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Skeleton,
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
import { BlueprintEditor } from "./blueprint-editor";
import { MixBar, MixLegend, minutesText, num, openPaperFile, subjectHref } from "./shared";

export function BlueprintPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="papers.manage">
      <Blueprint id={id} />
    </RequirePermission>
  );
}

/**
 * A blueprint: the paper's pattern, whether the bank has enough questions
 * for it, and the papers made from it. "Make a paper" draws one from the
 * bank and opens it while its PDFs are made.
 */
function Blueprint({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, reload, setData } = useApi<BlueprintView>(`/papers/blueprints/${id}`);
  const [editing, setEditing] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [making, setMaking] = React.useState(false);
  // the chapters, for the editor
  const subjects = useApi<PaperSubjects>(editing ? "/papers/subjects" : null);
  const queued = data?.recent.some((p) => p.status === "queued") ?? false;

  React.useEffect(() => {
    if (!queued) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [queued, reload]);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.id !== id)
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-32" />
        <Skeleton className="mb-6 h-8 w-64" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Skeleton className="h-80" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );

  const b = data;
  const pair = { classId: b.class.id, subjectId: b.subject.id, className: b.class.name, subjectName: b.subject.name };
  const short = b.supply.filter((r) => r.short > 0);
  const chapters = subjects.data?.classes.find((k) => k.id === b.class.id)?.subjects.find((s) => s.id === b.subject.id)?.chapters ?? null;
  const mixCounts = Object.fromEntries(DIFFICULTIES.map((d) => [d, b.mix[d]])) as typeof b.mix;

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link href={subjectHref(b.class.id, b.subject.id, "blueprints")} className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> {b.class.name} {b.subject.name}
          </Link>
        }
        title={b.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {num(b.totalMarks)} marks · {pluralize(b.questions, "question")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5" /> {minutesText(b.minutes)}
            </span>
            {b.ready ? (
              <Badge tone="success" dot>
                Bank has enough
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                Bank is short
              </Badge>
            )}
          </span>
        }
        actions={
          <div className="flex gap-2">
            <Button onClick={() => setMaking(true)} disabled={!b.ready}>
              <Sparkles className="size-4" /> Make a paper
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil className="size-4" /> Change blueprint
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setRemoving(true)} className="text-danger focus:text-danger">
                  <Trash2 className="size-4" /> Remove blueprint
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      {short.length > 0 && (
        <Note tone="warning" className="mb-6" title={`The bank is short for ${pluralize(short.length, "section")}`}>
          {short.map((r) => `${r.title} needs ${r.needed} and the bank has ${r.available}`).join("; ")}.{" "}
          <Link href={subjectHref(b.class.id, b.subject.id)} className="font-medium underline underline-offset-2">
            Add questions
          </Link>
          , or ask for fewer.
        </Note>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {/* the pattern */}
          <Card className="overflow-hidden">
            <div className="border-b px-5 py-3.5">
              <h2 className="font-semibold">The pattern</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-5 py-2 font-medium">Section</th>
                    <th className="px-3 py-2 font-medium">Kind of question</th>
                    <th className="px-3 py-2 text-right font-medium">Questions</th>
                    <th className="px-3 py-2 text-right font-medium">Marks</th>
                    <th className="px-5 py-2 text-right font-medium">In the bank</th>
                  </tr>
                </thead>
                <tbody>
                  {b.sections.map((s, i) => {
                    const supply = b.supply[i];
                    const ok = !supply || supply.short === 0;
                    return (
                      <tr key={s.title} className="border-b last:border-b-0">
                        <td className="px-5 py-3 font-medium">{s.title}</td>
                        <td className="px-3 py-3 text-muted-foreground">{QUESTION_TYPE_LABEL[s.type]}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {s.count} <span className="text-muted-foreground">× {num(s.marks)}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums">{num(s.count * s.marks)}</td>
                        <td className="px-5 py-3 text-right">
                          {supply && (
                            <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", ok ? "text-success" : "text-danger")}>
                              {ok ? <CircleCheck className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
                              {ok ? `${supply.available} to draw from` : `${supply.available} of ${supply.needed}`}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/30 font-medium">
                    <td className="px-5 py-2.5" colSpan={2}>
                      Total
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{b.questions}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{num(b.totalMarks)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            {b.instructions && (
              <div className="border-t px-5 py-4">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Instructions on the paper</p>
                <p className="whitespace-pre-wrap text-sm">{b.instructions}</p>
              </div>
            )}
          </Card>

          {/* the papers */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
              <h2 className="font-semibold">Papers made</h2>
              {b.papers > b.recent.length && (
                <span className="text-xs text-muted-foreground">
                  The last {b.recent.length} of {b.papers}
                </span>
              )}
            </div>
            {b.recent.length === 0 ? (
              <EmptyState
                compact
                icon={FileText}
                title="No papers yet"
                description={b.ready ? "Make one: it takes a few seconds, with its answer key." : "Once the bank has enough questions, make one here."}
                action={
                  b.ready && (
                    <Button onClick={() => setMaking(true)}>
                      <Sparkles className="size-4" /> Make a paper
                    </Button>
                  )
                }
              />
            ) : (
              <ul className="divide-y">
                {b.recent.map((p) => (
                  <PaperRow key={p.id} p={p} onChanged={reload} />
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* aside */}
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">How hard</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Each section is drawn as near this as the bank allows.</p>
            <MixBar mix={mixCounts} className="mt-3 h-2.5" />
            <MixLegend mix={mixCounts} suffix="%" className="mt-2.5" />
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold">Chapters</h2>
            {b.chapters.length ? (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {b.chapters.map((ch) => (
                  <li key={ch.id} className="rounded-full border px-2.5 py-0.5 text-xs">
                    {ch.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Every chapter of the syllabus.</p>
            )}
          </Card>
          <Card className="p-5 text-sm text-muted-foreground">
            <p>
              Papers skip the questions the last three papers used where the bank allows, so each one is fresh. A paper keeps its questions even when the bank
              changes later.
            </p>
          </Card>
        </div>
      </div>

      <MakePaper open={making} onOpenChange={setMaking} blueprint={b} onMade={(p) => router.push(`/papers/${p.id}`)} />
      <BlueprintEditor
        open={editing && chapters !== null}
        onOpenChange={setEditing}
        pair={pair}
        chapters={chapters ?? []}
        blueprint={b}
        onSaved={(saved) => setData(saved)}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${b.name}?`}
        description={
          b.papers
            ? `The ${pluralize(b.papers, "paper")} made from it and their PDFs go too. The questions stay in the bank.`
            : "The questions stay in the bank. This can't be undone."
        }
        confirmLabel="Remove blueprint"
        onConfirm={async () => {
          await api.delete(`/papers/blueprints/${b.id}`);
          toast.success("Blueprint removed");
          router.push(subjectHref(b.class.id, b.subject.id, "blueprints"));
        }}
      />
    </div>
  );
}

/** One paper made from the blueprint, with its PDFs. */
export function PaperRow({ p, onChanged }: { p: QuestionPaperSummary; onChanged: () => void }) {
  const [removing, setRemoving] = React.useState(false);
  const remake = async () => {
    try {
      await api.post(`/papers/${p.id}/remake`, {});
      toast.success("Making the PDFs again");
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <Link href={`/papers/${p.id}`} className="font-medium hover:text-primary-ink hover:underline">
          {p.title}
        </Link>
        <p className="text-xs text-muted-foreground">
          {formatDateTime(p.createdAt)}
          {p.createdBy && ` · ${p.createdBy}`} · {num(p.totalMarks)} marks · No. {p.seed}
        </p>
      </div>
      {p.status === "queued" ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Making the PDFs
        </span>
      ) : p.status === "failed" ? (
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-danger">
            <CircleAlert className="size-3.5" /> PDFs failed
          </span>
          <Button size="sm" variant="outline" onClick={remake}>
            <RefreshCw className="size-3.5" /> Try again
          </Button>
        </span>
      ) : (
        <span className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => void openPaperFile(p.id, "paper")}>
            <FileText className="size-3.5" /> Paper
          </Button>
          <Button size="sm" variant="outline" onClick={() => void openPaperFile(p.id, "key")}>
            <FileKey2 className="size-3.5" /> Answer key
          </Button>
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${p.title}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/papers/${p.id}`}>
              <FileText className="size-4" /> Look through it
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={remake} disabled={p.status === "queued"}>
            <RefreshCw className="size-4" /> Make the PDFs again
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setRemoving(true)} className="text-danger focus:text-danger">
            <Trash2 className="size-4" /> Remove paper
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${p.title}?`}
        description="The paper and its answer key go, PDFs and all. The questions stay in the bank."
        confirmLabel="Remove paper"
        onConfirm={async () => {
          await api.delete(`/papers/${p.id}`);
          toast.success("Paper removed");
          setRemoving(false);
          onChanged();
        }}
      />
    </li>
  );
}

/** Name the paper and draw it; a seed from an earlier paper draws that paper again. */
function MakePaper({
  open,
  onOpenChange,
  blueprint,
  onMade,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  blueprint: BlueprintView;
  onMade: (p: QuestionPaperView) => void;
}) {
  const [title, setTitle] = React.useState(blueprint.name);
  const [seed, setSeed] = React.useState("");
  const [again, setAgain] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTitle(blueprint.name.replace(/\s+pattern$/i, " examination"));
      setSeed("");
      setAgain(false);
      setErr(null);
    }
  }

  const make = async () => {
    const t = title.trim();
    if (t.length < 2) {
      setErr("Give the paper a title, like Half-yearly examination.");
      return;
    }
    const s = again ? Number(seed) : undefined;
    if (again && (!s || !Number.isInteger(s) || s < 1)) {
      setErr("Enter the earlier paper's number, shown next to it in the list, or turn this off.");
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const p = await api.post<QuestionPaperView>(`/papers/blueprints/${blueprint.id}/generate`, { title: t, ...(s ? { seed: s } : {}) });
      toast.success("Paper drawn. Its PDFs will be ready in a moment.");
      onOpenChange(false);
      onMade(p);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Make a paper</DialogTitle>
          <DialogDescription>
            {num(blueprint.totalMarks)} marks, {pluralize(blueprint.questions, "question")} from the {blueprint.class.name} {blueprint.subject.name} bank, with
            an answer key.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(ev) => {
            ev.preventDefault();
            void make();
          }}
        >
          <Field label="Title on the paper" htmlFor="paper-title">
            <Input id="paper-title" value={title} onChange={(ev) => setTitle(ev.target.value)} autoFocus />
          </Field>
          <div className="rounded-xl border p-3">
            <label className="flex items-start gap-2.5 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={again} onChange={(ev) => setAgain(ev.target.checked)} />
              <span>
                <span className="font-medium">Draw an earlier paper again</span>
                <span className="block text-xs text-muted-foreground">
                  Each paper has a number; the same number draws the same questions while the bank is unchanged.
                </span>
              </span>
            </label>
            {again && (
              <Input
                className="mt-2.5"
                inputMode="numeric"
                value={seed}
                onChange={(ev) => setSeed(ev.target.value.replace(/\D/g, ""))}
                placeholder="Paper number, like 4821"
                aria-label="Paper number"
              />
            )}
          </div>
          {err && (
            <p role="alert" className="text-sm text-danger">
              {err}
            </p>
          )}
          <button type="submit" hidden />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void make()} loading={busy}>
            <Sparkles className="size-4" /> Make paper
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
