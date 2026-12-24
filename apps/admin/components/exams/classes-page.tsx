"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CalendarClock, CircleCheck, FileBarChart2, ListOrdered, Plus, Users } from "lucide-react";
import type { ClassExam, ExamClassesView, MySheets } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, cn, pluralize } from "@erp/ui";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { MyWork, NewExamDialog } from "./exams-page";
import { EXAM_NAMES, SheetBar, dayMonth, examDates } from "./shared";

// Exams, class first (docs/simple-panel.md): the classes as cards, each with
// the exam that matters now and how far its marks are; a class opens its own
// page with results, the exam timetable, question papers, the class
// timetable and the class teacher.

const OVERVIEW = ["exams.manage", "marks.publish", "marks.verify"] as const;

/** The exam a class is busy with: started and results not out, else the next one, else the last one. */
export function currentOf(exams: ClassExam[], today: string): ClassExam | null {
  const set = exams.filter((e) => e.papers > 0);
  return set.find((e) => e.from! <= today && !e.released) ?? set.find((e) => e.from! > today) ?? set.at(-1) ?? null;
}

/** Where an exam stands for a class, in a few words, with a tone for its badge. */
export function examStatus(e: ClassExam, today: string): { label: string; tone: "success" | "warning" | "info" | "neutral" | "primary" } {
  if (!e.papers) return { label: "No timetable yet", tone: "neutral" };
  if (e.released) return { label: "Results out", tone: "success" };
  if (e.from! > today) return { label: `Starts ${dayMonth(e.from!)}`, tone: "info" };
  const done = e.counts.checked + e.counts.published;
  if (e.counts.total > 0 && done === e.counts.total) return { label: "Ready to publish", tone: "primary" };
  return { label: "Marks coming in", tone: "warning" };
}

export function ExamClassesPage() {
  return (
    <RequirePermission permission={[...OVERVIEW, "marks.enter"]}>
      <ExamClasses />
    </RequirePermission>
  );
}

function ExamClasses() {
  const { can } = useSession();
  const router = useRouter();
  const overview = OVERVIEW.some((p) => can(p));
  const { data, error, loading, reload } = useApi<ExamClassesView>(overview ? "/exams/classes" : null);
  const mine = useApi<MySheets>(can("marks.enter") || can("marks.verify") ? "/marks/mine" : null);
  const [adding, setAdding] = React.useState<string | null>(null);
  const manage = can("exams.manage");

  const taken = new Set((data?.exams ?? []).map((e) => e.name.toLowerCase()));
  const suggestions = EXAM_NAMES.filter((n) => !taken.has(n.toLowerCase()));

  return (
    <div>
      <PageHeader
        eyebrow="Exams"
        title="Exams"
        description="Choose a class to see its results, exam timetable and question papers, its timetable and class teacher."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/exams/all">
                <ListOrdered className="size-4" /> All exams
              </Link>
            </Button>
            {manage && (
              <Button onClick={() => setAdding("")}>
                <Plus className="size-4" /> Create an exam
              </Button>
            )}
          </div>
        }
      />

      <div className="space-y-8">
        {(can("marks.enter") || can("marks.verify")) && mine.data && mine.data.toEnter.length + mine.data.toCheck.length + mine.data.upcoming.length > 0 && (
          <MyWork mine={mine.data} error={mine.error} reload={mine.reload} />
        )}

        {overview &&
          (error && !data ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-48 rounded-3xl" />
              ))}
            </div>
          ) : data.classes.length === 0 ? (
            <Card>
              <EmptyState
                icon={FileBarChart2}
                title="No classes to show"
                description={
                  manage ? "Set up classes and their subjects first, under Teachers > Classes and class teachers." : "The sections you teach show here."
                }
              />
            </Card>
          ) : (
            <section aria-labelledby="classes-heading" className={cn("space-y-4 transition-opacity", loading && "opacity-60")}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="classes-heading" className="text-lg font-semibold tracking-tight">
                  Classes, {data.session.name}
                </h2>
                {data.exams.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="text-muted-foreground">This year:</span>
                    {data.exams.map((e) => (
                      <Link
                        key={e.id}
                        href={`/exams/${e.id}`}
                        className="rounded-full border border-border/70 bg-card px-3 py-1 font-medium transition hover:border-primary-ink/40 hover:bg-primary/15"
                      >
                        {e.name}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              {data.exams.length === 0 && manage && (
                <Card className="rounded-3xl p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="font-semibold">No exams this year yet</div>
                      <p className="text-sm text-muted-foreground">Create the year&apos;s exams, then give each class its exam timetable.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.slice(0, 3).map((n) => (
                        <Button key={n} variant="outline" size="sm" onClick={() => setAdding(n)}>
                          <Plus className="size-3.5" /> {n}
                        </Button>
                      ))}
                    </div>
                  </div>
                </Card>
              )}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {data.classes.map((k) => (
                  <ClassCard key={k.id} k={k} today={data.today} />
                ))}
              </div>
            </section>
          ))}
      </div>

      <NewExamDialog
        open={adding !== null}
        initialName={adding ?? ""}
        suggestions={suggestions}
        onOpenChange={(v) => !v && setAdding(null)}
        onSaved={(e) => {
          reload();
          router.push(`/exams/${e.id}`);
        }}
      />
    </div>
  );
}

function ClassCard({ k, today }: { k: ExamClassesView["classes"][number]; today: string }) {
  const e = currentOf(k.exams, today);
  const status = e ? examStatus(e, today) : null;
  const done = e ? e.counts.checked + e.counts.published : 0;
  const out = k.exams.filter((x) => x.released).length;
  return (
    <Link
      href={`/exams/classes/${k.id}`}
      className={cn(
        "group flex min-w-0 flex-col rounded-3xl border border-border/70 bg-card p-5 shadow-soft transition hover:shadow-lifted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        k.students === 0 && "opacity-75",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xl font-semibold tracking-tight">{k.name}</div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
            <Users className="size-3.5 shrink-0" />
            {k.students ? pluralize(k.students, "student") : "No students yet"} · {k.sections.map((s) => s.label).join(", ")}
          </div>
        </div>
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted transition group-hover:rotate-45 group-hover:bg-primary group-hover:text-primary-foreground">
          <ArrowUpRight className="size-4" />
        </span>
      </div>

      <div className="mt-5 flex-1 rounded-2xl bg-muted/60 p-3.5">
        {e ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold">{e.name}</span>
              <Badge tone={status!.tone}>{status!.label}</Badge>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="size-3.5" /> {examDates(e.from, e.to)}
            </div>
            {!e.released && e.counts.total > 0 && e.from! <= today && (
              <div className="mt-3">
                <SheetBar counts={e.counts} />
                <div className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                  {done} of {pluralize(e.counts.total, "mark sheet")} checked
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-sm text-muted-foreground">No exam timetable for this class yet.</div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <CircleCheck className={cn("size-3.5", out ? "text-success" : "")} />
        {out ? `Results out for ${pluralize(out, "exam")}` : "No results out yet"}
      </div>
    </Link>
  );
}
