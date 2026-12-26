"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import {
  BlueprintBody,
  type BlueprintView,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  type Difficulty,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  type QuestionType,
  blueprintTotal,
} from "@erp/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Switch,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { ApiError } from "@erp/api-client";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import type { Pair } from "./question-dialog";
import { DEFAULT_MARKS, DIFF, MixBar, minutesText, num } from "./shared";

type Chapter = { id: string; name: string };
type Row = { title: string; type: QuestionType; count: string; marks: string };
type Form = { name: string; minutes: string; instructions: string; sections: Row[]; every: boolean; chapterIds: string[]; mix: Record<Difficulty, number> };

const row = (title: string, type: QuestionType, count: number, marks: number): Row => ({ title, type, count: String(count), marks: num(marks) });

/** Patterns to start from: a short test, a term exam and a full annual paper. */
const PATTERNS: { label: string; name: string; minutes: number; sections: Row[] }[] = [
  {
    label: "Unit test · 20 marks",
    name: "Unit test pattern",
    minutes: 40,
    sections: [row("Section A", "mcq", 6, 1), row("Section B", "very_short", 4, 2), row("Section C", "short", 2, 3)],
  },
  {
    label: "Half-yearly · 40 marks",
    name: "Half-yearly pattern",
    minutes: 120,
    sections: [row("Section A", "mcq", 10, 1), row("Section B", "very_short", 5, 2), row("Section C", "short", 4, 3), row("Section D", "long", 2, 4)],
  },
  {
    label: "Annual · 80 marks",
    name: "Annual pattern",
    minutes: 180,
    sections: [
      row("Section A", "mcq", 20, 1),
      row("Section B", "very_short", 5, 2),
      row("Section C", "short", 6, 3),
      row("Section D", "long", 4, 5),
      row("Section E", "case_based", 3, 4),
    ],
  },
];

const MIXES: { label: string; mix: Record<Difficulty, number> }[] = [
  { label: "Balanced", mix: { easy: 30, medium: 50, hard: 20 } },
  { label: "Gentler", mix: { easy: 50, medium: 40, hard: 10 } },
  { label: "Tougher", mix: { easy: 20, medium: 40, hard: 40 } },
];

const DURATIONS = [30, 40, 45, 60, 90, 120, 150, 180];

function formOf(b: BlueprintView | null | undefined): Form {
  if (b)
    return {
      name: b.name,
      minutes: String(b.minutes),
      instructions: b.instructions ?? "",
      sections: b.sections.map((s) => row(s.title, s.type, s.count, s.marks)),
      every: b.chapters.length === 0,
      chapterIds: b.chapters.map((c) => c.id),
      mix: { ...b.mix },
    };
  const p = PATTERNS[1]!;
  return {
    name: "",
    minutes: String(p.minutes),
    instructions: "",
    sections: p.sections.map((s) => ({ ...s })),
    every: true,
    chapterIds: [],
    mix: { easy: 30, medium: 50, hard: 20 },
  };
}

/** "Section C" after "Section B". */
function nextTitle(rows: Row[]) {
  const letters = rows.map((r) => /^section ([a-z])$/i.exec(r.title.trim())?.[1]?.toUpperCase()).filter(Boolean) as string[];
  const last = letters.sort().at(-1);
  const next = last ? String.fromCharCode(last.charCodeAt(0) + 1) : "A";
  return next <= "Z" ? `Section ${next}` : `Section ${rows.length + 1}`;
}

/**
 * Make or change a blueprint: the pattern a paper is built to. Its sections
 * (kind, how many questions and marks each), the chapters it covers and the
 * mix of easy, medium and hard questions. The totals add up as you type.
 */
export function BlueprintEditor({
  open,
  onOpenChange,
  pair,
  chapters,
  blueprint,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pair: Pair;
  chapters: Chapter[];
  blueprint?: BlueprintView | null;
  onSaved: (b: BlueprintView) => void;
}) {
  const [f, setF] = React.useState<Form>(() => formOf(blueprint));
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(formOf(blueprint));
      setErrors({});
    }
  }

  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const setRow = (i: number, patch: Partial<Row>) => setF((x) => ({ ...x, sections: x.sections.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const move = (i: number, by: number) =>
    setF((x) => {
      const list = [...x.sections];
      const [r] = list.splice(i, 1);
      list.splice(i + by, 0, r!);
      return { ...x, sections: list };
    });

  const parsed = f.sections.map((r) => ({ count: Number(r.count) || 0, marks: Number(r.marks) || 0 }));
  const total = blueprintTotal(parsed);
  const questions = parsed.reduce((a, s) => a + s.count, 0);
  const mixSum = DIFFICULTIES.reduce((a, d) => a + f.mix[d], 0);
  const minuteOptions = DURATIONS.includes(Number(f.minutes)) || !f.minutes ? DURATIONS : [...DURATIONS, Number(f.minutes)].sort((a, b) => a - b);

  const body = () => ({
    classId: pair.classId,
    subjectId: pair.subjectId,
    name: f.name,
    minutes: Number(f.minutes),
    instructions: f.instructions.trim() || null,
    sections: f.sections.map((r) => ({
      title: r.title,
      type: r.type,
      count: r.count.trim() === "" ? undefined : Number(r.count),
      marks: r.marks.trim() === "" ? undefined : Number(r.marks),
    })),
    chapterIds: f.every ? [] : f.chapterIds,
    mix: f.mix,
  });

  const save = async () => {
    if (!f.every && chapters.length && !f.chapterIds.length) {
      setErrors({ chapterIds: "Pick at least one chapter, or turn on every chapter." });
      return;
    }
    const v = check(BlueprintBody, body());
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const saved = blueprint
        ? await api.put<BlueprintView>(`/papers/blueprints/${blueprint.id}`, v.data)
        : await api.post<BlueprintView>("/papers/blueprints", v.data);
      toast.success(blueprint ? "Blueprint saved" : "Blueprint made");
      onSaved(saved);
      onOpenChange(false);
    } catch (e) {
      const fields = apiFieldErrors(e);
      if (fields) setErrors(fields);
      else if (e instanceof ApiError && e.code === "BLUEPRINT_EXISTS") setErrors({ name: e.message });
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const sectionError = (i: number) =>
    errors[`sections.${i}.title`] || errors[`sections.${i}.count`] || errors[`sections.${i}.marks`] || errors[`sections.${i}.type`];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{blueprint ? "Change the blueprint" : "New blueprint"}</DialogTitle>
          <DialogDescription>
            {pair.className} · {pair.subjectName}. The pattern a paper is built to; make as many papers from it as you need.
          </DialogDescription>
        </DialogHeader>

        <form
          className="max-h-[66vh] space-y-6 overflow-y-auto px-0.5 pb-1"
          onSubmit={(ev) => {
            ev.preventDefault();
            void save();
          }}
        >
          {!blueprint && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed bg-muted/30 px-3 py-2.5">
              <span className="text-xs font-medium text-muted-foreground">Start from</span>
              {PATTERNS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => set({ sections: p.sections.map((s) => ({ ...s })), minutes: String(p.minutes), name: f.name || p.name })}
                  className="rounded-full border bg-card px-3 py-1 text-xs font-medium shadow-soft transition hover:border-primary-ink/40 hover:text-primary-ink"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <Field label="Name" error={errors.name} htmlFor="bp-name" required>
              <Input id="bp-name" value={f.name} onChange={(ev) => set({ name: ev.target.value })} placeholder="Half-yearly pattern" autoFocus={!blueprint} />
            </Field>
            <Field label="Time allowed" error={errors.minutes} htmlFor="bp-minutes">
              <Select id="bp-minutes" value={f.minutes} onChange={(ev) => set({ minutes: ev.target.value })}>
                {minuteOptions.map((m) => (
                  <option key={m} value={m}>
                    {minutesText(m)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Instructions" hint="Printed at the top of the paper, one per line." error={errors.instructions} htmlFor="bp-instructions">
            <Textarea
              id="bp-instructions"
              rows={2}
              value={f.instructions}
              onChange={(ev) => set({ instructions: ev.target.value })}
              placeholder={"All questions are compulsory.\nShow your working in Sections C and D."}
            />
          </Field>

          {/* sections */}
          <section aria-labelledby="bp-sections">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 id="bp-sections" className="text-sm font-medium">
                Sections
              </h3>
              <p className="text-sm text-muted-foreground">
                <span className="font-semibold text-foreground tabular-nums">{pluralize(questions, "question")}</span> ·{" "}
                <span className="font-semibold text-foreground tabular-nums">{num(total)} marks</span>
              </p>
            </div>
            <div className="overflow-x-auto rounded-xl border">
              <div className="min-w-[640px]">
                <div className="grid grid-cols-[minmax(8rem,1fr)_minmax(10rem,1.2fr)_5.5rem_5.5rem_5rem_4.5rem] gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                  <span>Section</span>
                  <span>Kind of question</span>
                  <span>Questions</span>
                  <span>Marks each</span>
                  <span className="text-right">Marks</span>
                  <span aria-hidden />
                </div>
                {f.sections.map((r, i) => (
                  <div key={i} className="border-b px-3 py-2 last:border-b-0">
                    <div className="grid grid-cols-[minmax(8rem,1fr)_minmax(10rem,1.2fr)_5.5rem_5.5rem_5rem_4.5rem] items-center gap-2">
                      <Input value={r.title} onChange={(ev) => setRow(i, { title: ev.target.value })} aria-label={`Section ${i + 1} name`} className="h-9" />
                      <Select
                        value={r.type}
                        onChange={(ev) => {
                          const t = ev.target.value as QuestionType;
                          setRow(i, { type: t, marks: num(DEFAULT_MARKS[t]) });
                        }}
                        aria-label={`Section ${i + 1} kind of question`}
                        className="h-9"
                      >
                        {QUESTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {QUESTION_TYPE_LABEL[t]}
                          </option>
                        ))}
                      </Select>
                      <Input
                        inputMode="numeric"
                        value={r.count}
                        onChange={(ev) => setRow(i, { count: ev.target.value.replace(/\D/g, "") })}
                        aria-label={`Section ${i + 1} questions`}
                        className="h-9 tabular-nums"
                      />
                      <Input
                        inputMode="decimal"
                        value={r.marks}
                        onChange={(ev) => setRow(i, { marks: ev.target.value.replace(/[^\d.]/g, "") })}
                        aria-label={`Section ${i + 1} marks each`}
                        className="h-9 tabular-nums"
                      />
                      <span className="text-right text-sm font-medium tabular-nums">{num(parsed[i]!.count * parsed[i]!.marks)}</span>
                      <span className="flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Move section ${i + 1} up`}
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Move section ${i + 1} down`}
                          disabled={i === f.sections.length - 1}
                          onClick={() => move(i, 1)}
                          className="hidden sm:inline-flex"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove section ${i + 1}`}
                          disabled={f.sections.length <= 1}
                          onClick={() => set({ sections: f.sections.filter((_, j) => j !== i) })}
                        >
                          <X className="size-3.5" />
                        </Button>
                      </span>
                    </div>
                    {sectionError(i) && <p className="mt-1 text-xs text-danger">{sectionError(i)}</p>}
                  </div>
                ))}
              </div>
            </div>
            {errors.sections && <p className="mt-1.5 text-xs text-danger">{errors.sections}</p>}
            {f.sections.length < 12 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => set({ sections: [...f.sections, row(nextTitle(f.sections), "short", 4, DEFAULT_MARKS.short)] })}
              >
                <Plus className="size-4" /> Add a section
              </Button>
            )}
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            {/* chapters */}
            <section aria-labelledby="bp-chapters">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 id="bp-chapters" className="text-sm font-medium">
                  Chapters it covers
                </h3>
                {chapters.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Every chapter
                    <Switch checked={f.every} onCheckedChange={(v) => set({ every: v, chapterIds: v ? [] : f.chapterIds })} aria-label="Every chapter" />
                  </label>
                )}
              </div>
              {!chapters.length ? (
                <p className="rounded-xl border border-dashed px-3 py-3 text-sm text-muted-foreground">
                  {pair.className} {pair.subjectName} has no syllabus yet, so a paper can use any question in the bank.
                </p>
              ) : f.every ? (
                <p className="rounded-xl border border-dashed px-3 py-3 text-sm text-muted-foreground">
                  Questions come from all {pluralize(chapters.length, "chapter")}. Turn this off to pick some, for a test on the first few chapters, say.
                </p>
              ) : (
                <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto rounded-xl border p-2.5" role="group" aria-label="Chapters">
                  {chapters.map((ch, i) => {
                    const on = f.chapterIds.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set({ chapterIds: on ? f.chapterIds.filter((x) => x !== ch.id) : [...f.chapterIds, ch.id] })}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                          on
                            ? "border-primary-ink bg-primary-soft text-primary-soft-foreground"
                            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {i + 1}. {ch.name}
                      </button>
                    );
                  })}
                </div>
              )}
              {!f.every && chapters.length > 0 && (
                <div className="mt-1.5 flex gap-3 text-xs">
                  <button type="button" className="text-primary-ink hover:underline" onClick={() => set({ chapterIds: chapters.map((c) => c.id) })}>
                    Pick all
                  </button>
                  <button type="button" className="text-muted-foreground hover:underline" onClick={() => set({ chapterIds: [] })}>
                    Clear
                  </button>
                </div>
              )}
              {errors.chapterIds && <p className="mt-1.5 text-xs text-danger">{errors.chapterIds}</p>}
            </section>

            {/* mix */}
            <section aria-labelledby="bp-mix">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 id="bp-mix" className="text-sm font-medium">
                  How hard
                </h3>
                <div className="flex gap-1">
                  {MIXES.map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => set({ mix: { ...m.mix } })}
                      className={cn(
                        "rounded-md px-2 py-0.5 text-xs font-medium transition",
                        DIFFICULTIES.every((d) => f.mix[d] === m.mix[d])
                          ? "bg-primary-soft text-primary-soft-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border p-3">
                <MixBar mix={f.mix} className="h-2.5" />
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {DIFFICULTIES.map((d) => (
                    <label key={d} className="block">
                      <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <span className={cn("size-2 rounded-full", DIFF[d].bar)} />
                        {DIFFICULTY_LABEL[d]}
                      </span>
                      <span className="relative block">
                        <Input
                          inputMode="numeric"
                          value={String(f.mix[d])}
                          onChange={(ev) => set({ mix: { ...f.mix, [d]: Math.min(100, Number(ev.target.value.replace(/\D/g, "")) || 0) } })}
                          className="h-9 pr-7 tabular-nums"
                          aria-label={`${DIFFICULTY_LABEL[d]} questions, per cent`}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className={cn("mt-2 text-xs", mixSum === 100 ? "text-muted-foreground" : "text-danger")}>
                  {mixSum === 100 ? "Each section is drawn as near this as the bank allows." : `These add up to ${mixSum}%. Make them add up to 100%.`}
                </p>
                {errors.mix && mixSum === 100 && <p className="mt-1 text-xs text-danger">{errors.mix}</p>}
              </div>
            </section>
          </div>
          <button type="submit" hidden />
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            {blueprint ? "Save blueprint" : "Make blueprint"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
