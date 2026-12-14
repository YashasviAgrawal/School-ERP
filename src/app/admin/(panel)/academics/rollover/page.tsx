import Link from "next/link";
import { ArrowRight, CalendarRange, Check, ChevronRight, Lock } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { rolloverCopiers, rolloverState, rollNumberRule } from "@/server/core/academics/rollover";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { AcademicsTabs } from "@/components/academics/academics-tabs";
import { CopyStructureForm, CreateNextSessionForm, MakeCurrentButton, RollNumbersForm } from "@/components/academics/rollover-controls";
import { fmtDate, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Year-end rollover" };

type StepState = "done" | "active" | "locked";

function Step({ n, title, state, summary, children }: { n: number; title: string; state: StepState; summary?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="group/step relative flex gap-4 pb-8 last:pb-0">
      <span className="absolute bottom-0 left-[17px] top-10 w-px bg-border group-last/step:hidden" aria-hidden />
      <span
        className={cn(
          "z-10 flex size-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
          state === "done" && "border-success bg-success text-white",
          state === "active" && "border-primary bg-primary text-primary-foreground shadow-[0_0_0_4px_color-mix(in_oklch,var(--brand)_15%,transparent)]",
          state === "locked" && "bg-muted text-muted-foreground",
        )}
      >
        {state === "done" ? <Check className="size-4" /> : state === "locked" ? <Lock className="size-3.5" /> : n}
      </span>
      <div className={cn("min-w-0 flex-1 rounded-2xl border bg-card p-5 shadow-soft", state === "locked" && "opacity-60 shadow-none")}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold tracking-tight">{title}</h2>
          {state === "done" && <Badge tone="success">Done</Badge>}
        </div>
        {summary && <div className="mt-1 text-sm text-muted-foreground">{summary}</div>}
        {children && state !== "locked" && <div className="mt-4">{children}</div>}
      </div>
    </li>
  );
}

export default async function RolloverPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("session.rollover")) return <NoAccess what="the year-end rollover" />;
  const [state, rule] = await withAdmin((tx) => Promise.all([rolloverState(tx, ctx.school.id), rollNumberRule(tx, ctx.school.id)]));
  const header = (
    <PageHeader
      eyebrow="Academics"
      title="Year-end rollover"
      description="Move the school into next year in five steps. This year carries on normally until you make the new session current."
    />
  );

  if (!state.current)
    return (
      <div>
        {header}
        <AcademicsTabs active="rollover" can={(k) => ctx.perms.has(k)} />
        <EmptyState icon={CalendarRange} title="No current session" description="Create this year's session first." action={<Button asChild><Link href="/admin/academics/sessions">Go to sessions</Link></Button>} />
      </div>
    );

  const { current, next, copied, totals } = state;
  const today = todayISO(ctx.school.timeZone);
  const s1: StepState = next ? "done" : "active";
  const s2: StepState = !next ? "locked" : copied && copied.sections > 0 ? "done" : "active";
  const promotionsDone = !!totals && totals.students > 0 && totals.decided === totals.students;
  const s3: StepState = s2 !== "done" ? "locked" : promotionsDone ? "done" : "active";
  const s4: StepState = s2 !== "done" ? "locked" : copied && copied.enrolled > 0 && copied.withoutRollNumber === 0 ? "done" : "active";
  const s5: StepState = !next ? "locked" : "active";
  const undecided = (totals?.students ?? 0) - (totals?.decided ?? 0);
  const lite = (s: NonNullable<typeof next>) => ({ id: s.id, name: s.name, startDate: s.startDate, endDate: s.endDate, status: s.status, students: copied?.enrolled ?? 0, drafts: copied?.draftAssignments ?? 0 });

  return (
    <div>
      {header}
      <AcademicsTabs active="rollover" can={(k) => ctx.perms.has(k)} />

      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border bg-gradient-to-r from-primary/8 to-transparent p-4">
        <Badge tone="success" dot>
          {current.name}
        </Badge>
        <ArrowRight className="size-4 text-muted-foreground" />
        {next ? (
          <Badge tone="info" dot>
            {next.name}
          </Badge>
        ) : (
          <Badge tone="outline">next year</Badge>
        )}
        <p className="text-sm text-muted-foreground">
          {current.name} ends on {fmtDate(current.endDate, "long")}.
        </p>
      </div>

      <ol>
        <Step
          n={1}
          title={next ? `${next.name} is ready` : "Create next year's session"}
          state={s1}
          summary={next ? `${fmtDate(next.startDate)} – ${fmtDate(next.endDate)} · upcoming` : "We suggest dates that follow straight on from this year."}
        >
          {!next && <CreateNextSessionForm suggestion={state.suggestion} />}
        </Step>

        <Step
          n={2}
          title="Copy classes, subjects and teachers"
          state={s2}
          summary={
            copied && next
              ? `${next.name} has ${copied.sections} sections, ${copied.subjects} subjects and ${copied.draftAssignments + copied.activeAssignments} teacher assignments${copied.draftAssignments ? ` (${copied.draftAssignments} drafts)` : ""}.`
              : "Start next year from this year's set-up instead of from scratch."
          }
        >
          {next && (
            <div className="grid gap-4">
              <CopyStructureForm from={current.name} to={next.name} extras={rolloverCopiers().map((c) => ({ key: c.key, label: c.label }))} again={s2 === "done"} />
              {s2 === "done" && (
                <p className="text-sm text-muted-foreground">
                  Adjust next year&apos;s set-up any time: pick <b>{next.name}</b> in the session picker, then open{" "}
                  <Link href="/admin/academics/classes" className="font-medium text-primary hover:underline">
                    Classes
                  </Link>{" "}
                  or{" "}
                  <Link href="/admin/academics/assignments" className="font-medium text-primary hover:underline">
                    Teachers
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
        </Step>

        <Step
          n={3}
          title="Promotions"
          state={s3}
          summary={
            totals && totals.students
              ? `${totals.decided} of ${totals.students} students decided · ${totals.promoted} promoted, ${totals.completed} finishing school, ${totals.detained} detained, ${totals.left} leaving`
              : "No students are enrolled this year."
          }
        >
          {totals && totals.students > 0 && (
            <div className="grid gap-4">
              <Progress value={(totals.decided / totals.students) * 100} color={promotionsDone ? "var(--success)" : undefined} />
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {state.sections.map((s) => {
                  const done = s.total > 0 && s.decided === s.total;
                  const pct = s.total ? Math.round((s.decided / s.total) * 100) : 100;
                  return (
                    <Link
                      key={s.id}
                      href={`/admin/academics/rollover/${s.id}`}
                      className={cn("group/tile flex items-center gap-3 rounded-xl border p-3 transition hover:border-primary/40 hover:bg-primary/5", done && "border-success/30 bg-success-soft/40")}
                    >
                      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full" style={{ background: `conic-gradient(var(--success) ${pct}%, var(--muted) 0)` }} aria-hidden>
                        <span className={cn("flex size-8 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums", done ? "bg-success text-white" : "bg-card")}>
                          {done ? <Check className="size-4" /> : `${pct}%`}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{s.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {!s.total ? "No students" : done ? [s.promoted && `${s.promoted} promoted`, s.completed && `${s.completed} completing`, s.detained && `${s.detained} detained`, s.left && `${s.left} leaving`].filter(Boolean).join(" · ") : `${s.total - s.decided} of ${s.total} to decide`}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground transition group-hover/tile:translate-x-0.5" />
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </Step>

        <Step
          n={4}
          title="Roll numbers"
          state={s4}
          summary={copied && next ? (copied.enrolled ? `${copied.enrolled} students placed in ${next.name}${copied.withoutRollNumber ? ` · ${copied.withoutRollNumber} without a roll number` : " · all numbered"}` : `Nobody is placed in ${next.name} yet — do step 3 first.`) : undefined}
        >
          {next && copied && copied.enrolled > 0 && <RollNumbersForm sessionId={next.id} defaultMode={rule} pendingCount={copied.withoutRollNumber} />}
        </Step>

        <Step
          n={5}
          title={next ? `Make ${next.name} current` : "Make next year current"}
          state={s5}
          summary={
            next
              ? today < next.startDate
                ? `${next.name} starts on ${fmtDate(next.startDate, "long")}. You can switch early — usually on the first working day of the new session.`
                : `${next.name} has started. Switch when you're ready — teachers and parents move with it.`
              : undefined
          }
        >
          {next && (
            <div className="flex flex-wrap items-center gap-4">
              <MakeCurrentButton session={lite(next)} current={{ id: current.id, name: current.name, startDate: current.startDate, endDate: current.endDate, status: "current", students: totals?.students ?? 0, drafts: 0 }} undecided={undecided} />
              {undecided > 0 && <p className="text-sm text-[color-mix(in_oklch,var(--warning)_75%,black)]">{undecided} students still need a decision.</p>}
            </div>
          )}
        </Step>
      </ol>
    </div>
  );
}
