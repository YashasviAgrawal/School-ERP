"use client";
import * as React from "react";
import { BookCopy, Search, Sparkles } from "lucide-react";
import type { SyllabusDetail, TemplateDetail, TemplateSummary } from "@erp/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { weeksLabel } from "./shared";

/**
 * Pick a shared template and copy it into the class's syllabus for the
 * subject. The ones for this class and subject come first; the copy is the
 * school's own to change afterwards.
 */
export function TemplatePicker({
  open,
  onOpenChange,
  classId,
  subjectId,
  title,
  replacing,
  onAdopted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  classId: string;
  subjectId: string;
  /** "Class 6 Mathematics" */
  title: string;
  /** chapters in the syllabus it would replace, if any */
  replacing: number;
  onAdopted: (d: SyllabusDetail) => void;
}) {
  const [q, setQ] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [picked, setPicked] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // search as the person types, a moment after they stop
  React.useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const list = useApi<TemplateSummary[]>(open ? "/syllabus/templates" : null, { classId, subjectId, q: term || undefined });
  const items = list.data ?? [];
  const chosen = picked ?? items.find((t) => t.match)?.id ?? null;
  const preview = useApi<TemplateDetail>(open && chosen ? `/syllabus/templates/${chosen}` : null, { classId, subjectId });

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQ("");
      setTerm("");
      setPicked(null);
      setError(null);
    }
  }

  const adopt = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const d = await api.post<SyllabusDetail>(`/syllabus/classes/${classId}/subjects/${subjectId}/adopt`, { templateId: chosen });
      toast.success(`${title}'s syllabus is set from ${d.template?.title ?? "the template"}`);
      onAdopted(d);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fits = items.filter((t) => t.match).length;
  const p = preview.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Start {title} from a template</DialogTitle>
          <DialogDescription>
            The chapters, topics and planned weeks are copied into the class&apos;s syllabus. Change anything afterwards: the copy is the school&apos;s own.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by book, class or subject"
                className="pl-9"
                aria-label="Search templates"
              />
            </div>
            <div className="max-h-[52vh] space-y-1.5 overflow-y-auto pr-1" role="listbox" aria-label="Templates">
              {!list.data ? (
                [0, 1, 2].map((i) => <Skeleton key={i} className="h-[74px]" />)
              ) : items.length === 0 ? (
                <EmptyState
                  compact
                  icon={BookCopy}
                  title="No templates found"
                  description={term ? "Try another word." : "Write the syllabus from scratch instead."}
                />
              ) : (
                items.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="option"
                    aria-selected={chosen === t.id}
                    onClick={() => setPicked(t.id)}
                    className={cn(
                      "w-full rounded-xl border bg-card px-3.5 py-3 text-left transition hover:border-primary-ink/40",
                      chosen === t.id && "border-primary-ink bg-primary/5 ring-2 ring-primary-ink/15",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium leading-snug">{t.title}</span>
                      {t.match && (
                        <Badge tone="success" className="shrink-0">
                          <Sparkles /> Fits
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {t.board} · {t.className} · {t.subject}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {pluralize(t.chapterCount, "chapter")} · {pluralize(t.topicCount, "topic")} · {weeksLabel(t.weeks)}
                    </div>
                  </button>
                ))
              )}
            </div>
            {list.data && !term && (
              <p className="text-xs text-muted-foreground">
                {fits ? `${pluralize(fits, "template")} made for ${title}.` : `None made for ${title} yet; any can be adapted.`}
              </p>
            )}
          </div>

          <div className="min-w-0 rounded-xl border bg-muted/30 p-4">
            {!chosen ? (
              <EmptyState compact icon={BookCopy} title="Pick a template" description="Its chapters and weeks show here before anything is copied." />
            ) : !p || p.id !== chosen ? (
              <div className="space-y-2">
                <Skeleton className="h-6 w-2/3" />
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-9" />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="font-semibold">{p.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.board} · {p.className} · {p.subject} · {pluralize(p.chapterCount, "chapter")}, {pluralize(p.topicCount, "topic")}, {weeksLabel(p.weeks)}
                  </div>
                  {p.notes && <p className="mt-2 text-sm text-muted-foreground">{p.notes}</p>}
                </div>
                <ol className="max-h-[42vh] space-y-1 overflow-y-auto pr-1">
                  {p.chapters.map((ch, i) => (
                    <li key={i}>
                      {ch.unit && (i === 0 || p.chapters[i - 1]!.unit !== ch.unit) && (
                        <div className="mb-1 mt-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{ch.unit}</div>
                      )}
                      <div className="flex items-start gap-3 rounded-lg bg-card px-3 py-2 shadow-soft">
                        <span className="mt-0.5 w-5 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium">{ch.title}</div>
                          <div className="truncate text-xs text-muted-foreground">{ch.topics.join(" · ")}</div>
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{weeksLabel(ch.weeks)}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>

        {replacing > 0 && (
          <Note tone="warning">
            This replaces the class&apos;s current syllabus ({pluralize(replacing, "chapter")}). Nothing has been taught from it yet, so nothing is lost.
          </Note>
        )}
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={adopt} disabled={!chosen || busy}>
            {busy ? "Copying…" : "Use this template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
