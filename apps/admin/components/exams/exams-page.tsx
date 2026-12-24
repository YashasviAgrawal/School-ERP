"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, CircleCheck, ClipboardCheck, ClipboardPen, FileBarChart2, PenLine, Plus, Scale, Send, Undo2 } from "lucide-react";
import { ExamBody, type ExamSummary, type MySheets, type SheetItem } from "@erp/contracts";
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
  EmptyState,
  Field,
  Input,
  PageHeader,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { EXAM_NAMES, SHEET, SheetBar, SheetLegend, examDates, onDay, stageOf, weightLine } from "./shared";

export function ExamsPage() {
  return (
    <RequirePermission permission={["exams.manage", "marks.publish", "marks.verify", "marks.enter"]}>
      <Exams />
    </RequirePermission>
  );
}

function Exams() {
  const { can } = useSession();
  const router = useRouter();
  const seesExams = can("exams.manage") || can("marks.publish") || can("marks.verify");
  const hasSheets = can("marks.enter") || can("marks.verify");
  const list = useApi<ExamSummary[]>(seesExams ? "/exams" : null);
  const mine = useApi<MySheets>(hasSheets ? "/marks/mine" : null);
  const [adding, setAdding] = React.useState<string | null>(null);
  const manage = can("exams.manage");
  const today = mine.data?.today ?? indiaDay(new Date());

  const exams = list.data ?? [];
  const taken = new Set(exams.map((e) => e.name.toLowerCase()));
  const suggestions = EXAM_NAMES.filter((n) => !taken.has(n.toLowerCase()));

  return (
    <div>
      <PageHeader
        eyebrow="Exams"
        title="All exams"
        description={
          seesExams
            ? "The year's exams and each class's date sheet, marks as teachers enter and check them, and results going out to families."
            : "The marks you enter for your sections, and the sheets waiting for you to check."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {(can("tests.manage") || seesExams || hasSheets) && (
              <Button asChild variant="outline">
                <Link href="/exams/tests">
                  <ClipboardPen className="size-4" /> Class tests
                </Link>
              </Button>
            )}
            {seesExams && (
              <Button asChild variant="outline">
                <Link href="/exams/grading">
                  <Scale className="size-4" /> Grading scale
                </Link>
              </Button>
            )}
            {manage && (
              <Button onClick={() => setAdding("")}>
                <Plus className="size-4" /> New exam
              </Button>
            )}
          </div>
        }
      />

      <div className="space-y-8">
        {hasSheets && <MyWork mine={mine.data} error={mine.error} reload={mine.reload} />}

        {seesExams && (
          <section aria-labelledby="exams-heading">
            {hasSheets && (
              <h2 id="exams-heading" className="mb-3 text-base font-semibold tracking-tight">
                This year&apos;s exams
              </h2>
            )}
            {list.error && !list.data ? (
              <ErrorState error={list.error} onRetry={list.reload} />
            ) : !list.data ? (
              <ListSkeleton rows={3} />
            ) : exams.length === 0 ? (
              <Card>
                <EmptyState
                  icon={FileBarChart2}
                  title="No exams this year yet"
                  description={
                    manage
                      ? "Add the year's exams, then each class's date sheet. Teachers enter marks from the day of each paper."
                      : "Exams show here once the school sets them up."
                  }
                  action={
                    manage && (
                      <div className="flex flex-wrap justify-center gap-2">
                        {suggestions.slice(0, 3).map((n) => (
                          <Button key={n} variant="outline" size="sm" onClick={() => setAdding(n)}>
                            <Plus className="size-3.5" /> {n}
                          </Button>
                        ))}
                      </div>
                    )
                  }
                />
              </Card>
            ) : (
              <div className={cn("space-y-3 transition-opacity", list.loading && "opacity-60")}>
                {exams.map((e) => (
                  <ExamRow key={e.id} e={e} today={today} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <NewExamDialog
        open={adding !== null}
        initialName={adding ?? ""}
        suggestions={suggestions}
        onOpenChange={(v) => !v && setAdding(null)}
        onSaved={(e) => {
          list.reload();
          router.push(`/exams/${e.id}`);
        }}
      />
    </div>
  );
}

function ExamRow({ e, today }: { e: ExamSummary; today: string }) {
  const stage = stageOf(e, today);
  const dates = examDates(e.from, e.to);
  const checked = e.counts.checked + e.counts.published;
  return (
    <Link href={`/exams/${e.id}`} className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Card className="grid gap-x-8 gap-y-4 p-4 transition group-hover:border-primary-ink/40 group-hover:shadow-soft sm:p-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,13rem)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-base font-semibold tracking-tight group-hover:text-primary-ink">{e.name}</h3>
            <ArrowRight className="size-4 shrink-0 -translate-x-1 text-muted-foreground opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <CalendarDays className="size-3.5" />
            {dates ?? "Dates not set"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={stage.tone} dot>
              {stage.label}
            </Badge>
            <span className="text-xs text-muted-foreground">{weightLine(e.weight)}</span>
          </div>
        </div>

        <div className="min-w-0 self-center">
          {e.counts.total ? (
            <>
              <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">Mark sheets</span>
                <span className="tabular-nums text-muted-foreground">
                  {checked} of {e.counts.total} checked
                </span>
              </div>
              <SheetBar counts={e.counts} />
              <SheetLegend counts={e.counts} className="mt-2" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {e.papers ? "Mark sheets appear once classes have sections." : "Add each class's papers to make the date sheet."}
            </p>
          )}
        </div>

        <div className="flex flex-row flex-wrap items-center gap-x-4 gap-y-2 self-center text-sm lg:flex-col lg:items-end">
          <span className="text-muted-foreground">
            {e.classes ? (
              <>
                Results out for <span className="font-medium tabular-nums text-foreground">{e.released}</span> of {pluralize(e.classes, "class", "classes")}
              </>
            ) : (
              "No classes yet"
            )}
          </span>
          {e.datesheetSentAt ? (
            e.datesheetChanged ? (
              <Badge tone="warning">
                <Send /> Changed since sent
              </Badge>
            ) : (
              <Badge tone="success">
                <Send /> Date sheet sent
              </Badge>
            )
          ) : e.papers ? (
            <Badge tone="neutral">
              <Send /> Date sheet not sent
            </Badge>
          ) : null}
        </div>
      </Card>
    </Link>
  );
}

/* ------------------------------------------------------------ my sheets */

export function MyWork({ mine, error, reload }: { mine: MySheets | undefined; error: unknown; reload: () => void }) {
  if (error && !mine) return <ErrorState error={error} onRetry={reload} />;
  if (!mine)
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <ListSkeleton rows={2} />
        <ListSkeleton rows={2} />
      </div>
    );
  const nothing = !mine.toEnter.length && !mine.toCheck.length;
  if (nothing && !mine.upcoming.length && !mine.done.length) return null;
  if (nothing) {
    const next = mine.upcoming[0];
    return (
      <Card className="flex items-center gap-4 p-4 sm:p-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success-soft text-success">
          <CircleCheck className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="font-medium">No marks waiting for you</p>
          <p className="text-sm text-muted-foreground">
            {next
              ? `Next: ${next.section.label} ${next.subject.name} in ${next.exam.name}, ${onDay(next.date, mine.today)}. Marks can be entered from the day it is written.`
              : "Every sheet you enter is in. Checked sheets go out when the principal publishes the results."}
          </p>
        </div>
      </Card>
    );
  }
  return (
    <section aria-labelledby="my-sheets" className="grid gap-4 lg:grid-cols-2">
      <h2 id="my-sheets" className="sr-only">
        Your mark sheets
      </h2>
      <SheetList title="Marks to enter" icon={PenLine} items={mine.toEnter} today={mine.today} empty="Nothing to enter: every paper written so far is in." />
      <SheetList title="Marks to check" icon={ClipboardCheck} items={mine.toCheck} today={mine.today} empty="No sheet is waiting for your check." />
    </section>
  );
}

function SheetList({
  title,
  icon: Icon,
  items,
  today,
  empty,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: SheetItem[];
  today: string;
  empty: string;
}) {
  const [all, setAll] = React.useState(false);
  const shown = all ? items : items.slice(0, 5);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4 text-muted-foreground" />
          {title}
        </h3>
        <Badge tone={items.length ? "primary" : "neutral"}>{items.length}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">{empty}</p>
      ) : (
        <ul className="divide-y">
          {shown.map((s) => (
            <li key={s.id}>
              <Link href={`/exams/sheets/${s.id}`} className="group flex items-center gap-3 px-4 py-3 transition hover:bg-muted/40 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium group-hover:text-primary-ink">
                    {s.section.label} · {s.subject.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.kind === "test" ? `${s.exam.name} (class test)` : s.exam.name} · written {onDay(s.date, today)}
                  </p>
                </div>
                {s.returnNote ? (
                  <Badge tone="danger">
                    <Undo2 /> Sent back
                  </Badge>
                ) : s.status === "open" ? (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {s.entered} of {s.strength}
                  </span>
                ) : (
                  <Badge tone={SHEET[s.status].tone}>{SHEET[s.status].short}</Badge>
                )}
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary-ink" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > 5 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="w-full border-t px-4 py-2.5 text-sm font-medium text-primary-ink hover:bg-muted/40">
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------- new exam */

export function NewExamDialog({
  open,
  onOpenChange,
  onSaved,
  initialName = "",
  suggestions = [],
  exam,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: (e: ExamSummary) => void;
  initialName?: string;
  suggestions?: string[];
  /** to change an exam's name and weight */
  exam?: { id: string; name: string; weight: number };
}) {
  const [name, setName] = React.useState("");
  const [weight, setWeight] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(exam?.name ?? initialName);
      setWeight(exam ? String(exam.weight) : defaultWeight(initialName));
      setErrors({});
    }
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const body = { name, weight: weight.trim() === "" ? 0 : Number(weight) };
    const c = check(ExamBody, body);
    if (!c.ok) return setErrors(c.errors);
    setErrors({});
    setBusy(true);
    try {
      const saved = exam ? await api.patch<ExamSummary>(`/exams/${exam.id}`, c.data) : await api.post<ExamSummary>("/exams", c.data);
      toast.success(exam ? `${saved.name} saved` : `${saved.name} added`);
      onSaved(saved);
      onOpenChange(false);
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <DialogHeader>
            <DialogTitle>{exam ? `Change ${exam.name}` : "New exam"}</DialogTitle>
            <DialogDescription>
              {exam ? "A new name shows on the date sheet, results and report cards." : "Next, add each class's papers to make its date sheet."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Name" error={errors.name} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Half-yearly" autoFocus maxLength={60} />
          </Field>
          {!exam && suggestions.length > 0 && !name && (
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setName(s);
                    setWeight(defaultWeight(s));
                  }}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:border-primary-ink/40 hover:text-primary-ink"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <Field
            label="Weight in the year's result"
            hint="The year's result is the weighted average of the exams with a weight. 0 leaves it out, for a practice test."
            error={errors.weight}
          >
            <div className="relative w-32">
              <Input value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" placeholder="0" className="pr-8" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
            </div>
          </Field>
          {errors._ && <p className="text-sm text-danger">{errors._}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {exam ? "Save" : "Add exam"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Periodic tests usually count 10%, the half-yearly 30% and the annual 50%. */
function defaultWeight(name: string) {
  const n = name.toLowerCase();
  if (n.includes("annual") || n.includes("final")) return "50";
  if (n.includes("half")) return "30";
  if (n.includes("periodic") || n.includes("unit")) return "10";
  return name ? "0" : "";
}
