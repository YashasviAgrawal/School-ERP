"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, Lock, PencilLine, Send, ShieldCheck, Undo2, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { publishTestAction, saveMarksAction, sendBackMarksAction, submitMarksAction, verifyMarksAction } from "@/server/modules/assessments/actions";
import type { MarksSheet } from "@/server/modules/assessments/marks";
import { fmtMarks } from "@/lib/grades";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";
import type { T } from "@/lib/i18n";

type Surface = "teacher" | "admin";
type Parsed = { value: number | null; flag: "AB" | "EX" | null; error: "format" | "over" | null };

/** "18", "17.5", "AB" / "a", "EX" / "e", or empty. */
function parse(raw: string, max: number): Parsed {
  const v = raw.trim().toUpperCase();
  if (!v) return { value: null, flag: null, error: null };
  if (v === "AB" || v === "A") return { value: null, flag: "AB", error: null };
  if (v === "EX" || v === "E") return { value: null, flag: "EX", error: null };
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return { value: null, flag: null, error: "format" };
  const n = Number(v);
  if (n > max) return { value: null, flag: null, error: "over" };
  return { value: n, flag: null, error: null };
}

/** Why the sheet is locked, in the reader's language. */
function lockText(t: T, sheet: MarksSheet): string | null {
  const code = sheet.reasonCode;
  if (!code) return sheet.reason;
  const L = t.teacher.mk.lock;
  return code === "not_held" ? L.not_held(t.date(sheet.assessment.date, "dayMonth"), sheet.assessment.kind === "test") : L[code];
}
const show = (s: { value: number | null; flag: string | null }) => s.flag ?? (s.value != null ? fmtMarks(s.value) : "");

const draftKey = (id: string) => `marks:draft:${id}`;
const subscribeStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

export function MarksEntry({ sheet, surface }: { sheet: MarksSheet; surface: Surface }) {
  const router = useRouter();
  const t = useT();
  const M = t.teacher.mk;
  const a = sheet.assessment;
  const locked = lockText(t, sheet);
  const r = sheet.rights;
  const [correcting, setCorrecting] = React.useState(false);
  const editable = r.edit || (r.editPublished && correcting);
  const server = React.useMemo(() => Object.fromEntries(sheet.students.map((s) => [s.id, show(s)])), [sheet.students]);
  const [raw, setRaw] = React.useState<Record<string, string>>(server);
  const [saved, setSaved] = React.useState<Record<string, string>>(server);
  const [prevServer, setPrevServer] = React.useState(server);
  const [state, setState] = React.useState<"idle" | "saving" | "saved" | "offline" | "error">("idle");
  const [savedAt, setSavedAt] = React.useState<Date | null>(null);
  const [confirm, setConfirm] = React.useState<null | "submit" | "verify" | "publish">(null);
  const [backOpen, setBackOpen] = React.useState(false);
  const [reasonOpen, setReasonOpen] = React.useState(false);
  const inputs = React.useRef<(HTMLInputElement | null)[]>([]);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // the server is the truth after every refresh; anything typed since the last save is kept
  if (prevServer !== server) {
    setPrevServer(server);
    setRaw((cur) => {
      const next = { ...server };
      for (const [k, v] of Object.entries(cur)) if (v !== (saved[k] ?? "")) next[k] = v;
      return next;
    });
    setSaved(server);
  }

  // marks typed with no network last time stay on this phone until they reach the school
  const draftRaw = React.useSyncExternalStore(
    subscribeStorage,
    () => localStorage.getItem(draftKey(a.id)),
    () => null,
  );
  const draft = React.useMemo(() => {
    try {
      const d = draftRaw ? (JSON.parse(draftRaw) as Record<string, string>) : null;
      return d && Object.keys(d).length ? d : null;
    } catch {
      return null;
    }
  }, [draftRaw]);
  const draftWaiting = r.edit && draft && Object.entries(draft).some(([k, v]) => (raw[k] ?? "") !== v) ? Object.keys(draft).length : 0;

  const parsed = React.useMemo(() => Object.fromEntries(sheet.students.map((s) => [s.id, parse(raw[s.id] ?? "", a.maxMarks)])), [raw, sheet.students, a.maxMarks]);
  const dirty = React.useMemo(
    () =>
      sheet.students
        .filter((s) => (raw[s.id] ?? "") !== (saved[s.id] ?? "") && !parsed[s.id].error)
        .map((s) => ({ studentId: s.id, value: parsed[s.id].value, flag: parsed[s.id].flag })),
    [raw, saved, parsed, sheet.students],
  );

  const save = React.useCallback(async () => {
    if (!r.edit || !dirty.length) return true;
    const list = dirty;
    const sent = Object.fromEntries(list.map((e) => [e.studentId, raw[e.studentId] ?? ""]));
    setState("saving");
    try {
      const res = await saveMarksAction(a.id, list, {}, surface);
      if (!res.ok) {
        setState("error");
        toast.error(res.error.message);
        return false;
      }
      setSaved((cur) => ({ ...cur, ...sent }));
      localStorage.removeItem(draftKey(a.id));
      setState("saved");
      setSavedAt(new Date());
      return true;
    } catch {
      // no network: keep it on the phone and try again when it's back
      localStorage.setItem(draftKey(a.id), JSON.stringify(sent));
      setState("offline");
      return false;
    }
  }, [a.id, dirty, raw, r.edit, surface]);

  // autosave a moment after typing stops
  React.useEffect(() => {
    if (!r.edit || !dirty.length) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [r.edit, dirty, save]);

  React.useEffect(() => {
    const back = () => void save();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [save]);

  const set = (id: string, v: string) => setRaw((cur) => ({ ...cur, [id]: v }));
  const move = (i: number, d: number) => {
    const el = inputs.current[i + d];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const values = sheet.students.map((s) => parsed[s.id]);
  const entered = values.filter((p) => p.value != null || p.flag).length;
  const invalid = values.filter((p) => p.error).length;
  const scores = values.filter((p) => p.value != null).map((p) => p.value!);
  const avg = scores.length ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10 : null;
  const absent = values.filter((p) => p.flag === "AB").length;
  const exempt = values.filter((p) => p.flag === "EX").length;
  const below = a.passingMarks != null ? values.filter((p) => p.flag === "AB" || (p.value != null && p.value < a.passingMarks!)).length : null;
  const complete = entered === sheet.students.length && !invalid;

  const statusBadge =
    a.status === "published" ? (
      <Badge tone="success">{M.badge.published}</Badge>
    ) : a.status === "verified" ? (
      <Badge tone="info">{M.badge.verified}</Badge>
    ) : a.status === "submitted" ? (
      <Badge tone="warning">{M.badge.submitted}</Badge>
    ) : !r.held ? (
      <Badge tone="neutral">{M.upcoming}</Badge>
    ) : (
      <Badge tone="primary">{M.openForMarks}</Badge>
    );

  return (
    <div className="pb-28">
      {/* summary strip */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {statusBadge}
        <span className="text-sm text-muted-foreground">
          {M.outOf} <span className="font-semibold text-foreground">{fmtMarks(a.maxMarks)}</span>
          {a.passingMarks != null && M.pass(fmtMarks(a.passingMarks))}
        </span>
        {r.edit && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
            {state === "saving" && (
              <>
                <Loader2 className="size-3.5 animate-spin" /> {M.saving}
              </>
            )}
            {state === "saved" && savedAt && (
              <>
                <CheckCircle2 className="size-3.5 text-success" /> {M.savedAt(t.time(savedAt))}
              </>
            )}
            {state === "offline" && (
              <>
                <CloudOff className="size-3.5 text-warning" /> {M.savedPhone}
              </>
            )}
            {state === "error" && (
              <>
                <AlertTriangle className="size-3.5 text-danger" /> {M.notSaved}
              </>
            )}
          </span>
        )}
      </div>

      {draftWaiting > 0 && draft && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-warning/40 bg-warning-soft p-3 text-sm">
          <CloudOff className="size-4 shrink-0 text-warning" />
          <p className="flex-1">{M.draftWaiting(draftWaiting)}</p>
          <Button size="sm" onClick={() => setRaw((cur) => ({ ...cur, ...draft }))}>
            {M.sendNow}
          </Button>
        </div>
      )}
      {sheet.returned && (
        <div className="mb-4 flex gap-3 rounded-xl border border-warning/40 bg-warning-soft p-3 text-sm">
          <Undo2 className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">{M.sentBackTitle}</p>
            <p className="text-muted-foreground">{sheet.returned}</p>
          </div>
        </div>
      )}
      {locked && !sheet.returned && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
          <Lock className="size-4 shrink-0" />
          <span className="flex-1">{locked}</span>
          {r.editPublished && !correcting && (
            <Button size="sm" variant="outline" onClick={() => setCorrecting(true)}>
              <PencilLine /> {M.correct}
            </Button>
          )}
        </div>
      )}

      <div className="mb-3 grid grid-cols-4 gap-2 text-center">
        {[
          [M.entered, `${entered}/${sheet.students.length}`],
          [M.average, avg != null ? fmtMarks(avg) : "–"],
          [M.highest, scores.length ? fmtMarks(Math.max(...scores)) : "–"],
          [below != null ? M.belowPass : t.status.absent, below != null ? String(below) : String(absent)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-card px-2 py-2.5 shadow-soft">
            <p className="text-lg font-semibold tabular-nums leading-none">{v}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{k}</p>
          </div>
        ))}
      </div>

      <ol className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
        {sheet.students.map((s, i) => {
          const p = parsed[s.id];
          const v = raw[s.id] ?? "";
          const pass = a.passingMarks != null && p.value != null && p.value < a.passingMarks;
          return (
            <li key={s.id} className={cn("flex items-center gap-3 px-3 py-2.5", p.error && "bg-danger-soft/40")}>
              <span className="w-7 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{s.rollNumber ?? i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.name}</p>
                {p.error ? <p className="text-xs text-danger">{p.error === "over" ? M.moreThan(fmtMarks(a.maxMarks)) : M.useNumber}</p> : pass ? <p className="text-xs text-warning">{M.belowPassMark}</p> : null}
              </div>
              {editable ? (
                <>
                  <div className="flex gap-1">
                    {(["AB", "EX"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => set(s.id, p.flag === f ? "" : f)}
                        className={cn(
                          "h-9 rounded-lg border px-2 text-xs font-semibold transition",
                          p.flag === f ? (f === "AB" ? "border-danger bg-danger text-white" : "border-info bg-info text-white") : "text-muted-foreground hover:bg-muted",
                        )}
                        aria-pressed={p.flag === f}
                        title={f === "AB" ? t.status.absent : t.common.exempt}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <input
                    ref={(el) => {
                      inputs.current[i] = el;
                    }}
                    value={v}
                    onChange={(e) => set(s.id, e.target.value)}
                    onBlur={() => r.edit && void save()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "ArrowDown") {
                        e.preventDefault();
                        move(i, 1);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        move(i, -1);
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    inputMode="decimal"
                    enterKeyHint="next"
                    autoComplete="off"
                    aria-label={M.marksFor(s.name)}
                    aria-invalid={!!p.error}
                    placeholder="–"
                    className={cn(
                      "h-10 w-20 rounded-lg border bg-background text-center text-base font-semibold tabular-nums outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20",
                      p.error && "border-danger focus:border-danger focus:ring-danger/20",
                      p.flag && "text-muted-foreground",
                    )}
                  />
                </>
              ) : (
                <span className={cn("w-20 text-right text-base font-semibold tabular-nums", p.flag === "AB" && "text-danger", p.flag === "EX" && "text-info", pass && "text-warning")}>
                  {v || "–"}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {editable && <p className="mt-2 text-xs text-muted-foreground">{M.typeHint}</p>}

      {/* action bar */}
      <div
        className={cn(
          "fixed inset-x-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80",
          surface === "teacher" ? "mx-auto max-w-[480px]" : "bottom-0 lg:left-64",
        )}
        style={surface === "teacher" ? { bottom: "calc(env(safe-area-inset-bottom) + 68px)" } : undefined}
      >
        <div className={cn("flex items-center gap-2", surface === "admin" && "mx-auto max-w-3xl")}>
          <p className="mr-auto text-sm text-muted-foreground">
            {r.edit ? (complete ? M.allHave : M.left(sheet.students.length - entered, invalid)) : sheet.people.publishedBy ? M.publishedBy(sheet.people.publishedBy) : sheet.people.submittedBy ? M.submittedBy(sheet.people.submittedBy) : null}
          </p>
          {r.sendBack && (
            <Button variant="outline" onClick={() => setBackOpen(true)}>
              <Undo2 /> {M.sendBack}
            </Button>
          )}
          {r.verify && (
            <Button onClick={() => setConfirm("verify")}>
              <ShieldCheck /> {M.markChecked}
            </Button>
          )}
          {r.publish && (
            <Button onClick={() => setConfirm("publish")}>
              <Send /> {M.publish}
            </Button>
          )}
          {r.edit && (
            <Button onClick={() => setConfirm("submit")} disabled={!complete}>
              <CheckCircle2 /> {M.submitMarks}
            </Button>
          )}
          {correcting && (
            <>
              <Button variant="outline" onClick={() => (setCorrecting(false), setRaw(saved))}>
                {t.common.cancel}
              </Button>
              <Button onClick={() => setReasonOpen(true)} disabled={!!invalid || !dirty.length}>
                {M.saveCorrections}
              </Button>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirm === "submit"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={M.submitTitle}
        description={r.verifyStep ? M.submitHintVerify : a.kind === "test" ? M.submitHintTest : M.submitHintExam}
        confirmLabel={M.submit}
        onConfirm={async () => {
          const res = await submitMarksAction(a.id, dirty, surface);
          if (res.ok) {
            localStorage.removeItem(draftKey(a.id));
            toast.success(M.submittedToast, { description: `${a.title} · ${a.sectionLabel}` });
            router.refresh();
          }
          return res;
        }}
      >
        <Summary rows={[[M.students, sheet.students.length], [M.absentAB, absent], [M.exemptEX, exempt], [M.average, avg != null ? fmtMarks(avg) : "–"], ...(below != null ? [[M.belowPassMark, below] as [string, number]] : [])]} />
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "verify"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={M.verifyTitle}
        description={M.verifyHint}
        confirmLabel={M.markChecked}
        onConfirm={async () => {
          const res = await verifyMarksAction(a.id, surface);
          if (res.ok) {
            toast.success(M.checked);
            router.refresh();
          }
          return res;
        }}
      />
      <ConfirmDialog
        open={confirm === "publish"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={M.publishTitle(a.title)}
        description={M.publishHint(sheet.students.length, a.sectionLabel)}
        confirmLabel={M.publishShort}
        onConfirm={async () => {
          const res = await publishTestAction(a.id, surface);
          if (res.ok) {
            toast.success(M.published, { description: M.publishedHint });
            router.refresh();
          }
          return res;
        }}
      >
        <Summary rows={[[M.average, avg != null ? `${fmtMarks(avg)} / ${fmtMarks(a.maxMarks)}` : "–"], [t.status.absent, absent], ...(below != null ? [[M.belowPassMark, below] as [string, number]] : [])]} />
      </ConfirmDialog>
      <NoteDialog
        open={backOpen}
        onOpenChange={setBackOpen}
        title={M.sendBackTitle}
        description={M.sendBackHint}
        label={M.sendBack}
        icon={<UserX />}
        onSubmit={async (note) => {
          const res = await sendBackMarksAction(a.id, note, surface);
          if (res.ok) {
            toast.success(M.sentBackToast);
            router.refresh();
          }
          return res;
        }}
      />
      <NoteDialog
        open={reasonOpen}
        onOpenChange={setReasonOpen}
        title={M.whyTitle}
        description={M.whyHint}
        label={M.saveCorrections}
        onSubmit={async (reason) => {
          const res = await saveMarksAction(a.id, dirty, { reason }, surface);
          if (res.ok) {
            toast.success(M.corrected(res.data.saved));
            setCorrecting(false);
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}

function Summary({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-xl bg-muted/50 p-3 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function NoteDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  icon,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: string;
  label: string;
  icon?: React.ReactNode;
  onSubmit: (note: string) => Promise<{ ok: boolean; error?: { message: string } }>;
}) {
  const t = useT();
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <Dialog open={open} onOpenChange={(o) => (onOpenChange(o), setError(null))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} autoFocus maxLength={300} />
        {error && <p className="text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button
            disabled={pending || note.trim().length < 3}
            onClick={() =>
              start(async () => {
                const res = await onSubmit(note.trim());
                if (!res.ok) setError(res.error?.message ?? t.teacher.mk.wentWrong);
                else {
                  setNote("");
                  onOpenChange(false);
                }
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : icon}
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
