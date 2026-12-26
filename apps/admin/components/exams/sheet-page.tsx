"use client";
import * as React from "react";
import Link from "next/link";
import { Check, ChevronLeft, ClipboardCheck, Lock, Save, Send, Undo2 } from "lucide-react";
import {
  FLAG_LABEL,
  ReturnSheet,
  gradeFor,
  percentOf,
  type GradingScaleView,
  type MarkFlag,
  type MarkSheetView,
  type SheetDraft,
  type SheetStatus,
  type TestResults,
  mergeTyped,
  sheetDraft,
} from "@erp/contracts";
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
  Field,
  PageHeader,
  Skeleton,
  Textarea,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useDraft } from "@/lib/drafts";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { DraftNote } from "../draft-note";
import { ErrorState, RequirePermission } from "../page-state";
import { SHEET, marks, shortDay } from "./shared";

export function SheetPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={["marks.enter", "marks.verify", "marks.publish", "exams.manage"]}>
      <Sheet id={id} />
    </RequirePermission>
  );
}

/** What a box holds: a mark, AB, EX or nothing. */
type Entry = { value: number | null; flag: MarkFlag | null };
const shown = (e: Entry) => (e.flag === "absent" ? "AB" : e.flag === "exempt" ? "EX" : e.value == null ? "" : marks(e.value));
function parse(text: string): Entry | "bad" {
  const t = text.trim().toUpperCase();
  if (!t) return { value: null, flag: null };
  if (t === "AB" || t === "A") return { value: null, flag: "absent" };
  if (t === "EX" || t === "E") return { value: null, flag: "exempt" };
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? { value: n, flag: null } : "bad";
}

function Sheet({ id }: { id: string }) {
  const { data, error, reload, setData } = useApi<MarkSheetView>(`/marks/sheets/${id}`);
  const scale = useApi<GradingScaleView>("/grading");
  const [text, setText] = React.useState<Record<string, string>>({});
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState<null | "save" | "check">(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [returning, setReturning] = React.useState(false);
  const boxes = React.useRef<(HTMLInputElement | null)[]>([]);

  // the boxes start from the saved marks, and again after each save
  const [loaded, setLoaded] = React.useState<MarkSheetView | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    setText(Object.fromEntries(data.rows.map((r) => [r.student.id, shown(r)])));
  }

  const dirty = Boolean(data && data.rows.some((r) => (text[r.student.id] ?? "") !== shown(r)));
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // marks typed and not saved stay in this browser, and come back over the sheet as it is then
  const drafted = useDraft<SheetDraft>(`marks:${id}`);
  const [took, setTook] = React.useState(false);
  const [restored, setRestored] = React.useState<{ savedAt: string; skipped: number; json: string } | null>(null);
  const saved = React.useMemo(() => (data ? Object.fromEntries(data.rows.map((r) => [r.student.id, shown(r)])) : null), [data]);
  if (drafted.ready && !took && data && saved) {
    setTook(true);
    const d = drafted.found;
    const merged = d && data.can.edit ? mergeTyped(d.data, saved) : null;
    if (d && merged && merged.kept > 0) {
      setText(merged.texts);
      setRestored({ savedAt: d.savedAt, skipped: merged.skipped, json: JSON.stringify(sheetDraft(saved, merged.texts)) });
    } else if (d) drafted.drop();
  }
  const keepDraft = drafted.save;
  const editable = Boolean(data?.can.edit);
  React.useEffect(() => {
    if (!took || !saved || !editable) return;
    const d = sheetDraft(saved, text);
    if (d && restored && JSON.stringify(d) === restored.json) return;
    keepDraft(d);
  }, [took, saved, text, editable, restored, keepDraft]);
  const forgetDraft = () => {
    drafted.drop();
    setRestored(null);
  };

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-32" />
        <Skeleton className="mb-6 h-8 w-64" />
        <Skeleton className="mb-6 h-20" />
        <Skeleton className="h-96" />
      </div>
    );

  const v = data;
  const bands = scale.data?.bands ?? [];
  const parsed = v.rows.map((r) => parse(text[r.student.id] ?? ""));
  const bad = parsed.map((p, i) =>
    p === "bad"
      ? "Type marks, AB or EX."
      : p.value != null && p.value > v.paper.maxMarks
        ? `More than ${marks(v.paper.maxMarks)}.`
        : errors[`marks.${i}.value`],
  );
  const filled = parsed.filter((p) => p !== "bad" && (p.value != null || p.flag)).length;
  const editing = v.can.edit;
  const published = v.status === "published";
  const test = v.kind === "test";
  // a class test's submit sends the marks out when the school leaves it to the teacher
  const submitSends = test && v.release === "teacher";
  const checkSends = test && v.release === "checked";

  // live figures from the boxes as typed
  const counted = parsed.filter((p): p is Entry => p !== "bad" && p.flag !== "exempt" && (p.value != null || p.flag === "absent"));
  const values = counted.map((p) => p.value ?? 0);
  const average = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
  const highest = values.length ? Math.max(...values) : null;
  const passed = v.paper.passMarks == null ? counted.length : counted.filter((p) => (p.value ?? -1) >= v.paper.passMarks!).length;

  const body = (submit: boolean) => ({
    marks: v.rows.map((r, i) => {
      const p = parsed[i]!;
      return { studentId: r.student.id, value: p === "bad" ? null : p.value, flag: p === "bad" ? null : p.flag };
    }),
    submit,
  });

  /** The first box with a problem, focused; null when every box is fine. */
  const firstBad = () => {
    const first = bad.findIndex(Boolean);
    if (first < 0) return null;
    boxes.current[first]?.focus();
    return `${v.rows[first]!.student.name}: ${bad[first]}`;
  };
  const save = async () => {
    const problem = firstBad();
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy("save");
    try {
      setData(await api.put<MarkSheetView>(`/marks/sheets/${v.id}`, body(false)));
      forgetDraft();
      setErrors({});
      toast.success(published ? (test ? "Marks changed: families see the new marks" : "Marks changed: report cards are being made again") : "Marks saved");
    } catch (e) {
      const f = apiFieldErrors(e);
      if (f) setErrors(f);
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  // inside the confirm dialog, which shows a refusal and stays open
  const submit = async () => {
    try {
      setData(await api.put<MarkSheetView>(`/marks/sheets/${v.id}`, body(true)));
      forgetDraft();
      setErrors({});
      toast.success(submitSends ? "The marks are out: each family sees their child's mark" : "Submitted for checking");
    } catch (e) {
      const f = apiFieldErrors(e);
      if (f) setErrors(f);
      throw e;
    }
  };

  const markChecked = async () => {
    setBusy("check");
    try {
      setData(await api.post<MarkSheetView>(`/marks/sheets/${v.id}/check`, {}));
      toast.success(checkSends ? "Checked: the marks are out to families" : "Marked as checked");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const move = (i: number, by: number) => {
    const j = Math.min(Math.max(0, i + by), v.rows.length - 1);
    boxes.current[j]?.focus();
    boxes.current[j]?.select();
  };
  const onKey = (i: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      move(i, 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(i, -1);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      void save();
    }
  };
  // a column pasted from Excel fills this box and the ones below
  const onPaste = (i: number) => (e: React.ClipboardEvent<HTMLInputElement>) => {
    const lines = e.clipboardData
      .getData("text")
      .split(/\r?\n/)
      .map((l) => l.split("\t")[0]!.trim());
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    setText((t) => {
      const next = { ...t };
      lines.forEach((l, k) => {
        const r = v.rows[i + k];
        if (r) next[r.student.id] = l;
      });
      return next;
    });
    toast.success(`Pasted ${pluralize(Math.min(lines.length, v.rows.length - i), "mark")}`);
  };
  const set = (studentId: string, value: string) => setText((t) => ({ ...t, [studentId]: value }));

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow={
          <Link href={test ? "/exams/tests" : `/exams/${v.exam.id}`} className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> {test ? "Class tests" : v.exam.name}
          </Link>
        }
        title={test ? `${v.exam.name}: ${v.section.label} · ${v.subject.name}` : `${v.section.label} · ${v.subject.name}`}
        description={
          <>
            {test ? "Class test, " : "Written "}
            {shortDay(v.paper.date)} · out of {marks(v.paper.maxMarks)}
            {v.paper.passMarks != null ? `, pass ${marks(v.paper.passMarks)}` : ""}
            {v.teacher ? ` · ${v.teacher}` : ""}
            {v.paper.syllabus ? ` · ${v.paper.syllabus}` : ""}
          </>
        }
        actions={<Badge tone={SHEET[v.status].tone}>{SHEET[v.status].label}</Badge>}
      />

      <Steps v={v} />
      {test && v.status !== "published" && v.release && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Send className="size-3.5" /> {RELEASE_LINE[v.release]}
        </p>
      )}

      <div className="mt-6 space-y-4">
        {v.status === "open" && v.returnNote && (
          <Note tone="danger" title="Sent back for a fix">
            &ldquo;{v.returnNote}&rdquo; Change the marks, then submit them again.
          </Note>
        )}
        {published && editing && (
          <Note tone="warning" title="The results are out">
            {test
              ? "A mark you change here reaches the family's app at once, and each change is in the audit log with the before and after."
              : "A mark you change here reaches the family's app at once, the class's report cards are made again, and each change is in the audit log with the before and after."}
          </Note>
        )}
        {restored && dirty && (
          <DraftNote
            savedAt={restored.savedAt}
            skipped={restored.skipped}
            onDiscard={() => {
              forgetDraft();
              if (saved) setText(saved);
            }}
          />
        )}
        {v.lockedBecause && (
          <Note tone="info">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="size-3.5" /> {v.lockedBecause}
            </span>
          </Note>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Figure
            label="Entered"
            value={`${filled} / ${v.rows.length}`}
            hint={filled === v.rows.length ? "Every student has a mark" : `${v.rows.length - filled} to go`}
          />
          <Figure
            label="Average"
            value={average == null ? "–" : marks(average)}
            hint={average == null ? "No marks yet" : `${percentOf(average, v.paper.maxMarks)}%`}
          />
          <Figure label="Highest" value={highest == null ? "–" : marks(highest)} hint={`out of ${marks(v.paper.maxMarks)}`} />
          <Figure
            label="Passed"
            value={`${passed} / ${counted.length}`}
            hint={v.paper.passMarks == null ? "No pass mark" : `${pluralize(counted.length - passed, "student")} below ${marks(v.paper.passMarks)}`}
          />
        </div>

        <Card className="overflow-hidden">
          {editing && (
            <p className="border-b bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
              Type the marks and press Enter to go down. AB for absent (counts as 0), EX for exempt (left out). You can paste a column from Excel.
            </p>
          )}
          <table className="w-full text-sm">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th className="w-14 px-4 py-2.5 text-left font-medium">Roll</th>
                <th className="px-4 py-2.5 text-left font-medium">Student</th>
                <th className="w-44 px-4 py-2.5 text-left font-medium">Marks</th>
                <th className="hidden w-28 px-4 py-2.5 text-right font-medium sm:table-cell">%</th>
                <th className="hidden w-24 px-4 py-2.5 text-left font-medium sm:table-cell">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {v.rows.map((r, i) => {
                const p = parsed[i]!;
                const err = bad[i];
                const pct = p !== "bad" && p.value != null ? percentOf(p.value, v.paper.maxMarks) : p !== "bad" && p.flag === "absent" ? 0 : null;
                const fails =
                  p !== "bad" &&
                  v.paper.passMarks != null &&
                  p.flag !== "exempt" &&
                  (p.value != null || p.flag === "absent") &&
                  (p.value ?? 0) < v.paper.passMarks;
                const grade = pct == null ? null : gradeFor(bands, pct);
                return (
                  <tr key={r.student.id} className={cn(err && "bg-danger-soft/40")}>
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">{r.student.rollNo ?? "–"}</td>
                    <td className="px-4 py-2">
                      <span className="block font-medium">{r.student.name}</span>
                      <span className="text-xs text-muted-foreground">{err ? <span className="text-danger">{err}</span> : r.student.admissionNo}</span>
                    </td>
                    <td className="px-4 py-2">
                      {editing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={(el) => {
                              boxes.current[i] = el;
                            }}
                            value={text[r.student.id] ?? ""}
                            onChange={(e) => set(r.student.id, e.target.value.slice(0, 6))}
                            onKeyDown={onKey(i)}
                            onPaste={onPaste(i)}
                            onFocus={(e) => e.target.select()}
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={`${r.student.name}'s marks`}
                            aria-invalid={Boolean(err) || undefined}
                            className={cn(
                              "h-9 w-20 rounded-lg border border-input bg-card px-2 text-center text-sm font-medium tabular-nums shadow-[0_1px_1px_rgb(0_0_0/0.04)] outline-none transition focus-visible:border-primary-ink focus-visible:ring-4 focus-visible:ring-primary-ink/20",
                              err && "border-danger focus-visible:border-danger focus-visible:ring-danger/20",
                              p !== "bad" && p.flag && "text-muted-foreground",
                              fails && !err && "text-danger",
                            )}
                          />
                          {(["absent", "exempt"] as const).map((f) => (
                            <Tooltip key={f} content={FLAG_LABEL[f]}>
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => set(r.student.id, p !== "bad" && p.flag === f ? "" : f === "absent" ? "AB" : "EX")}
                                aria-pressed={p !== "bad" && p.flag === f}
                                className={cn(
                                  "h-7 rounded-md border px-1.5 text-[11px] font-semibold transition",
                                  p !== "bad" && p.flag === f ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                                )}
                              >
                                {f === "absent" ? "AB" : "EX"}
                              </button>
                            </Tooltip>
                          ))}
                        </div>
                      ) : (
                        <span className={cn("font-medium tabular-nums", fails && "text-danger", !shown(r) && "text-muted-foreground")}>
                          {r.flag ? FLAG_LABEL[r.flag] : shown(r) || "Not entered"}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2 text-right tabular-nums text-muted-foreground sm:table-cell">{pct == null ? "–" : `${pct}%`}</td>
                    <td className="hidden px-4 py-2 sm:table-cell">{grade ? <Badge tone={fails ? "danger" : "primary"}>{grade.grade}</Badge> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {v.rows.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No students in {v.section.label}.</p>}
        </Card>
      </div>

      {(editing || v.can.check || v.can.reopen || v.can.publish) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className="text-sm text-muted-foreground">
              {editing
                ? dirty
                  ? "Changes not saved yet. They're kept in this browser until you save."
                  : published
                    ? "Changes reach families when saved"
                    : `${filled} of ${v.rows.length} entered`
                : v.can.check
                  ? `Submitted by ${v.submitted?.by ?? "the teacher"}. Look the marks over, then ${checkSends ? "check them to send them to families" : "mark them as checked"}.`
                  : v.can.publish
                    ? `${v.status === "checked" ? "Checked" : `Submitted by ${v.submitted?.by ?? "the teacher"}`}. Publish to send each family their child's mark.`
                    : "Checked. Send it back if a mark needs changing."}
            </p>
            <div className="flex flex-wrap gap-2">
              {v.can.reopen && (
                <Button variant="outline" onClick={() => setReturning(true)} disabled={busy !== null}>
                  <Undo2 className="size-4" /> Send back
                </Button>
              )}
              {v.can.check && (
                <Button variant={v.can.publish ? "outline" : "default"} onClick={markChecked} loading={busy === "check"} disabled={busy !== null}>
                  <ClipboardCheck className="size-4" /> {checkSends ? "Check and send to families" : "Mark as checked"}
                </Button>
              )}
              {v.can.publish && (
                <Button onClick={() => setPublishing(true)} disabled={busy !== null}>
                  <Send className="size-4" /> Publish to families
                </Button>
              )}
              {editing && (
                <Button variant={v.can.submit ? "outline" : "default"} onClick={save} loading={busy === "save"} disabled={busy !== null || !dirty}>
                  <Save className="size-4" /> Save
                </Button>
              )}
              {v.can.submit && (
                <Button
                  onClick={() => {
                    const problem = firstBad();
                    if (problem) toast.error(problem);
                    else setSubmitting(true);
                  }}
                  disabled={busy !== null}
                >
                  <Send className="size-4" /> {submitSends ? "Send to families" : "Submit for checking"}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={submitting}
        onOpenChange={setSubmitting}
        tone="default"
        title={submitSends ? "Send the marks to families?" : "Submit for checking?"}
        description={
          filled < v.rows.length ? (
            <>
              {pluralize(v.rows.length - filled, "student")} {v.rows.length - filled === 1 ? "has" : "have"} no mark yet. Every student needs marks, or AB
              (absent) or EX (exempt), before the sheet can be {submitSends ? "sent" : "submitted"}.
            </>
          ) : submitSends ? (
            <>
              Each family sees their child&apos;s mark and the class average in the app at once. A mark can be changed later only by someone allowed to change
              marks after they are out.
            </>
          ) : checkSends ? (
            <>
              The class teacher or the principal checks the marks next, and they go to families when checked. You can change them again only if the sheet is
              sent back.
            </>
          ) : test ? (
            <>The office sends the marks to families next. You can change them again only if the sheet is sent back.</>
          ) : (
            <>The class teacher or the principal checks the marks next. You can change them again only if the sheet is sent back.</>
          )
        }
        confirmLabel={submitSends ? "Send to families" : "Submit"}
        disabled={filled < v.rows.length}
        onConfirm={submit}
      />
      <ConfirmDialog
        open={publishing}
        onOpenChange={setPublishing}
        tone="default"
        title="Send the marks to families?"
        description={
          <>
            Each family in {v.section.label} sees their child&apos;s {v.subject.name} mark in {v.exam.name}, with the class average ({marks(v.stats.average)}).
          </>
        }
        confirmLabel="Publish to families"
        onConfirm={async () => {
          setData(await api.post<MarkSheetView>(`/marks/sheets/${v.id}/publish`, {}));
          toast.success("The marks are out to families");
        }}
      />
      <SendBack open={returning} onOpenChange={setReturning} sheet={v} onDone={setData} />
    </div>
  );
}

const WHEN = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
/** "17 Dec, 12:09 am" */
const when = (iso: string) => WHEN.format(new Date(iso));

const STEPS: { status: SheetStatus; label: string }[] = [
  { status: "open", label: "Entered" },
  { status: "submitted", label: "Submitted" },
  { status: "checked", label: "Checked" },
  { status: "published", label: "Results out" },
];

const RELEASE_LINE: Record<TestResults, string> = {
  teacher: "The marks go to families when the teacher sends them.",
  checked: "The marks go to families when the class teacher or the principal checks them.",
  office: "The marks go to families when the office publishes them, after the teacher submits.",
};

/** A class test's steps, as the school releases its marks. */
function stepsOf(v: MarkSheetView) {
  if (v.kind !== "test") return STEPS;
  const out = { status: "published" as const, label: "Out to families" };
  if (v.release === "teacher") return [STEPS[0]!, out];
  if (v.release === "checked") return [STEPS[0]!, STEPS[1]!, out];
  return [...STEPS.slice(0, 3), out];
}

/** Where the sheet is: entered, submitted, checked, out, with who and when. */
function Steps({ v }: { v: MarkSheetView }) {
  const steps = stepsOf(v);
  const at = Math.max(
    0,
    steps.findIndex((s) => s.status === v.status),
  );
  const note: Record<SheetStatus, string | null> = {
    open: v.teacher ? `By ${v.teacher}` : null,
    submitted: v.submitted ? `${v.submitted.by ?? "Someone"}, ${when(v.submitted.at)}` : null,
    checked: v.checked ? `${v.checked.by ?? "Someone"}, ${when(v.checked.at)}` : null,
    published: v.publishedAt
      ? v.kind === "test" && v.checked
        ? `Checked by ${v.checked.by ?? "someone"}, ${when(v.publishedAt)}`
        : when(v.publishedAt)
      : null,
  };
  const notes = steps.map((s) => note[s.status]);
  return (
    <Card className="p-4 sm:p-5">
      <ol className={cn("grid gap-4", steps.length === 4 ? "sm:grid-cols-4" : steps.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {steps.map((s, i) => {
          const done = i < at || (i === at && s.status !== "open") || v.status === "published";
          const here = i === at;
          return (
            <li key={s.status} className="flex items-start gap-3">
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-full border text-xs font-semibold",
                  done ? "border-success bg-success text-white" : here ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "border-border text-muted-foreground",
                )}
              >
                {done ? <Check className="size-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className={cn("text-sm font-medium", !done && !here && "text-muted-foreground")}>{s.label}</p>
                <p className="text-xs text-muted-foreground">
                  {notes[i] ?? (here && s.status === "open" ? (v.returnNote ? "Sent back for a fix" : "In progress") : "")}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function Figure({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

function SendBack({
  open,
  onOpenChange,
  sheet,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sheet: MarkSheetView;
  onDone: (v: MarkSheetView) => void;
}) {
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setNote("");
      setErrors({});
    }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = check(ReturnSheet, { note });
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      onDone(await api.post<MarkSheetView>(`/marks/sheets/${sheet.id}/return`, c.data));
      toast.success(`Sent back${sheet.teacher ? ` to ${sheet.teacher}` : ""}`);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Send the marks back</DialogTitle>
            <DialogDescription>{sheet.teacher ?? "The teacher"} is told in the app with your note, changes the marks and submits them again.</DialogDescription>
          </DialogHeader>
          <Field label="What needs fixing" error={errors.note ?? errors._} required>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={300}
              placeholder="Roll 7's marks look swapped with roll 8's."
              autoFocus
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <Undo2 className="size-4" /> Send back
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
