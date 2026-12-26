"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpen, CircleCheck, FileQuestion, LayoutTemplate, Plus, TriangleAlert } from "lucide-react";
import type { BlueprintSummary, BlueprintView, PaperSubjects } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Select, Skeleton, cn, pluralize } from "@erp/ui";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { BlueprintEditor } from "./blueprint-editor";
import { QuestionBank } from "./question-bank";
import type { Pair } from "./question-dialog";
import { minutesText, num } from "./shared";

type Tab = "questions" | "blueprints";
type Subject = PaperSubjects["classes"][number]["subjects"][number];

export function PapersPage() {
  return (
    <RequirePermission permission="papers.manage">
      <Papers />
    </RequirePermission>
  );
}

/**
 * The question bank and exam paper engine: pick a class's subject, keep its
 * bank of questions, and make papers from blueprints. Teachers see the
 * subjects they teach; the exam office sees every one.
 */
function Papers() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { me } = useSession();
  const everyClass = me?.permissions["papers.manage"] === "all";
  const { data, error, reload } = useApi<PaperSubjects>("/papers/subjects");

  const [sel, setSel] = React.useState({
    class: params.get("class") ?? "",
    subject: params.get("subject") ?? "",
    tab: (params.get("tab") as Tab) ?? "questions",
  });
  // the latest choice at once, so two quick clicks don't undo each other
  const latest = React.useRef(sel);
  const go = (next: Partial<typeof sel>) => {
    const merged = { ...latest.current, ...next };
    latest.current = merged;
    setSel(merged);
    const p = new URLSearchParams();
    if (merged.class) p.set("class", merged.class);
    if (merged.subject) p.set("subject", merged.subject);
    if (merged.tab !== "questions") p.set("tab", merged.tab);
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const header = (
    <PageHeader
      eyebrow="Exams"
      title="Question papers"
      description="A bank of questions for each subject, by chapter and how hard they are. A blueprint is the pattern of a paper; make a paper and its answer key from it in one click."
    />
  );

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div>
        {header}
        <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <Skeleton className="hidden h-96 lg:block" />
          <div className="space-y-3">
            <Skeleton className="h-10 w-72" />
            <Skeleton className="h-28" />
            <Skeleton className="h-64" />
          </div>
        </div>
      </div>
    );

  const all = data.classes.flatMap((k) => k.subjects.map((s) => ({ k, s })));
  if (!all.length)
    return (
      <div>
        {header}
        <Card>
          <EmptyState
            icon={BookOpen}
            title="No subjects to write for"
            description={
              everyClass
                ? "Give the classes their subjects under Subjects first."
                : "Your subjects show here once you're down to teach a class, as its subject teacher or on the timetable."
            }
            action={
              everyClass ? (
                <Button asChild variant="outline">
                  <Link href="/subjects">Subjects</Link>
                </Button>
              ) : undefined
            }
          />
        </Card>
      </div>
    );

  const chosen =
    all.find((x) => x.k.id === sel.class && x.s.id === sel.subject) ??
    all.find((x) => x.k.id === sel.class) ??
    all.find((x) => x.s.questions > 0 || x.s.blueprints > 0) ??
    all[0]!;
  const pair: Pair = { classId: chosen.k.id, subjectId: chosen.s.id, className: chosen.k.name, subjectName: chosen.s.name };
  const tab: Tab = sel.tab === "blueprints" ? "blueprints" : "questions";
  const tabs: { v: Tab; label: string; count: number }[] = [
    { v: "questions", label: "Question bank", count: chosen.s.questions },
    { v: "blueprints", label: "Blueprints & papers", count: chosen.s.blueprints },
  ];

  return (
    <div>
      {header}
      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <SubjectPicker
          data={data}
          chosen={{ classId: chosen.k.id, subjectId: chosen.s.id }}
          onChoose={(classId, subjectId) => go({ class: classId, subject: subjectId })}
        />

        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                {chosen.k.name} · {chosen.s.name}
              </h2>
              <p className="text-sm text-muted-foreground">
                {chosen.s.chapters.length ? `${pluralize(chosen.s.chapters.length, "chapter")} in the syllabus` : "No syllabus yet"}
                {chosen.s.papers > 0 && ` · ${pluralize(chosen.s.papers, "paper")} made`}
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Show">
              {tabs.map((t) => (
                <button
                  key={t.v}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.v}
                  onClick={() => go({ tab: t.v })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition",
                    tab === t.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[11px] tabular-nums",
                      tab === t.v ? "bg-primary-soft text-primary-soft-foreground" : "bg-background/60",
                    )}
                  >
                    {t.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {!chosen.s.chapters.length && (
            <Note className="mb-4" title={`${chosen.k.name} ${chosen.s.name} has no syllabus yet`}>
              Questions can still be added. Set its chapters under Syllabus &amp; pacing to sort questions by chapter and pick chapters for a paper.
            </Note>
          )}

          {tab === "questions" ? (
            <QuestionBank key={`${pair.classId}:${pair.subjectId}`} pair={pair} chapters={chosen.s.chapters} onChanged={reload} />
          ) : (
            <Blueprints
              key={`${pair.classId}:${pair.subjectId}`}
              pair={pair}
              subject={chosen.s}
              onChanged={reload}
              onAddQuestions={() => go({ tab: "questions" })}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SubjectPicker({
  data,
  chosen,
  onChoose,
}: {
  data: PaperSubjects;
  chosen: { classId: string; subjectId: string };
  onChoose: (classId: string, subjectId: string) => void;
}) {
  // keep the chosen subject in sight in a long list
  const box = React.useRef<HTMLDivElement>(null);
  const key = `${chosen.classId}:${chosen.subjectId}`;
  React.useEffect(() => {
    const c = box.current;
    const el = c?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!c || !el) return;
    if (el.offsetTop < c.scrollTop || el.offsetTop + el.offsetHeight > c.scrollTop + c.clientHeight) c.scrollTop = el.offsetTop - c.clientHeight / 3;
  }, [key]);
  return (
    <>
      <div className="lg:hidden">
        <Select
          value={`${chosen.classId}:${chosen.subjectId}`}
          onChange={(ev) => {
            const [c, s] = ev.target.value.split(":");
            onChoose(c!, s!);
          }}
          aria-label="Class and subject"
        >
          {data.classes.map((k) => (
            <optgroup key={k.id} label={k.name}>
              {k.subjects.map((s) => (
                <option key={s.id} value={`${k.id}:${s.id}`}>
                  {k.name} {s.name} · {pluralize(s.questions, "question")}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
      <nav aria-label="Classes and subjects" className="hidden lg:block">
        <Card ref={box} className="max-h-[calc(100dvh-10rem)] overflow-y-auto p-1.5 lg:sticky lg:top-20">
          {data.classes.map((k) => (
            <div key={k.id} className="mb-1 last:mb-0">
              <p className="px-3 pb-1 pt-2 text-caption text-muted-foreground">{k.name}</p>
              <ul className="space-y-0.5">
                {k.subjects.map((s) => {
                  const on = k.id === chosen.classId && s.id === chosen.subjectId;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => onChoose(k.id, s.id)}
                        aria-current={on ? "true" : undefined}
                        className={cn("w-full rounded-lg px-3 py-1.5 text-left transition", on ? "bg-primary/10" : "hover:bg-muted/60")}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className={cn("truncate text-sm font-medium", on && "text-primary-ink", !s.questions && !on && "text-muted-foreground")}>
                            {s.name}
                          </span>
                          {s.questions > 0 && <span className="text-xs tabular-nums text-muted-foreground">{s.questions}</span>}
                        </span>
                        {s.blueprints > 0 && <span className="block text-[11px] text-muted-foreground">{pluralize(s.blueprints, "blueprint")}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </Card>
      </nav>
    </>
  );
}

/* ----------------------------------------------------------- blueprints */

function Blueprints({ pair, subject, onChanged, onAddQuestions }: { pair: Pair; subject: Subject; onChanged: () => void; onAddQuestions: () => void }) {
  const router = useRouter();
  const { data, error, reload } = useApi<BlueprintSummary[]>("/papers/blueprints", { classId: pair.classId, subjectId: pair.subjectId });
  const [making, setMaking] = React.useState(false);

  const editor = (
    <BlueprintEditor
      open={making}
      onOpenChange={setMaking}
      pair={pair}
      chapters={subject.chapters}
      onSaved={(b: BlueprintView) => {
        onChanged();
        router.push(`/papers/blueprints/${b.id}`);
      }}
    />
  );

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
    );

  if (!data.length)
    return (
      <Card>
        <EmptyState
          icon={LayoutTemplate}
          title="No blueprints yet"
          description="A blueprint is the pattern of a paper: its sections, the chapters it covers and how many easy, medium and hard questions. Make one, then make as many papers from it as you need."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setMaking(true)}>
                <Plus className="size-4" /> New blueprint
              </Button>
              {!subject.questions && (
                <Button variant="outline" onClick={onAddQuestions}>
                  <FileQuestion className="size-4" /> Add questions first
                </Button>
              )}
            </div>
          }
        />
        {editor}
      </Card>
    );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Open a blueprint to make a paper from it, or to see the papers made so far.</p>
        <Button onClick={() => setMaking(true)}>
          <Plus className="size-4" /> New blueprint
        </Button>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {data.map((b) => (
          <li key={b.id}>
            <Link
              href={`/papers/blueprints/${b.id}`}
              className="group block h-full rounded-2xl border bg-card p-5 shadow-soft transition hover:-translate-y-0.5 hover:border-primary-ink/30 "
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
                  <LayoutTemplate className="size-5" />
                </div>
                {b.ready ? (
                  <Badge tone="success">
                    <CircleCheck /> Ready
                  </Badge>
                ) : (
                  <Badge tone="warning">
                    <TriangleAlert /> Bank is short
                  </Badge>
                )}
              </div>
              <p className="mt-3 font-semibold group-hover:text-primary-ink">{b.name}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {num(b.totalMarks)} marks · {pluralize(b.questions, "question")} · {minutesText(b.minutes)}
              </p>
              <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                {b.papers ? `${pluralize(b.papers, "paper")} made` : "No papers yet"} · changed {formatDate(b.updatedAt)}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {editor}
    </div>
  );
}
