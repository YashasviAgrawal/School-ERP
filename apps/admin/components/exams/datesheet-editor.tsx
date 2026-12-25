"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, CalendarRange, Copy, WandSparkles } from "lucide-react";
import { DateSheetBody, type ExamClass, type ExamDetail } from "@erp/contracts";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { Note } from "../bits";
import { addDays, weekday } from "./shared";

type Row = {
  subjectId: string;
  name: string;
  on: boolean;
  date: string;
  startsAt: string;
  endsAt: string;
  maxMarks: string;
  passMarks: string;
  syllabus: string;
};

const num = (s: string) => (s.trim() === "" ? null : Number(s));
/** About a third, which most boards ask for. */
const passFor = (max: string) => (num(max) ? String(Math.ceil((num(max) as number) * 0.33)) : "");

/** The rows for a class: its papers in date order, then its other subjects, ticked when there are no papers yet. */
function rowsOf(k: ExamClass, template: { startsAt: string; endsAt: string; maxMarks: string; passMarks: string }): Row[] {
  const fresh = k.papers.length === 0;
  const papers = k.papers.map<Row>((p) => ({
    subjectId: p.subject.id,
    name: p.subject.name,
    on: true,
    date: p.date,
    startsAt: p.startsAt ?? "",
    endsAt: p.endsAt ?? "",
    maxMarks: String(p.maxMarks),
    passMarks: p.passMarks == null ? "" : String(p.passMarks),
    syllabus: p.syllabus ?? "",
  }));
  const rest = k.subjects
    .filter((s) => !k.papers.some((p) => p.subject.id === s.id))
    .map<Row>((s) => ({ subjectId: s.id, name: s.name, on: fresh, date: "", syllabus: "", ...template }));
  return [...papers, ...rest];
}

/**
 * A class's whole date sheet: which subjects have a paper, when, and out of
 * how much. The tools at the top fill every ticked row at once; the API
 * refuses to drop a paper with marks, or to change marks after results.
 */
export function DateSheetEditor({
  open,
  onOpenChange,
  exam,
  klass,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  exam: ExamDetail;
  klass: ExamClass;
  onSaved: (d: ExamDetail) => void;
}) {
  const others = exam.classes.filter((k) => k.id !== klass.id && k.papers.length > 0);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  // the fill-in tools
  const [first, setFirst] = React.useState("");
  const [gap, setGap] = React.useState("1");
  const [skipSundays, setSkipSundays] = React.useState(true);
  const [time, setTime] = React.useState({ startsAt: "09:00", endsAt: "12:00", maxMarks: "80", passMarks: "27" });
  const [copyFrom, setCopyFrom] = React.useState("");

  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      // the times and marks most papers in this exam already use, else a three-hour paper out of 80
      const seen = [...klass.papers, ...others.flatMap((k) => k.papers)][0];
      const t = seen
        ? {
            startsAt: seen.startsAt ?? "",
            endsAt: seen.endsAt ?? "",
            maxMarks: String(seen.maxMarks),
            passMarks: seen.passMarks == null ? "" : String(seen.passMarks),
          }
        : { startsAt: "09:00", endsAt: "12:00", maxMarks: "80", passMarks: "27" };
      setTime(t);
      setRows(rowsOf(klass, t));
      setFirst(klass.papers[0]?.date ?? exam.from ?? "");
      setGap("1");
      setCopyFrom("");
      setErrors({});
    }
  }

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) =>
    setRows((rs) => {
      const next = [...rs];
      const [r] = next.splice(i, 1);
      next.splice(i + by, 0, r!);
      return next;
    });
  const ticked = rows.filter((r) => r.on);

  const spreadDates = () => {
    if (!first) return setErrors({ _tools: "Choose the day of the first paper." });
    const step = Math.max(1, Number(gap) || 1);
    let day = first;
    const sunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
    let i = 0;
    setRows((rs) =>
      rs.map((r) => {
        if (!r.on) return r;
        if (i > 0) day = addDays(day, step);
        while (skipSundays && sunday(day)) day = addDays(day, 1);
        i++;
        return { ...r, date: day };
      }),
    );
    setErrors({});
  };
  const applyTimes = () => setRows((rs) => rs.map((r) => (r.on ? { ...r, ...time } : r)));
  const copy = (classId: string) => {
    setCopyFrom(classId);
    const k = others.find((x) => x.id === classId);
    if (!k) return;
    let n = 0;
    const next = rows.map((r) => {
      const p = k.papers.find((x) => x.subject.id === r.subjectId);
      if (!p) return r;
      n++;
      return {
        ...r,
        on: true,
        date: p.date,
        startsAt: p.startsAt ?? "",
        endsAt: p.endsAt ?? "",
        maxMarks: String(p.maxMarks),
        passMarks: p.passMarks == null ? "" : String(p.passMarks),
        syllabus: p.syllabus ?? r.syllabus,
      };
    });
    // in date order, the subjects without a paper last
    setRows(next.sort((a, b) => Number(!a.on) - Number(!b.on) || (a.date || "9999").localeCompare(b.date || "9999")));
    toast.success(n ? `Copied ${pluralize(n, "paper")} from ${k.name}` : `${k.name} has no papers in the same subjects`);
  };

  // the body's papers are the ticked rows in order; errors come back by that index
  const indexOf = new Map(ticked.map((r, i) => [r.subjectId, i]));
  const err = (r: Row, field: string) => {
    const i = indexOf.get(r.subjectId);
    return i == null ? undefined : errors[`papers.${i}.${field}`];
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const missing = ticked.find((r) => !r.date);
    if (missing) return setErrors({ [`papers.${indexOf.get(missing.subjectId)}.date`]: "Choose the day.", _: `${missing.name} needs a date.` });
    const body = {
      papers: ticked.map((r) => ({
        subjectId: r.subjectId,
        date: r.date,
        startsAt: r.startsAt || null,
        endsAt: r.endsAt || null,
        maxMarks: num(r.maxMarks) ?? 0,
        passMarks: num(r.passMarks),
        syllabus: r.syllabus.trim() || null,
      })),
    };
    const c = check(DateSheetBody, body);
    if (!c.ok) return setErrors({ ...c.errors, _: "Some papers need a look: see the rows marked in red." });
    setErrors({});
    setBusy(true);
    try {
      const fresh = await api.put<ExamDetail>(`/exams/${exam.id}/classes/${klass.id}/papers`, body);
      toast.success(`${klass.name}'s date sheet saved`);
      onSaved(fresh);
      onOpenChange(false);
    } catch (e) {
      const fields = apiFieldErrors(e);
      setErrors({ ...(fields ?? {}), _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const toolInput = "h-9";
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-6xl">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <DialogHeader>
            <DialogTitle>
              {klass.name} date sheet · {exam.name}
            </DialogTitle>
            <DialogDescription>
              Tick the subjects that have a paper. Every section of {klass.name} gets a mark sheet for each paper; teachers can enter marks from the day it is
              written.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:p-4 lg:grid-cols-[1.2fr_1.3fr_0.8fr]">
            <fieldset className="space-y-2">
              <legend className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <CalendarRange className="size-3.5" /> Dates in the order below
              </legend>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Input type="date" value={first} onChange={(e) => setFirst(e.target.value)} className={cn(toolInput, "w-40")} aria-label="First paper on" />
                <span className="text-muted-foreground">every</span>
                <Input
                  value={gap}
                  onChange={(e) => setGap(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                  className={cn(toolInput, "w-12 text-center")}
                  inputMode="numeric"
                  aria-label="Days between papers"
                />
                <span className="text-muted-foreground">{gap === "1" ? "day" : "days"}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="flex items-center gap-2 text-sm font-normal">
                  <Checkbox checked={skipSundays} onCheckedChange={(v) => setSkipSundays(v === true)} /> Skip Sundays
                </Label>
                <Button type="button" size="sm" variant="outline" onClick={spreadDates} disabled={!ticked.length}>
                  <WandSparkles className="size-3.5" /> Fill dates
                </Button>
              </div>
              {errors._tools && <p className="text-xs text-danger">{errors._tools}</p>}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Same for every paper</legend>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Input
                  type="time"
                  value={time.startsAt}
                  onChange={(e) => setTime({ ...time, startsAt: e.target.value })}
                  className={cn(toolInput, "w-28")}
                  aria-label="Starts at"
                />
                <span className="text-muted-foreground">to</span>
                <Input
                  type="time"
                  value={time.endsAt}
                  onChange={(e) => setTime({ ...time, endsAt: e.target.value })}
                  className={cn(toolInput, "w-28")}
                  aria-label="Ends at"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">out of</span>
                  <Input
                    value={time.maxMarks}
                    onChange={(e) => {
                      const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 5);
                      setTime({ ...time, maxMarks: v, passMarks: passFor(v) });
                    }}
                    className={cn(toolInput, "w-16 text-center")}
                    inputMode="decimal"
                    aria-label="Out of"
                  />
                  <span className="text-muted-foreground">pass</span>
                  <Input
                    value={time.passMarks}
                    onChange={(e) => setTime({ ...time, passMarks: e.target.value.replace(/[^\d.]/g, "").slice(0, 5) })}
                    className={cn(toolInput, "w-16 text-center")}
                    inputMode="decimal"
                    aria-label="Pass mark"
                  />
                </div>
                <Button type="button" size="sm" variant="outline" onClick={applyTimes} disabled={!ticked.length}>
                  Apply to all
                </Button>
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Copy className="size-3.5" /> Copy another class
              </legend>
              {others.length ? (
                <>
                  <Select value={copyFrom} onChange={(e) => copy(e.target.value)} aria-label="Copy the date sheet of" className={toolInput}>
                    <option value="">Choose a class</option>
                    {others.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({pluralize(k.papers.length, "paper")})
                      </option>
                    ))}
                  </Select>
                  <p className="text-xs text-muted-foreground">Same subjects get the same day, time and marks.</p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Once another class has a date sheet, you can copy it here.</p>
              )}
            </fieldset>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <div className="min-w-[900px]">
              <div className="grid grid-cols-[2rem_minmax(9rem,1.1fr)_9.5rem_7.75rem_7.75rem_4.75rem_4.75rem_minmax(10rem,1.5fr)_3.5rem] items-center gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                <span aria-hidden />
                <span>Subject</span>
                <span>Date</span>
                <span>Starts</span>
                <span>Ends</span>
                <span>Out of</span>
                <span>Pass</span>
                <span>Covers</span>
                <span aria-hidden />
              </div>
              <ul className="divide-y">
                {rows.map((r, i) => {
                  const rowErr = ["subjectId", "date", "startsAt", "endsAt", "maxMarks", "passMarks", "syllabus"].map((f) => err(r, f)).find(Boolean);
                  return (
                    <li
                      key={r.subjectId}
                      className={cn(
                        "grid grid-cols-[2rem_minmax(9rem,1.1fr)_9.5rem_7.75rem_7.75rem_4.75rem_4.75rem_minmax(10rem,1.5fr)_3.5rem] items-center gap-2 px-3 py-2",
                        !r.on && "bg-muted/20",
                      )}
                    >
                      <Checkbox checked={r.on} onCheckedChange={(v) => set(i, { on: v === true })} aria-label={`${r.name} has a paper`} />
                      <div className="min-w-0">
                        <p className={cn("truncate text-sm font-medium", !r.on && "text-muted-foreground")}>{r.name}</p>
                        {rowErr ? (
                          <p className="truncate text-xs text-danger">{rowErr}</p>
                        ) : r.on && r.date ? (
                          <p className="text-xs text-muted-foreground">{weekday(r.date)}</p>
                        ) : null}
                      </div>
                      {r.on ? (
                        <>
                          <Input
                            type="date"
                            value={r.date}
                            onChange={(e) => set(i, { date: e.target.value })}
                            className="h-9"
                            aria-label={`${r.name} date`}
                            aria-invalid={Boolean(err(r, "date")) || undefined}
                          />
                          <Input
                            type="time"
                            value={r.startsAt}
                            onChange={(e) => set(i, { startsAt: e.target.value })}
                            className="h-9"
                            aria-label={`${r.name} starts`}
                            aria-invalid={Boolean(err(r, "startsAt")) || undefined}
                          />
                          <Input
                            type="time"
                            value={r.endsAt}
                            onChange={(e) => set(i, { endsAt: e.target.value })}
                            className="h-9"
                            aria-label={`${r.name} ends`}
                            aria-invalid={Boolean(err(r, "endsAt")) || undefined}
                          />
                          <Input
                            value={r.maxMarks}
                            onChange={(e) => {
                              const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 5);
                              set(i, { maxMarks: v, ...(r.passMarks === passFor(r.maxMarks) ? { passMarks: passFor(v) } : {}) });
                            }}
                            inputMode="decimal"
                            className="h-9 text-center tabular-nums"
                            aria-label={`${r.name} out of`}
                            aria-invalid={Boolean(err(r, "maxMarks")) || undefined}
                          />
                          <Input
                            value={r.passMarks}
                            onChange={(e) => set(i, { passMarks: e.target.value.replace(/[^\d.]/g, "").slice(0, 5) })}
                            inputMode="decimal"
                            className="h-9 text-center tabular-nums"
                            aria-label={`${r.name} pass mark`}
                            aria-invalid={Boolean(err(r, "passMarks")) || undefined}
                          />
                          <Input
                            value={r.syllabus}
                            onChange={(e) => set(i, { syllabus: e.target.value })}
                            maxLength={300}
                            placeholder="Chapters 1 to 6"
                            className="h-9"
                            aria-label={`${r.name} covers`}
                          />
                        </>
                      ) : (
                        <p className="col-span-6 text-xs text-muted-foreground">No paper in this exam</p>
                      )}
                      <div className="flex justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => move(i, -1)}
                          disabled={i === 0}
                          className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-30"
                          aria-label={`Move ${r.name} up`}
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => move(i, 1)}
                          disabled={i === rows.length - 1}
                          className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-30"
                          aria-label={`Move ${r.name} down`}
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {klass.released ? (
            <Note tone="warning">{klass.name}&apos;s results are out: dates and what a paper covers can still change, but not its marks.</Note>
          ) : exam.datesheetSentAt ? (
            <Note>Families already have this date sheet. After saving, send it again from the exam page so they see the change.</Note>
          ) : null}
          {errors._ && <p className="text-sm text-danger">{errors._}</p>}

          <DialogFooter className="items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {ticked.length ? `${pluralize(ticked.length, "paper")} for ${pluralize(klass.sections.length, "section")}` : "No papers ticked"}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Save date sheet
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
