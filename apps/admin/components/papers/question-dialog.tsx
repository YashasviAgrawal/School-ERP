"use client";
import * as React from "react";
import { Check, Plus, X } from "lucide-react";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  type Difficulty,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  QuestionBody,
  type QuestionType,
  type QuestionView,
  choiceLetter,
} from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { DEFAULT_MARKS, DIFF, num } from "./shared";

export type Pair = { classId: string; subjectId: string; className: string; subjectName: string };
type Chapter = { id: string; name: string };
/** What a fresh question starts with: the last one's type, marks, difficulty and chapter, so a run of similar questions is quick. */
export type QuestionDefaults = { type: QuestionType; marks: number; difficulty: Difficulty; chapterId: string | null };

type Form = {
  type: QuestionType;
  marks: string;
  marksSet: boolean;
  difficulty: Difficulty;
  chapterId: string;
  text: string;
  options: string[];
  right: number;
  answer: string;
};

function formOf(q: QuestionView | null, d: QuestionDefaults): Form {
  if (q)
    return {
      type: q.type,
      marks: num(q.marks),
      marksSet: true,
      difficulty: q.difficulty,
      chapterId: q.chapter?.id ?? "",
      text: q.text,
      options: q.type === "mcq" ? [...q.options] : ["", "", "", ""],
      right: Math.max(0, q.options.indexOf(q.answer ?? "")),
      answer: q.type === "mcq" ? "" : (q.answer ?? ""),
    };
  return {
    type: d.type,
    marks: num(d.marks),
    marksSet: false,
    difficulty: d.difficulty,
    chapterId: d.chapterId ?? "",
    text: "",
    options: ["", "", "", ""],
    right: 0,
    answer: "",
  };
}

/**
 * Add or change a question. A new one can be saved with "Save and add
 * another", which keeps the type, marks, difficulty and chapter and clears
 * the rest, so a teacher can type in a chapter's questions in one go.
 * Ctrl+Enter saves.
 */
export function QuestionDialog({
  open,
  onOpenChange,
  pair,
  chapters,
  question,
  copy,
  defaults,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pair: Pair;
  chapters: Chapter[];
  /** the question to change; leave out to add one */
  question?: QuestionView | null;
  /** true to add a new question that starts as a copy of `question` */
  copy?: boolean;
  defaults: QuestionDefaults;
  onSaved: (q: QuestionView, defaults: QuestionDefaults) => void;
}) {
  const editing = question && !copy ? question : null;
  const [f, setF] = React.useState<Form>(() => formOf(question ?? null, defaults));
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState<"" | "save" | "again">("");
  const textRef = React.useRef<HTMLTextAreaElement>(null);

  // a fresh form each time it opens
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(formOf(question ?? null, defaults));
      setErrors({});
    }
  }

  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const mcq = f.type === "mcq";

  const body = () => {
    const options = mcq ? f.options.map((o) => o.trim()) : [];
    const right = mcq ? f.options[f.right]?.trim() : "";
    return {
      classId: pair.classId,
      subjectId: pair.subjectId,
      chapterId: f.chapterId || null,
      type: f.type,
      marks: f.marks.trim() === "" ? undefined : Number(f.marks),
      difficulty: f.difficulty,
      text: f.text,
      options,
      answer: mcq ? right || null : f.answer.trim() || null,
    };
  };

  const save = async (again: boolean) => {
    if (busy) return;
    const v = check(QuestionBody, body());
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    setBusy(again ? "again" : "save");
    try {
      const saved = editing ? await api.patch<QuestionView>(`/questions/${editing.id}`, v.data) : await api.post<QuestionView>("/questions", v.data);
      const next: QuestionDefaults = { type: saved.type, marks: saved.marks, difficulty: saved.difficulty, chapterId: saved.chapter?.id ?? null };
      onSaved(saved, next);
      if (again) {
        toast.success("Question added. Next one.");
        setF((x) => ({ ...x, text: "", options: x.options.map(() => ""), right: 0, answer: "" }));
        textRef.current?.focus();
      } else {
        toast.success(editing ? "Question saved" : "Question added");
        onOpenChange(false);
      }
    } catch (e) {
      const fields = apiFieldErrors(e);
      if (fields) setErrors(fields);
      else toast.error(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      void save(false);
    }
  };

  const optionError = (i: number) => errors[`options.${i}`];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" onKeyDown={onKey}>
        <DialogHeader>
          <DialogTitle>{editing ? "Change the question" : copy ? "Add a question like this one" : "Add a question"}</DialogTitle>
          <DialogDescription>
            {pair.className} · {pair.subjectName}
          </DialogDescription>
        </DialogHeader>

        <form
          className="max-h-[68vh] space-y-5 overflow-y-auto px-0.5 pb-1"
          onSubmit={(ev) => {
            ev.preventDefault();
            void save(false);
          }}
        >
          <Field label="Kind of question">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind of question">
              {QUESTION_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={f.type === t}
                  onClick={() => set({ type: t, ...(f.marksSet ? {} : { marks: num(DEFAULT_MARKS[t]) }) })}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-[13px] font-medium transition",
                    f.type === t ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {QUESTION_TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)]">
            <Field label="Marks" error={errors.marks} htmlFor="q-marks">
              <Input
                id="q-marks"
                inputMode="decimal"
                value={f.marks}
                onChange={(ev) => set({ marks: ev.target.value.replace(/[^\d.]/g, ""), marksSet: true })}
                aria-invalid={Boolean(errors.marks)}
              />
            </Field>
            <Field label="How hard">
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="How hard">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={f.difficulty === d}
                    onClick={() => set({ difficulty: d })}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[13px] font-medium transition",
                      f.difficulty === d ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className={cn("size-2 rounded-full", DIFF[d].bar, f.difficulty !== d && "opacity-50")} />
                    {DIFFICULTY_LABEL[d]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Chapter" error={errors.chapterId} htmlFor="q-chapter">
              <Select id="q-chapter" value={f.chapterId} onChange={(ev) => set({ chapterId: ev.target.value })} disabled={!chapters.length}>
                <option value="">{chapters.length ? "No chapter" : "No syllabus yet"}</option>
                {chapters.map((ch, i) => (
                  <option key={ch.id} value={ch.id}>
                    {i + 1}. {ch.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Question" error={errors.text} htmlFor="q-text" required>
            <Textarea
              id="q-text"
              ref={textRef}
              rows={4}
              autoFocus
              value={f.text}
              onChange={(ev) => set({ text: ev.target.value })}
              placeholder={mcq ? "Which of these is a proper fraction?" : "Write 3/4 as a decimal and as a percentage."}
              aria-invalid={Boolean(errors.text)}
            />
          </Field>

          {mcq ? (
            <Field label="Choices" hint="Pick the right one with the circle on its left." error={errors.options || errors.answer}>
              <div className="space-y-2" role="radiogroup" aria-label="The right choice">
                {f.options.map((o, i) => (
                  <div key={i}>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={f.right === i}
                        aria-label={`(${choiceLetter(i)}) is the right answer`}
                        onClick={() => set({ right: i })}
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-full border transition",
                          f.right === i ? "border-success bg-success text-white" : "border-border text-transparent hover:border-success/60",
                        )}
                      >
                        <Check className="size-3.5" />
                      </button>
                      <span className="w-6 text-sm font-medium text-muted-foreground">({choiceLetter(i)})</span>
                      <Input
                        value={o}
                        onChange={(ev) => set({ options: f.options.map((x, j) => (j === i ? ev.target.value : x)) })}
                        aria-label={`Choice ${choiceLetter(i)}`}
                        aria-invalid={Boolean(optionError(i))}
                        className={cn(f.right === i && "border-success/50")}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove choice ${choiceLetter(i)}`}
                        disabled={f.options.length <= 2}
                        onClick={() =>
                          set({
                            options: f.options.filter((_, j) => j !== i),
                            right: f.right === i ? 0 : f.right > i ? f.right - 1 : f.right,
                          })
                        }
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                    {optionError(i) && <p className="mt-1 pl-[4.25rem] text-xs text-danger">{optionError(i)}</p>}
                  </div>
                ))}
                {f.options.length < 6 && (
                  <Button type="button" variant="ghost" size="sm" className="ml-[3.75rem]" onClick={() => set({ options: [...f.options, ""] })}>
                    <Plus className="size-4" /> Add a choice
                  </Button>
                )}
              </div>
            </Field>
          ) : (
            <Field
              label="Answer, for the key"
              hint="Printed on the answer key, never on the paper. Leave empty if there's no single answer."
              error={errors.answer}
              htmlFor="q-answer"
            >
              <Textarea id="q-answer" rows={3} value={f.answer} onChange={(ev) => set({ answer: ev.target.value })} />
            </Field>
          )}
          <button type="submit" hidden />
        </form>

        <DialogFooter className="gap-2 sm:items-center sm:justify-between">
          <span className="hidden text-xs text-muted-foreground sm:block">Ctrl + Enter to save</span>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {!editing && (
              <Button variant="outline" onClick={() => void save(true)} loading={busy === "again"} disabled={Boolean(busy)}>
                Save and add another
              </Button>
            )}
            <Button onClick={() => void save(false)} loading={busy === "save"} disabled={Boolean(busy)}>
              {editing ? "Save" : "Add question"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
