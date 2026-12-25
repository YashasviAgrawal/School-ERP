"use client";
import * as React from "react";
import Link from "next/link";
import { ApiError } from "@erp/api-client";
import { BookCopy, Check, ChevronDown, ChevronLeft, CircleDashed, CircleDot, FilePenLine, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { SectionPace, SyllabusChapter, SyllabusDetail, SyllabusOverview } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  PageHeader,
  Skeleton,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { shortDay } from "../attendance/shared";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { PACE, PaceBadge, PaceBar, SubjectDot, lastTaught, paceLine, plannedBy, weeksLabel } from "./shared";
import { SyllabusEditor } from "./syllabus-editor";
import { TemplatePicker } from "./template-picker";

export function SyllabusPage({ classId, subjectId }: { classId: string; subjectId: string }) {
  return (
    <RequirePermission permission={["syllabus.view", "syllabus.manage", "homework.monitor"]}>
      <Syllabus classId={classId} subjectId={subjectId} />
    </RequirePermission>
  );
}

function Syllabus({ classId, subjectId }: { classId: string; subjectId: string }) {
  // the class's row on the board says whether there is a syllabus, and names the class and subject
  const board = useApi<SyllabusOverview>("/syllabus", { classId });
  const klass = board.data?.classes.find((k) => k.id === classId);
  const row = klass?.subjects.find((s) => s.subject.id === subjectId);
  const path = `/syllabus/classes/${classId}/subjects/${subjectId}`;
  const detail = useApi<SyllabusDetail>(row?.syllabusId ? path : null);
  const [mode, setMode] = React.useState<"view" | "edit" | "new">("view");
  const [picking, setPicking] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);

  const canEdit = board.data?.canEdit ?? false;
  const d = row?.syllabusId ? detail.data : null;
  const name = klass && row ? `${klass.name} ${row.subject.name}` : "";
  const taught = d?.chapters.some((ch) => ch.topics.some((t) => t.taught)) ?? false;

  const saved = (next: SyllabusDetail) => {
    detail.setData(next);
    setMode("view");
    board.reload();
  };

  const back = (
    <Link href="/syllabus" className="inline-flex items-center gap-1 hover:underline">
      <ChevronLeft className="size-3.5" /> Syllabus &amp; pacing
    </Link>
  );

  if (board.error && !board.data) return <ErrorState error={board.error} onRetry={board.reload} />;
  if (detail.error && !detail.data && !(detail.error instanceof ApiError && detail.error.status === 404))
    return <ErrorState error={detail.error} onRetry={detail.reload} />;
  if (board.data && !row) return <ErrorState error={new ApiError(404, "NOT_FOUND", "Not found")} />;
  if (!board.data || !row || !klass || (row.syllabusId && !d)) {
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-40" />
        <Skeleton className="mb-6 h-8 w-72" />
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const title = (
    <span className="inline-flex items-center gap-2.5">
      <SubjectDot name={row.subject.name} className="size-3" />
      {row.subject.name}
      <span className="font-normal text-muted-foreground">· {klass.name}</span>
    </span>
  );

  if (mode !== "view")
    return (
      <div>
        <PageHeader
          eyebrow={back}
          title={title}
          description={
            mode === "new"
              ? "Write the chapters in teaching order, the weeks each should take and its topics. Teachers tick topics off in the daily log."
              : "Rename, reorder and re-plan freely. Topics already taught keep their link to the daily log, so they can be moved but not removed."
          }
        />
        <SyllabusEditor path={path} title={name} detail={mode === "edit" ? d! : null} onSaved={saved} onCancel={() => setMode("view")} />
      </div>
    );

  if (!d)
    return (
      <div>
        <PageHeader eyebrow={back} title={title} description={`${klass.name} has no ${row.subject.name} syllabus yet.`} />
        {canEdit ? (
          <div className="grid gap-4 md:grid-cols-2">
            <ChoiceCard
              icon={BookCopy}
              title="Start from a template"
              description="Take a board's book, chapters and planned weeks as they are, then adjust them. The quickest way."
              onClick={() => setPicking(true)}
              primary
            />
            <ChoiceCard
              icon={FilePenLine}
              title="Write it from scratch"
              description="List the chapters in teaching order, with the weeks each should take and its topics."
              onClick={() => setMode("new")}
            />
          </div>
        ) : (
          <Card>
            <EmptyState
              icon={CircleDashed}
              title="No syllabus yet"
              description={`The school hasn't planned ${name} yet. Lessons can still be logged; pacing starts once a syllabus is in.`}
            />
          </Card>
        )}
        <TemplatePicker
          open={picking}
          onOpenChange={setPicking}
          classId={classId}
          subjectId={subjectId}
          title={name}
          replacing={0}
          onAdopted={(next) => {
            board.reload();
            detail.setData(next);
          }}
        />
      </div>
    );

  const total = d.chapters.reduce((n, ch) => n + ch.weeks, 0);
  const expected = d.sections[0]?.pace.expected?.id ?? null;

  return (
    <div>
      <PageHeader
        eyebrow={back}
        title={title}
        description={
          <>
            {d.template ? `From the ${d.template.board} template ${d.template.title}` : "The school's own syllabus"} · {pluralize(d.chapters.length, "chapter")}
            {", "}
            {weeksLabel(total)} of about {weeksLabel(d.weeksInYear)} in the year · teaching {d.startsOnSet ? "from" : "since"} {shortDay(d.startsOn)}
          </>
        }
        actions={
          canEdit && (
            <>
              <Button onClick={() => setMode("edit")}>
                <Pencil /> Edit syllabus
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setPicking(true)} disabled={taught}>
                    <BookCopy /> Replace from a template
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setRemoving(true)} disabled={taught} className="text-danger focus:text-danger">
                    <Trash2 /> Remove the syllabus
                  </DropdownMenuItem>
                  {taught && (
                    <p className="max-w-60 px-2 py-1.5 text-xs text-muted-foreground">
                      Lessons have been logged from it, so it can be edited but not replaced or removed.
                    </p>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )
        }
      />

      <section aria-labelledby="sections" className="mb-8">
        <h2 id="sections" className="sr-only">
          Sections
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {d.sections.map((p) => (
            <SectionCard key={p.section.id} p={p} today={board.data!.today} />
          ))}
        </div>
      </section>

      <section aria-labelledby="chapters">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="chapters" className="text-sm font-semibold">
            Chapters
          </h2>
          <p className="text-xs text-muted-foreground">Each chapter&apos;s date is when the plan has it finished, counted in school days from the start.</p>
        </div>
        <ol className="space-y-2">
          {d.chapters.map((ch, i) => (
            <ChapterRow key={ch.id} ch={ch} n={i + 1} prev={d.chapters[i - 1]} sections={d.sections} now={ch.id === expected} />
          ))}
        </ol>
      </section>

      <TemplatePicker
        open={picking}
        onOpenChange={setPicking}
        classId={classId}
        subjectId={subjectId}
        title={name}
        replacing={d.chapters.length}
        onAdopted={(next) => {
          board.reload();
          detail.setData(next);
        }}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${name}'s syllabus?`}
        description="Its chapters and topics go, and the sections have no pace for this subject until a new one is planned."
        confirmLabel="Remove syllabus"
        onConfirm={async () => {
          await api.delete(path);
          toast.success(`${name}'s syllabus removed`);
          detail.setData(() => undefined);
          board.reload();
        }}
      />
    </div>
  );
}

function ChoiceCard({
  icon: Icon,
  title,
  description,
  onClick,
  primary,
}: {
  icon: typeof BookCopy;
  title: string;
  description: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex items-start gap-4 rounded-2xl border bg-card p-5 text-left shadow-soft transition hover:-translate-y-0.5 hover:border-primary-ink/40 hover:shadow-md",
        primary && "border-primary-ink/30 bg-primary/[0.03]",
      )}
    >
      <span
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-xl",
          primary ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        <Icon className="size-5" />
      </span>
      <span>
        <span className="block font-semibold group-hover:text-primary-ink">{title}</span>
        <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

function SectionCard({ p, today }: { p: SectionPace; today: string }) {
  const pace = p.pace;
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-semibold tracking-tight">{p.section.label}</div>
          <div className="text-xs text-muted-foreground">{lastTaught(p.lastTaught, today)}</div>
        </div>
        <PaceBadge status={pace.status} />
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div className="text-2xl font-semibold tabular-nums tracking-tight">{pace.percent}%</div>
        <div className={cn("text-sm font-medium", PACE[pace.status].text)}>{paceLine(pace)}</div>
      </div>
      <PaceBar pace={pace} className="mt-2" />
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Now on</dt>
          <dd className="truncate font-medium">{pace.status === "done" ? "All finished" : (pace.current?.title ?? "–")}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">The plan has</dt>
          <dd className="truncate font-medium">{pace.expected?.title ?? "–"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Weeks done</dt>
          <dd className="font-medium tabular-nums">
            {pace.doneWeeks} <span className="font-normal text-muted-foreground">of {pace.totalWeeks}</span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Topics finished</dt>
          <dd className="font-medium tabular-nums">
            {pace.topicsDone} <span className="font-normal text-muted-foreground">of {pace.topicsTotal}</span>
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function ChapterRow({ ch, n, prev, sections, now }: { ch: SyllabusChapter; n: number; prev?: SyllabusChapter; sections: SectionPace[]; now: boolean }) {
  const labels = sections.map((s) => s.section.label);
  const doneIn = labels.filter((l) => ch.topics.length > 0 && ch.topics.every((t) => t.finishedIn.includes(l)));
  const started = ch.topics.some((t) => t.taught);
  // open where a section that has started is now (one with nothing logged would open the first chapter)
  const current = sections.some((s) => s.lastTaught && s.pace.current?.id === ch.id);
  const [open, setOpen] = React.useState(current || now);
  const all = labels.length > 0 && doneIn.length === labels.length;

  return (
    <li>
      {ch.unit && ch.unit !== prev?.unit && <div className="mb-1.5 mt-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{ch.unit}</div>}
      <Card className={cn("overflow-hidden", now && "ring-1 ring-primary-ink/30")}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-muted/30 sm:px-5"
        >
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
              all ? "bg-success text-white" : started ? "bg-primary/10 text-primary-ink" : "bg-muted text-muted-foreground",
            )}
          >
            {all ? <Check className="size-4" /> : n}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{ch.title}</span>
              {now && <Badge tone="primary">The plan is here</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">
              {pluralize(ch.topics.length, "topic")} · {weeksLabel(ch.weeks)} · {plannedBy(ch.plannedBy)}
            </div>
          </div>
          <div className="hidden shrink-0 flex-wrap justify-end gap-1 sm:flex">
            {labels.map((l) => {
              const done = ch.topics.filter((t) => t.finishedIn.includes(l)).length;
              return (
                <Tooltip key={l} content={`${l}: ${done} of ${ch.topics.length} topics finished`}>
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                      done === ch.topics.length && done > 0
                        ? "bg-success-soft text-success"
                        : done
                          ? "bg-primary/10 text-primary-ink"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {done === ch.topics.length && done > 0 ? (
                      <span className="inline-flex items-center gap-0.5">
                        <Check className="size-3" /> {l}
                      </span>
                    ) : (
                      `${l} ${done}/${ch.topics.length}`
                    )}
                  </span>
                </Tooltip>
              );
            })}
          </div>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", open && "rotate-180")} />
        </button>
        {open && (
          <ul className="divide-y border-t bg-muted/20">
            {ch.topics.length === 0 && <li className="px-5 py-3 text-sm text-muted-foreground">No topics in this chapter yet.</li>}
            {ch.topics.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 pl-[3.75rem] pr-4 sm:pr-5">
                <span className="min-w-0 flex-1 text-sm">{t.title}</span>
                <span className="flex flex-wrap gap-1">
                  {labels.map((l) =>
                    t.finishedIn.includes(l) ? (
                      <span key={l} className="inline-flex items-center gap-0.5 rounded-md bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success">
                        <Check className="size-3" /> {l}
                      </span>
                    ) : (
                      <span key={l} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {l}
                      </span>
                    ),
                  )}
                  {t.taught && !t.finishedIn.length && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary-ink">
                      <CircleDot className="size-3" /> Started
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </li>
  );
}
