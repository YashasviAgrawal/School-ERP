"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarDays, Check, ChevronDown, Copy, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { copyDateSheetAction, saveDateSheetAction } from "@/server/modules/assessments/actions";
import type { ExamDetail } from "@/server/modules/assessments/exams";
import { addDays, fmtDate, weekday } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { cn } from "@/lib/utils";

type Cls = ExamDetail["classes"][number];
type Row = { on: boolean; date: string; startTime: string; endTime: string; maxMarks: string; passingMarks: string; syllabus: string; open: boolean };

const blank = (on: boolean): Row => ({ on, date: "", startTime: "", endTime: "", maxMarks: "", passingMarks: "", syllabus: "", open: false });

function initial(c: Cls) {
  return Object.fromEntries(
    c.subjects.map((s) => {
      const p = c.papers.find((x) => x.subjectId === s.id);
      return [
        s.id,
        p
          ? { on: true, date: p.date, startTime: p.startTime?.slice(0, 5) ?? "", endTime: p.endTime?.slice(0, 5) ?? "", maxMarks: fmtMarks(p.maxMarks), passingMarks: p.passingMarks != null ? fmtMarks(p.passingMarks) : "", syllabus: p.syllabus ?? "", open: false }
          : blank(c.papers.length === 0), // a class not started yet: every subject ticked
      ];
    }),
  ) as Record<string, Row>;
}

/** One class's papers: date, time, marks and syllabus for each subject. */
export function DateSheetEditor({ examId, classes, classId, session, published }: { examId: string; classes: Cls[]; classId: string; session: { startDate: string; endDate: string }; published: boolean }) {
  const router = useRouter();
  const cls = classes.find((c) => c.id === classId)!;
  const start = React.useMemo(() => initial(cls), [cls]);
  const [rows, setRows] = React.useState(start);
  const [prev, setPrev] = React.useState(start);
  if (prev !== start) {
    setPrev(start);
    setRows(start);
  }
  const [fill, setFill] = React.useState({ from: "", startTime: "09:00", endTime: "12:00", maxMarks: "80", passingMarks: "27", gap: "1" });
  const [pending, startSave] = React.useTransition();
  const [copyOpen, setCopyOpen] = React.useState(false);
  const dirty = JSON.stringify(Object.entries(rows).map(([k, r]) => [k, { ...r, open: false }])) !== JSON.stringify(Object.entries(start).map(([k, r]) => [k, { ...r, open: false }]));
  const included = cls.subjects.filter((s) => rows[s.id]?.on);
  const set = (id: string, patch: Partial<Row>) => setRows((cur) => ({ ...cur, [id]: { ...cur[id], ...patch } }));

  // quick fill: one paper a day (skipping Sundays) from a start date, same time and marks
  const quickFill = () => {
    if (!fill.from) return toast.error("Pick the date of the first paper.");
    let d = fill.from;
    const gap = Math.max(1, Number(fill.gap) || 1);
    const next = { ...rows };
    for (const s of cls.subjects) {
      const r = next[s.id];
      if (!r.on) continue;
      while (weekday(d) === 0) d = addDays(d, 1);
      next[s.id] = { ...r, date: d, startTime: fill.startTime, endTime: fill.endTime, maxMarks: fill.maxMarks, passingMarks: fill.passingMarks };
      d = addDays(d, gap);
    }
    setRows(next);
  };

  const save = () =>
    startSave(async () => {
      const list = included.map((s) => {
        const r = rows[s.id];
        return { subjectId: s.id, date: r.date, startTime: r.startTime || null, endTime: r.endTime || null, maxMarks: r.maxMarks, passingMarks: r.passingMarks === "" ? null : r.passingMarks, syllabus: r.syllabus || null };
      });
      const missing = included.find((s) => !rows[s.id].date || !rows[s.id].maxMarks);
      if (missing) return void toast.error(`${missing.name}: give it a date and maximum marks.`);
      const res = await saveDateSheetAction(examId, classId, list);
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(`${cls.name} date sheet saved`, { description: published ? "The app and calendar are updated. Families aren't sent another notification." : `${res.data.papers} papers` });
      router.refresh();
    });

  const switchTo = (e: React.MouseEvent) => {
    if (dirty) {
      e.preventDefault();
      toast.warning("Save this class's date sheet first.");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
      <aside>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Classes</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {classes.map((c) => (
            <Link
              key={c.id}
              href={`/admin/exams/${examId}?class=${c.id}`}
              onClick={switchTo}
              scroll={false}
              className={cn(
                "flex shrink-0 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition",
                c.id === classId ? "border-primary bg-primary/5 text-primary" : "bg-card hover:bg-muted",
              )}
            >
              {c.name}
              {c.papers.length ? (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Check className="size-3.5 text-success" />
                  {c.papers.length}
                </span>
              ) : (
                <span className="size-2 rounded-full bg-warning" title="No papers yet" />
              )}
            </Link>
          ))}
        </div>
      </aside>

      <section className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight">{cls.name}</h2>
          <span className="text-sm text-muted-foreground">
            {cls.sections} {cls.sections === 1 ? "section" : "sections"} · {included.length} of {cls.subjects.length} subjects
          </span>
          {dirty && <Badge tone="warning">Not saved</Badge>}
          <div className="ml-auto flex gap-2">
            {classes.length > 1 && (
              <Button variant="outline" size="sm" onClick={() => setCopyOpen(true)} disabled={!cls.papers.length || dirty}>
                <Copy /> Copy to other classes
              </Button>
            )}
          </div>
        </div>

        {!cls.subjects.length ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {cls.name} has no subjects this session.{" "}
            <Link href="/admin/academics/subjects" className="font-medium text-primary hover:underline">
              Add subjects
            </Link>{" "}
            first.
          </div>
        ) : (
          <>
            <details className="group mb-4 rounded-xl border bg-muted/30 p-3 open:bg-muted/40">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium">
                <Wand2 className="size-4 text-primary" /> Quick fill: one paper a day
                <ChevronDown className="ml-auto size-4 transition group-open:rotate-180" />
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
                <Field label="First paper">
                  <Input type="date" value={fill.from} min={session.startDate} max={session.endDate} onChange={(e) => setFill({ ...fill, from: e.target.value })} />
                </Field>
                <Field label="Every">
                  <div className="flex items-center gap-1.5">
                    <Input type="number" min={1} max={7} value={fill.gap} onChange={(e) => setFill({ ...fill, gap: e.target.value })} className="w-16" />
                    <span className="text-xs text-muted-foreground">days</span>
                  </div>
                </Field>
                <Field label="From">
                  <Input type="time" value={fill.startTime} onChange={(e) => setFill({ ...fill, startTime: e.target.value })} />
                </Field>
                <Field label="To">
                  <Input type="time" value={fill.endTime} onChange={(e) => setFill({ ...fill, endTime: e.target.value })} />
                </Field>
                <Field label="Max marks">
                  <Input inputMode="decimal" value={fill.maxMarks} onChange={(e) => setFill({ ...fill, maxMarks: e.target.value })} />
                </Field>
                <Field label="Pass marks">
                  <Input inputMode="decimal" value={fill.passingMarks} onChange={(e) => setFill({ ...fill, passingMarks: e.target.value })} />
                </Field>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">Fills the ticked subjects in order and skips Sundays. Adjust any row after.</p>
                <Button size="sm" variant="outline" onClick={quickFill} disabled={!included.length}>
                  Fill {included.length} papers
                </Button>
              </div>
            </details>

            <div className="overflow-hidden rounded-xl border bg-card shadow-soft">
              <div className="hidden grid-cols-[minmax(9rem,1.3fr)_9.5rem_11rem_5rem_5rem_2rem] items-center gap-2 border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
                <span>Subject</span>
                <span>Date</span>
                <span>Time</span>
                <span>Max</span>
                <span>Pass</span>
                <span />
              </div>
              <ul className="divide-y">
                {cls.subjects.map((s) => {
                  const r = rows[s.id];
                  return (
                    <li key={s.id} className={cn("px-4 py-3", !r.on && "bg-muted/20")}>
                      <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-[minmax(9rem,1.3fr)_9.5rem_11rem_5rem_5rem_2rem]">
                        <label className="col-span-2 flex cursor-pointer items-center gap-2.5 md:col-span-1">
                          <input type="checkbox" checked={r.on} onChange={(e) => set(s.id, { on: e.target.checked })} className="size-4 accent-[var(--primary)]" />
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                          <span className={cn("truncate text-sm font-medium", !r.on && "text-muted-foreground")}>{s.name}</span>
                        </label>
                        {r.on ? (
                          <>
                            <div className="col-span-2 md:col-span-1">
                              <Input type="date" value={r.date} min={session.startDate} max={session.endDate} onChange={(e) => set(s.id, { date: e.target.value })} aria-label={`${s.name} date`} className="h-9" />
                              {r.date && <p className="mt-0.5 text-[11px] text-muted-foreground md:hidden">{fmtDate(r.date, "weekday")}</p>}
                            </div>
                            <div className="col-span-2 flex items-center gap-1 md:col-span-1">
                              <Input type="time" value={r.startTime} onChange={(e) => set(s.id, { startTime: e.target.value })} aria-label={`${s.name} starts`} className="h-9 px-2" />
                              <span className="text-muted-foreground">–</span>
                              <Input type="time" value={r.endTime} onChange={(e) => set(s.id, { endTime: e.target.value })} aria-label={`${s.name} ends`} className="h-9 px-2" />
                            </div>
                            <Input inputMode="decimal" value={r.maxMarks} onChange={(e) => set(s.id, { maxMarks: e.target.value })} aria-label={`${s.name} maximum marks`} placeholder="Max" className="h-9" />
                            <Input inputMode="decimal" value={r.passingMarks} onChange={(e) => set(s.id, { passingMarks: e.target.value })} aria-label={`${s.name} passing marks`} placeholder="Pass" className="h-9" />
                            <button
                              type="button"
                              onClick={() => set(s.id, { open: !r.open })}
                              className={cn("hidden size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted md:flex", (r.open || r.syllabus) && "text-primary")}
                              aria-label={`${s.name} syllabus`}
                              title="Syllabus"
                            >
                              <ChevronDown className={cn("size-4 transition", r.open && "rotate-180")} />
                            </button>
                          </>
                        ) : (
                          <span className="col-span-2 text-xs text-muted-foreground md:col-span-5">No paper in this exam</span>
                        )}
                      </div>
                      {r.on && (r.open || r.syllabus) && (
                        <Textarea
                          value={r.syllabus}
                          onChange={(e) => set(s.id, { syllabus: e.target.value })}
                          rows={2}
                          maxLength={500}
                          placeholder="Syllabus: chapters or topics. Parents see this with the date."
                          className="mt-2"
                        />
                      )}
                      {r.on && !r.open && !r.syllabus && (
                        <button type="button" onClick={() => set(s.id, { open: true })} className="mt-1 text-xs font-medium text-primary hover:underline md:hidden">
                          Add syllabus
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5" /> Dates must fall between {fmtDate(session.startDate)} and {fmtDate(session.endDate)}.
              </p>
              <div className="flex gap-2">
                {dirty && (
                  <Button variant="ghost" onClick={() => setRows(start)}>
                    Undo changes
                  </Button>
                )}
                <Button onClick={save} loading={pending} disabled={!dirty}>
                  Save {cls.name}
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      <CopyDialog key={String(copyOpen)} open={copyOpen} onOpenChange={setCopyOpen} examId={examId} from={cls} classes={classes.filter((c) => c.id !== cls.id)} />
    </div>
  );
}

function CopyDialog({ open, onOpenChange, examId, from, classes }: { open: boolean; onOpenChange: (o: boolean) => void; examId: string; from: Cls; classes: Cls[] }) {
  const router = useRouter();
  const [picked, setPicked] = React.useState<Set<string>>(new Set(classes.filter((c) => !c.papers.length).map((c) => c.id)));
  const [pending, start] = React.useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Copy {from.name}&apos;s date sheet</DialogTitle>
          <DialogDescription>Subjects are matched by name. A class keeps its own rows for subjects {from.name} doesn&apos;t have.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {classes.map((c) => {
            const on = picked.has(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setPicked((cur) => {
                    const n = new Set(cur);
                    if (on) n.delete(c.id);
                    else n.add(c.id);
                    return n;
                  })
                }
                className={cn("inline-flex h-8 items-center gap-1 rounded-full border px-3 text-sm font-medium transition", on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}
              >
                {on && <Check className="size-3.5" />}
                {c.name}
                {c.papers.length > 0 && <span className={cn("text-xs", on ? "text-primary-foreground/80" : "text-muted-foreground")}>· has {c.papers.length}</span>}
              </button>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!picked.size}
            onClick={() =>
              start(async () => {
                const res = await copyDateSheetAction(examId, from.id, [...picked]);
                if (!res.ok) return void toast.error(res.error.message);
                const missing = res.data.flatMap((r) => r.missing);
                toast.success(`Copied to ${res.data.length} ${res.data.length === 1 ? "class" : "classes"}`, {
                  description: missing.length ? `Not taught there, so skipped: ${[...new Set(missing)].join(", ")}` : undefined,
                });
                onOpenChange(false);
                router.refresh();
              })
            }
          >
            <Copy /> Copy to {picked.size || ""} {picked.size === 1 ? "class" : "classes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
