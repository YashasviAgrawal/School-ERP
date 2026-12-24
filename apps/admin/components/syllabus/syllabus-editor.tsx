"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, Lock, Minus, Plus, Trash2 } from "lucide-react";
import { SaveSyllabus, type SyllabusDetail } from "@erp/contracts";
import { Button, Card, Field, Input, Tooltip, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { Note } from "../bits";
import { weeksLabel } from "./shared";

type Topic = { key: string; id?: string; title: string; taughtIn: string[]; taught: boolean };
type Chapter = { key: string; id?: string; unit: string; title: string; weeks: number; topics: Topic[] };
type Draft = { startsOn: string; chapters: Chapter[] };

let seq = 0;
const key = () => `k${++seq}`;
const blankChapter = (): Chapter => ({ key: key(), unit: "", title: "", weeks: 2, topics: [{ key: key(), title: "", taughtIn: [], taught: false }] });

export function draftOf(d: SyllabusDetail | null): Draft {
  if (!d) return { startsOn: "", chapters: [blankChapter()] };
  return {
    startsOn: d.startsOnSet ? d.startsOn : "",
    chapters: d.chapters.map((ch) => ({
      key: key(),
      id: ch.id,
      unit: ch.unit ?? "",
      title: ch.title,
      weeks: ch.weeks,
      topics: ch.topics.map((t) => ({ key: key(), id: t.id, title: t.title, taughtIn: t.finishedIn, taught: t.taught })),
    })),
  };
}

/**
 * The syllabus as a list of chapters, each with its weeks and its topics,
 * written as the school wants it. Topics that have been taught carry a
 * lock: they can be renamed or moved (up past the top of a chapter goes to
 * the one before) but not removed, so the daily log keeps its link.
 */
export function SyllabusEditor({
  path,
  title,
  detail,
  onSaved,
  onCancel,
}: {
  /** /syllabus/classes/…/subjects/… */
  path: string;
  /** "Class 6 Mathematics" */
  title: string;
  detail: SyllabusDetail | null;
  onSaved: (d: SyllabusDetail) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(detail));
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const focusNext = React.useRef<string | null>(null);

  const total = draft.chapters.reduce((n, ch) => n + ch.weeks, 0);
  const topics = draft.chapters.reduce((n, ch) => n + ch.topics.length, 0);

  const update = (fn: (chs: Chapter[]) => Chapter[]) => setDraft((d) => ({ ...d, chapters: fn(d.chapters) }));
  const setChapter = (i: number, patch: Partial<Chapter>) => update((chs) => chs.map((ch, j) => (j === i ? { ...ch, ...patch } : ch)));
  const setTopic = (i: number, j: number, patch: Partial<Topic>) =>
    update((chs) => chs.map((ch, a) => (a === i ? { ...ch, topics: ch.topics.map((t, b) => (b === j ? { ...t, ...patch } : t)) } : ch)));

  const moveChapter = (i: number, by: -1 | 1) =>
    update((chs) => {
      const out = [...chs];
      const [ch] = out.splice(i, 1);
      out.splice(i + by, 0, ch!);
      return out;
    });
  /** a topic moves within its chapter, and across into the next or previous one at the ends */
  const moveTopic = (i: number, j: number, by: -1 | 1) =>
    update((chs) => {
      const out = chs.map((ch) => ({ ...ch, topics: [...ch.topics] }));
      const from = out[i]!;
      const [t] = from.topics.splice(j, 1);
      if (j + by >= 0 && j + by <= from.topics.length) from.topics.splice(j + by, 0, t!);
      else if (by < 0) out[i - 1]!.topics.push(t!);
      else out[i + 1]!.topics.unshift(t!);
      return out;
    });
  const addTopic = (i: number) => {
    const t: Topic = { key: key(), title: "", taughtIn: [], taught: false };
    focusNext.current = t.key;
    update((chs) => chs.map((ch, a) => (a === i ? { ...ch, topics: [...ch.topics, t] } : ch)));
  };
  const addChapter = () => {
    const ch = blankChapter();
    focusNext.current = `${ch.key}-title`;
    update((chs) => [...chs, ch]);
  };

  React.useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const save = async () => {
    setProblem(null);
    // a new topic or chapter left empty is dropped rather than refused
    const chapters = draft.chapters
      .map((ch) => ({ ...ch, topics: ch.topics.filter((t) => t.id || t.title.trim()) }))
      .filter((ch) => ch.id || ch.title.trim() || ch.topics.length);
    const body = {
      startsOn: draft.startsOn || null,
      chapters: chapters.map((ch) => ({
        ...(ch.id ? { id: ch.id } : {}),
        unit: ch.unit,
        title: ch.title,
        weeks: ch.weeks,
        topics: ch.topics.map((t) => ({ ...(t.id ? { id: t.id } : {}), title: t.title })),
      })),
    };
    const c = check(SaveSyllabus, body);
    // errors are keyed by the kept chapters' positions: show them on those
    const keyed = (errs: FieldErrors) => {
      const out: FieldErrors = {};
      for (const [path, msg] of Object.entries(errs)) {
        const m = /^chapters\.(\d+)(?:\.topics\.(\d+))?\.?(.*)$/.exec(path);
        if (!m) out[path] = msg;
        else {
          const ch = chapters[Number(m[1])];
          const t = m[2] !== undefined ? ch?.topics[Number(m[2])] : undefined;
          out[t ? t.key : `${ch?.key}-${m[3] || "title"}`] = msg;
        }
      }
      return out;
    };
    if (!c.ok) {
      setErrors(keyed(c.errors));
      setProblem(c.errors.chapters ?? "Some chapters need a look: see the messages below.");
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const d = await api.put<SyllabusDetail>(path, body);
      toast.success(`${title}'s syllabus is saved`);
      onSaved(d);
    } catch (e) {
      const f = apiFieldErrors(e);
      if (f) setErrors(keyed(f));
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const err = (k: string) => errors[k];

  return (
    <div className="space-y-4 pb-24">
      {problem && <Note tone="danger">{problem}</Note>}
      <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:items-end sm:p-5">
        <Field label="Teaching starts" hint="Empty: the first day of the year" error={errors.startsOn}>
          <Input type="date" value={draft.startsOn} onChange={(e) => setDraft((d) => ({ ...d, startsOn: e.target.value }))} />
        </Field>
        <p className="text-sm text-muted-foreground sm:pb-2">
          Each chapter&apos;s weeks are counted in the class&apos;s own school days, so a plan of {weeksLabel(total)} runs that many teaching weeks from the
          start, skipping holidays.
          {detail && (
            <>
              {" "}
              The year has about <span className="font-medium text-foreground">{weeksLabel(detail.weeksInYear)}</span> of teaching from the current start.
            </>
          )}
        </p>
      </Card>

      <ol className="space-y-3">
        {draft.chapters.map((ch, i) => {
          const taught = ch.topics.filter((t) => t.taught);
          return (
            <li key={ch.key}>
              <Card className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="mt-2 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold tabular-nums text-primary-ink">
                    {i + 1}
                  </span>
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
                    <Input
                      value={ch.unit}
                      onChange={(e) => setChapter(i, { unit: e.target.value })}
                      placeholder="Unit (optional)"
                      aria-label={`Chapter ${i + 1}: unit`}
                      className="text-muted-foreground"
                    />
                    <div>
                      <Input
                        id={`${ch.key}-title`}
                        value={ch.title}
                        onChange={(e) => setChapter(i, { title: e.target.value })}
                        placeholder="Chapter name"
                        aria-label={`Chapter ${i + 1}: name`}
                        aria-invalid={!!err(`${ch.key}-title`)}
                        className="font-medium"
                      />
                      {err(`${ch.key}-title`) && <p className="mt-1 text-xs text-danger">{err(`${ch.key}-title`)}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="flex h-10 items-center rounded-lg border bg-card" role="group" aria-label={`Chapter ${i + 1}: weeks`}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="ml-0.5"
                        onClick={() => setChapter(i, { weeks: Math.max(0.5, ch.weeks - 0.5) })}
                        disabled={ch.weeks <= 0.5}
                        aria-label="Half a week less"
                      >
                        <Minus />
                      </Button>
                      <span className="w-[4.75rem] text-center text-sm font-medium tabular-nums" aria-live="polite">
                        {weeksLabel(ch.weeks)}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="mr-0.5"
                        onClick={() => setChapter(i, { weeks: Math.min(52, ch.weeks + 0.5) })}
                        aria-label="Half a week more"
                      >
                        <Plus />
                      </Button>
                    </div>
                    <Button variant="ghost" size="icon-sm" onClick={() => moveChapter(i, -1)} disabled={i === 0} aria-label={`Move chapter ${i + 1} up`}>
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => moveChapter(i, 1)}
                      disabled={i === draft.chapters.length - 1}
                      aria-label={`Move chapter ${i + 1} down`}
                    >
                      <ArrowDown />
                    </Button>
                    <Tooltip content={taught.length ? "Its taught topics have to move to another chapter first" : "Remove the chapter and its topics"}>
                      <span>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-danger"
                          onClick={() => update((chs) => chs.filter((_, j) => j !== i))}
                          disabled={taught.length > 0 || draft.chapters.length === 1}
                          aria-label={`Remove chapter ${i + 1}`}
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    </Tooltip>
                  </div>
                </div>

                <ul className="mt-3 space-y-1.5 sm:pl-10">
                  {ch.topics.map((t, j) => {
                    const first = i === 0 && j === 0;
                    const last = i === draft.chapters.length - 1 && j === ch.topics.length - 1;
                    return (
                      <li key={t.key} className="group flex items-center gap-2">
                        <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <Input
                            id={t.key}
                            value={t.title}
                            onChange={(e) => setTopic(i, j, { title: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addTopic(i);
                              }
                            }}
                            placeholder="Topic"
                            aria-label={`Chapter ${i + 1}, topic ${j + 1}`}
                            aria-invalid={!!err(t.key)}
                            className="h-9"
                          />
                          {err(t.key) && <p className="mt-1 text-xs text-danger">{err(t.key)}</p>}
                        </div>
                        {t.taught && (
                          <Tooltip
                            content={
                              t.taughtIn.length
                                ? `Finished in ${t.taughtIn.join(", ")}: rename or move it, it can't be removed`
                                : "Taught already: rename or move it, it can't be removed"
                            }
                          >
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                              <Lock className="size-3" /> Taught
                            </span>
                          </Tooltip>
                        )}
                        <div className="flex shrink-0 items-center opacity-100 transition sm:opacity-40 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => moveTopic(i, j, -1)}
                            disabled={first}
                            aria-label={`Move "${t.title || "topic"}" up`}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => moveTopic(i, j, 1)}
                            disabled={last}
                            aria-label={`Move "${t.title || "topic"}" down`}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-danger"
                            onClick={() => update((chs) => chs.map((c, a) => (a === i ? { ...c, topics: c.topics.filter((_, b) => b !== j) } : c)))}
                            disabled={t.taught}
                            aria-label={`Remove "${t.title || "topic"}"`}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                  <li>
                    <Button variant="ghost" size="sm" className="text-primary-ink" onClick={() => addTopic(i)}>
                      <Plus /> Add a topic
                    </Button>
                  </li>
                </ul>
              </Card>
            </li>
          );
        })}
      </ol>
      <Button variant="outline" onClick={addChapter} className="w-full border-dashed">
        <Plus /> Add a chapter
      </Button>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 lg:pl-68">
        <div className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-2xl border bg-card/95 p-3 pl-4 shadow-lg backdrop-blur">
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">
              {pluralize(draft.chapters.length, "chapter")}, {pluralize(topics, "topic")}
            </div>
            <div className={cn("truncate text-xs", detail && total > detail.weeksInYear ? "text-danger" : "text-muted-foreground")}>
              {weeksLabel(total)} planned
              {detail && total > detail.weeksInYear ? ", more than the year has" : detail ? ` of about ${weeksLabel(detail.weeksInYear)}` : ""}
            </div>
          </div>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy}>
            Save syllabus
          </Button>
        </div>
      </div>
    </div>
  );
}
