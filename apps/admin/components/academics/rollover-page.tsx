"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, CircleDashed, GraduationCap, LogOut, PartyPopper, Repeat, Sparkles, TrendingUp, Undo2 } from "lucide-react";
import { type RolloverAction, type RolloverPlan, type RolloverResult, type RolloverSection, type RolloverStudent } from "@erp/contracts";
import { Badge, Button, Card, Checkbox, PageHeader, Progress, Select, Skeleton, Tooltip, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";

export function RolloverPage() {
  return (
    <RequirePermission permission="session.rollover">
      <Rollover />
    </RequirePermission>
  );
}

/** "2026-27" → "2027-28" */
function nextYearName(name: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(name);
  if (!m) return "next year";
  const y = Number(m[1]) + 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

const ACTIONS: { v: RolloverAction; label: string; short: string; icon: typeof TrendingUp; tone: string }[] = [
  { v: "promote", label: "Promote", short: "Promote", icon: TrendingUp, tone: "text-success" },
  { v: "detain", label: "Keep in the same class", short: "Keep", icon: Repeat, tone: "text-warning" },
  { v: "leave", label: "Leaves the school", short: "Leaves", icon: LogOut, tone: "text-danger" },
];

type Move = { studentId: string; action: RolloverAction; sectionId?: string };

function Rollover() {
  const plan = useApi<RolloverPlan>("/academics/rollover");
  const [result, setResult] = React.useState<RolloverResult | null>(null);

  if (result) return <Closed r={result} />;
  if (plan.error) return <ErrorState error={plan.error} onRetry={plan.reload} />;
  const p = plan.data;
  if (!p)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-16 w-96" />
        <Skeleton className="h-24" />
        <Skeleton className="h-96" />
      </div>
    );

  const next = p.to?.name ?? nextYearName(p.from.name);
  const c = p.counts;
  const step = !p.to ? 1 : c.pending > 0 ? 2 : 3;
  const decided = c.students - c.pending;

  return (
    <div>
      <PageHeader
        eyebrow="Students"
        title="Promote to next year"
        description={
          <>
            Move every student on from <span className="font-medium text-foreground">{p.from.name}</span> to{" "}
            <span className="font-medium text-foreground">{next}</span>. Nothing changes for students, parents or teachers until you close the year, and every
            decision can be changed until then.
          </>
        }
      />

      <ol className="mb-6 grid gap-3 md:grid-cols-3" aria-label="Steps">
        {[
          {
            n: 1,
            title: `Set up ${next}`,
            sub: p.to ? (
              <>
                {pluralize(p.to.classes, "class", "classes")} ready ·{" "}
                <Link href={`/classes?year=${p.to.id}`} className="font-medium text-primary-ink hover:underline">
                  Change them
                </Link>
              </>
            ) : (
              "Classes, sections and subjects"
            ),
          },
          { n: 2, title: "Decide for each student", sub: c.students ? `${decided} of ${c.students} decided` : "No students this year" },
          { n: 3, title: `Close ${p.from.name}`, sub: step === 3 ? "Ready when you are" : "After every decision" },
        ].map((s) => {
          const done = s.n < step;
          const active = s.n === step;
          return (
            <li
              key={s.n}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-card p-4 transition",
                active && "border-primary-ink ring-4 ring-primary-ink/10",
                !active && !done && "opacity-70",
              )}
              aria-current={active ? "step" : undefined}
            >
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                  done ? "bg-success text-white" : active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-4" /> : s.n}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{s.title}</span>
                <span className="block truncate text-sm text-muted-foreground">{s.sub}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {!p.to ? (
        <SetUp plan={p} next={next} onDone={(n) => plan.setData(n)} />
      ) : (
        <>
          <Decide plan={p} onChange={(n) => plan.setData(n)} />
          <CloseYear plan={p} onClosed={setResult} />
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------- 1. set up */

function SetUp({ plan, next, onDone }: { plan: RolloverPlan; next: string; onDone: (p: RolloverPlan) => void }) {
  const { can } = useSession();
  const canFees = can("fees.manage");
  const canTeaching = can("syllabus.manage") || can("papers.manage");
  const [copyTeachers, setCopyTeachers] = React.useState(true);
  const [copyFees, setCopyFees] = React.useState(true);
  const [copyTeaching, setCopyTeaching] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const withStudents = plan.sections.filter((s) => s.students.length).length;

  const prepare = async () => {
    setBusy(true);
    try {
      onDone(
        await api.post<RolloverPlan>("/academics/rollover/prepare", { copyTeachers, copyFees: canFees && copyFees, copyTeaching: canTeaching && copyTeaching }),
      );
      toast.success(`${next} is set up`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <div className="grid gap-8 p-6 md:grid-cols-[1fr_18rem] md:p-8">
        <div>
          <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
            <Sparkles className="size-6" />
          </div>
          <h2 className="text-lg font-semibold">Set up {next} from this year</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            We copy this year&apos;s {pluralize(plan.from.classes, "class", "classes")} with their sections, rooms and capacity, and the subjects each class
            studies. Anything already set up for {next} is kept. You can change it all afterwards in Classes and class teachers.
          </p>
          <label className="mt-5 flex max-w-xl cursor-pointer items-start gap-3 rounded-xl border p-4 transition hover:bg-muted/40">
            <Checkbox checked={copyTeachers} onCheckedChange={(v) => setCopyTeachers(v === true)} className="mt-0.5" aria-label="Keep the same teachers" />
            <span>
              <span className="block text-sm font-medium">Keep the same class and subject teachers</span>
              <span className="block text-sm text-muted-foreground">
                Each section of {next} starts with this year&apos;s teachers. Change any of them later.
              </span>
            </span>
          </label>
          {canTeaching && (
            <label className="mt-3 flex max-w-xl cursor-pointer items-start gap-3 rounded-xl border p-4 transition hover:bg-muted/40">
              <Checkbox
                checked={copyTeaching}
                onCheckedChange={(v) => setCopyTeaching(v === true)}
                className="mt-0.5"
                aria-label="Copy syllabi, question banks and paper blueprints"
              />
              <span>
                <span className="block text-sm font-medium">Copy syllabi, question banks and paper blueprints</span>
                <span className="block text-sm text-muted-foreground">
                  Each class keeps its chapters, weeks and topics, and teachers keep their questions and blueprints for next year&apos;s papers. Pacing and the
                  daily log start afresh.
                </span>
              </span>
            </label>
          )}
          {canFees && (
            <label className="mt-3 flex max-w-xl cursor-pointer items-start gap-3 rounded-xl border p-4 transition hover:bg-muted/40">
              <Checkbox checked={copyFees} onCheckedChange={(v) => setCopyFees(v === true)} className="mt-0.5" aria-label="Copy the fee plans as drafts" />
              <span>
                <span className="block text-sm font-medium">Copy the fee plans as drafts</span>
                <span className="block text-sm text-muted-foreground">
                  Each class starts {next} with this year&apos;s instalments and amounts, due a year later. Families see nothing until the accounts office
                  checks them in Fees and publishes them.
                </span>
              </span>
            </label>
          )}
          <Button className="mt-6" onClick={() => void prepare()} loading={busy}>
            Set up {next} <ArrowRight />
          </Button>
        </div>
        <dl className="grid content-start gap-3 rounded-2xl bg-muted/50 p-5 text-sm">
          {[
            ["Classes", plan.from.classes],
            ["Sections", plan.sections.length],
            ["Sections with students", withStudents],
            ["Students to move on", plan.counts.students],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/* --------------------------------------------------------- 2. decide */

function Decide({ plan, onChange }: { plan: RolloverPlan; onChange: (p: RolloverPlan) => void }) {
  const c = plan.counts;
  const [onlyPending, setOnlyPending] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmRest, setConfirmRest] = React.useState(false);
  const sections = plan.sections.filter((s) => s.students.length && (!onlyPending || s.students.some((x) => !x.decision)));

  const send = async (moves: Move[]) => {
    let latest: RolloverPlan | null = null;
    for (let i = 0; i < moves.length; i += 3000) latest = await api.post<RolloverPlan>("/academics/rollover/decisions", { moves: moves.slice(i, i + 3000) });
    if (latest) onChange(latest);
  };
  const undo = async (studentIds: string[]) => onChange(await api.post<RolloverPlan>("/academics/rollover/decisions/undo", { studentIds }));

  // everyone still to decide: promoted, and the last class leaves
  const rest: Move[] = plan.sections.flatMap((s) =>
    s.students.filter((x) => !x.decision).map((x) => ({ studentId: x.studentId, action: s.promoteTo ? ("promote" as const) : ("leave" as const) })),
  );

  return (
    <Card className="mb-6 overflow-hidden">
      <div className="border-b p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Decide for each student</h2>
            <p className="text-sm text-muted-foreground">
              Promote moves a student to the next class; the last class leaves. Change any student, or send them to another section.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant={onlyPending ? "soft" : "outline"} size="sm" onClick={() => setOnlyPending((v) => !v)} aria-pressed={onlyPending}>
              <CircleDashed /> Only sections to decide
            </Button>
            <Button size="sm" disabled={!rest.length} loading={bulkBusy} onClick={() => setConfirmRest(true)}>
              <TrendingUp /> Decide the rest ({rest.length})
            </Button>
          </div>
        </div>
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="font-medium tabular-nums">
              {c.students - c.pending} of {c.students} decided
            </span>
            <Count icon={TrendingUp} tone="text-success" n={c.promote} label="promoted" />
            <Count icon={Repeat} tone="text-warning" n={c.detain} label="kept back" />
            <Count icon={LogOut} tone="text-danger" n={c.leave} label="leaving" />
            {c.pending > 0 && <Count icon={CircleDashed} tone="text-muted-foreground" n={c.pending} label="to decide" />}
          </div>
          <Progress value={c.students ? ((c.students - c.pending) / c.students) * 100 : 100} />
        </div>
      </div>

      {sections.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
            <Check className="size-5" />
          </div>
          <p className="font-medium">{c.students ? "Every student is decided" : "No students this year"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {c.students ? "Close the year below when you're ready." : "Close the year whenever you're ready."}
          </p>
        </div>
      ) : (
        <ul className="divide-y">
          {sections.map((s) => (
            <SectionRow key={s.sectionId} s={s} plan={plan} send={send} undo={undo} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirmRest}
        onOpenChange={setConfirmRest}
        title={`Decide for ${pluralize(rest.length, "student")}?`}
        description="Everyone not yet decided is promoted to the next class, and students in the last class are marked as leaving. Decisions already made stay as they are."
        confirmLabel="Decide the rest"
        tone="default"
        onConfirm={async () => {
          setBulkBusy(true);
          try {
            await send(rest);
            toast.success(`${pluralize(rest.length, "student")} decided`);
          } finally {
            setBulkBusy(false);
          }
        }}
      />
    </Card>
  );
}

function Count({ icon: Icon, tone, n, label }: { icon: typeof TrendingUp; tone: string; n: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <Icon className={cn("size-3.5", tone)} />
      <span className="font-medium tabular-nums text-foreground">{n}</span> {label}
    </span>
  );
}

function SectionRow({
  s,
  plan,
  send,
  undo,
}: {
  s: RolloverSection;
  plan: RolloverPlan;
  send: (moves: Move[]) => Promise<void>;
  undo: (ids: string[]) => Promise<void>;
}) {
  const pending = s.students.filter((x) => !x.decision).length;
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const last = !s.promoteTo;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const all = (action: RolloverAction) =>
    run(`all:${action}`, () => send(s.students.filter((x) => x.decision !== action).map((x) => ({ studentId: x.studentId, action }))));

  const tally = ACTIONS.map((a) => ({ ...a, n: s.students.filter((x) => x.decision === a.v).length })).filter((a) => a.n);

  return (
    <li>
      <div className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", !open && "-rotate-90")} />
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-semibold text-primary-ink">
            {s.label.replace(/\s+/g, "")}
          </span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-1.5 font-medium">
              {s.label}
              <ArrowRight className="size-3.5 text-muted-foreground" />
              {s.promoteTo ? s.promoteTo.label : <span className="text-muted-foreground">leaves the school</span>}
            </span>
            <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              {pluralize(s.students.length, "student")}
              {tally.map((a) => (
                <span key={a.v} className={cn("inline-flex items-center gap-1", a.tone)}>
                  <a.icon className="size-3" /> {a.n} {a.short.toLowerCase()}
                </span>
              ))}
              {pending > 0 && <span>{pending} to decide</span>}
            </span>
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-2 pl-7 md:pl-0">
          {pending === 0 ? (
            <Badge tone="success">
              <Check className="size-3" /> Decided
            </Badge>
          ) : null}
          {last ? (
            <Button
              variant="outline"
              size="sm"
              loading={busy === "all:leave"}
              onClick={() => void all("leave")}
              disabled={s.students.every((x) => x.decision === "leave")}
            >
              <LogOut /> All leave
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              loading={busy === "all:promote"}
              onClick={() => void all("promote")}
              disabled={s.students.every((x) => x.decision === "promote")}
            >
              <TrendingUp /> Promote all to {s.promoteTo!.label}
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div className="border-t bg-muted/20 px-2 pb-2 md:px-6">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-3 py-2.5 font-medium">Student</th>
                <th className="px-3 py-2.5 font-medium">Decision</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Next year</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {s.students.map((x) => (
                <StudentRow key={x.studentId} x={x} s={s} plan={plan} busy={busy === x.studentId} run={run} send={send} undo={undo} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

function StudentRow({
  x,
  s,
  plan,
  busy,
  run,
  send,
  undo,
}: {
  x: RolloverStudent;
  s: RolloverSection;
  plan: RolloverPlan;
  busy: boolean;
  run: (key: string, fn: () => Promise<void>) => Promise<void>;
  send: (moves: Move[]) => Promise<void>;
  undo: (ids: string[]) => Promise<void>;
}) {
  const choose = (action: RolloverAction) => run(x.studentId, () => send([{ studentId: x.studentId, action }]));
  const classes = [...new Set(plan.nextSections.map((n) => n.className))];
  return (
    <tr className="border-t first:border-t-0">
      <td className="px-3 py-2.5">
        <Link href={`/students/${x.studentId}`} className="font-medium hover:underline">
          {x.name}
        </Link>
        <div className="text-xs text-muted-foreground">
          {x.admissionNo}
          {x.rollNo !== null ? ` · Roll ${x.rollNo}` : ""}
        </div>
      </td>
      <td className="px-3 py-2.5">
        <div className={cn("inline-flex rounded-lg bg-muted p-0.5", busy && "opacity-60")} role="radiogroup" aria-label={`Decision for ${x.name}`}>
          {ACTIONS.map((a) => {
            const off = a.v === "promote" && !s.promoteTo;
            const button = (
              <button
                key={a.v}
                type="button"
                role="radio"
                aria-checked={x.decision === a.v}
                disabled={busy || off}
                onClick={() => x.decision !== a.v && void choose(a.v)}
                className={cn(
                  "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed",
                  x.decision === a.v ? "bg-card shadow-soft" : "text-muted-foreground hover:text-foreground",
                  x.decision === a.v && a.tone,
                  off && "opacity-40",
                )}
              >
                <a.icon className="size-3" /> {a.short}
              </button>
            );
            return off ? (
              <Tooltip key={a.v} content="The last class has no next class">
                <span>{button}</span>
              </Tooltip>
            ) : (
              button
            );
          })}
        </div>
      </td>
      <td className="hidden px-3 py-2.5 md:table-cell">
        {x.decision && x.decision !== "leave" ? (
          <Select
            value={x.to?.sectionId ?? ""}
            onChange={(e) => void run(x.studentId, () => send([{ studentId: x.studentId, action: x.decision!, sectionId: e.target.value }]))}
            className="h-8 w-40 text-xs"
            aria-label={`Section next year for ${x.name}`}
            disabled={busy}
          >
            {classes.map((group) => (
              <optgroup key={group} label={group}>
                {plan.nextSections
                  .filter((n) => n.className === group)
                  .map((n) => (
                    <option key={n.sectionId} value={n.sectionId}>
                      {n.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        ) : x.decision === "leave" ? (
          <span className="text-xs text-muted-foreground">Marked as left when the year closes</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CircleDashed className="size-3" /> To decide
          </span>
        )}
      </td>
      <td className="px-1 py-2.5 text-right">
        {x.decision && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Take back the decision for ${x.name}`}
            disabled={busy}
            onClick={() => void run(x.studentId, () => undo([x.studentId]))}
          >
            <Undo2 />
          </Button>
        )}
      </td>
    </tr>
  );
}

/* ---------------------------------------------------------- 3. close */

function CloseYear({ plan, onClosed }: { plan: RolloverPlan; onClosed: (r: RolloverResult) => void }) {
  const [confirm, setConfirm] = React.useState(false);
  const c = plan.counts;
  const ready = c.pending === 0;
  return (
    <Card className={cn("p-6", ready && "border-primary-ink/40")}>
      <div className="flex flex-col gap-5 md:flex-row md:items-center">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
          <GraduationCap className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Close {plan.from.name}</h2>
          <p className="text-sm text-muted-foreground">
            {ready
              ? `${plan.to!.name} becomes the current year: ${c.promote} promoted, ${c.detain} kept in the same class, ${c.leave} leaving.`
              : `${pluralize(c.pending, "student")} still ${c.pending === 1 ? "needs" : "need"} a decision first.`}
          </p>
        </div>
        <Button onClick={() => setConfirm(true)} disabled={!ready}>
          Close the year
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Close ${plan.from.name}?`}
        description={`${plan.to!.name} becomes the current year for everyone, and ${plan.from.name} can no longer be changed.`}
        confirmLabel={`Close ${plan.from.name}`}
        onConfirm={async () => {
          onClosed(await api.post<RolloverResult>("/academics/rollover/close"));
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        <ul className="mt-4 space-y-2 rounded-xl border bg-muted/40 p-4 text-sm">
          <li className="flex gap-2">
            <TrendingUp className="mt-0.5 size-4 shrink-0 text-success" />
            {pluralize(c.promote, "student")} {c.promote === 1 ? "moves" : "move"} up a class, and {c.detain} {c.detain === 1 ? "stays" : "stay"} in the same
            class; roll numbers are given in name order.
          </li>
          <li className="flex gap-2">
            <LogOut className="mt-0.5 size-4 shrink-0 text-danger" />
            {pluralize(c.leave, "student")} {c.leave === 1 ? "is" : "are"} marked as left. Parents with no other child here lose access to the app.
          </li>
        </ul>
      </ConfirmDialog>
    </Card>
  );
}

function Closed({ r }: { r: RolloverResult }) {
  return (
    <div>
      <PageHeader eyebrow="Students" title="Promote to next year" />
      <Card className="overflow-hidden">
        <div className="flex flex-col items-center bg-gradient-to-b from-success-soft/70 to-transparent px-6 pb-8 pt-10 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-success text-white shadow-soft">
            <PartyPopper className="size-7" />
          </div>
          <h2 className="text-xl font-semibold">Welcome to {r.current.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{r.closed.name} is closed and kept as it was.</p>
        </div>
        <dl className="grid grid-cols-3 border-t">
          {[
            ["Promoted", r.promoted],
            ["Kept in the same class", r.detained],
            ["Left the school", r.left],
          ].map(([k, v], i) => (
            <div key={k} className={cn("px-6 py-5", i > 0 && "border-l")}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Note tone="info" className="mt-6" title="Next">
        Check the class teachers and subject teachers for {r.current.name} in Classes and class teachers, and admit new students into it.
      </Note>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="outline" asChild>
          <Link href="/classes">Classes and class teachers</Link>
        </Button>
        <Button asChild>
          <Link href="/students">See the students</Link>
        </Button>
      </div>
    </div>
  );
}
