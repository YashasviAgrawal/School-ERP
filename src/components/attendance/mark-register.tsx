"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { BellRing, Check, CheckCheck, ChevronLeft, ChevronRight, CloudOff, History, Info, Lock, PartyPopper, RotateCcw, Send, Sun, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { NEXT_STATUS, STATUS_STYLE } from "@/components/calendar/styles";
import { saveAdminAttendanceAction, saveTeacherAttendanceAction } from "@/server/modules/attendance/actions";
import type { SaveInput } from "@/server/modules/attendance/service";
import { addDays, fmtDate, fmtTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { clearDraft, enqueue, isNetworkError, newKey, queuedFor, readDraft, writeDraft, type Status } from "./offline";

const ORDER: Status[] = ["present", "absent", "late", "leave"];

type Counts = Record<Status, number>;

export type RegisterView = {
  section: { id: string; label: string; className: string };
  date: string;
  today: string;
  day: { kind: "working" | "holiday" | "weekly_off" | "outside_session"; title?: string };
  marked: { counts: Counts; markedAt: string; markedBy: string | null; updatedAt: string | null; updatedBy: string | null } | null;
  window: { canSave: boolean; reason: string | null; mode: "first" | "edit" | "late" | "past_edit" | null };
  students: { id: string; name: string; firstName: string; photo: string | null; rollNumber: number | null; status: Status; approvedLeave: boolean; note: string | null }[];
};

type Outcome = { kind: "saved"; counts: Counts; changed: number; alerted: number; withdrawn: number; first: boolean; at: string } | { kind: "queued" };

function countOf(statuses: Record<string, Status>): Counts {
  const c: Counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const s of Object.values(statuses)) c[s]++;
  return c;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function MarkRegister({ register, surface, basePath }: { register: RegisterView; surface: "teacher" | "admin"; basePath: string }) {
  const { section, date, today, day, marked, window: win, students } = register;
  const base = marked?.updatedAt ?? marked?.markedAt ?? null;
  const initial = React.useMemo(() => Object.fromEntries(students.map((s) => [s.id, s.status])) as Record<string, Status>, [students]);

  const [statuses, setStatuses] = React.useState(initial);
  const [seen, setSeen] = React.useState({ base, initial });
  // A save (here or on another device) brings new props: start again from what's stored.
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  if (seen.base !== base || seen.initial !== initial) {
    setSeen({ base, initial });
    setStatuses(initial);
    // the copy waiting on this phone has just reached the school
    if (outcome?.kind === "queued" && marked && base)
      setOutcome({ kind: "saved", counts: marked.counts, changed: 0, alerted: 0, withdrawn: 0, first: true, at: base });
  }
  const [filter, setFilter] = React.useState<Status | "all">("all");
  const [confirming, setConfirming] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [restored, setRestored] = React.useState(false);
  const [pending, start] = React.useTransition();

  const editable = win.canSave && !outcome;
  const counts = countOf(statuses);
  const changedIds = students.filter((s) => statuses[s.id] !== initial[s.id]).map((s) => s.id);
  const dirty = !marked || changedIds.length > 0;
  const isToday = date === today;
  // Parents hear about an absence only on the day itself.
  const newlyAbsent = isToday ? students.filter((s) => statuses[s.id] === "absent" && (!marked || initial[s.id] !== "absent")) : [];
  const needsReason = surface === "admin" && win.mode === "past_edit";

  // Bring back an unsent draft or a register waiting in the outbox.
  React.useEffect(() => {
    if (!win.canSave) return;
    const t = window.setTimeout(() => {
      const queued = surface === "teacher" ? queuedFor(section.id, date) : null;
      if (queued) {
        setOutcome({ kind: "queued" });
        return;
      }
      const draft = readDraft(section.id, date, base);
      if (!draft) return;
      const next = { ...initial };
      let differs = false;
      for (const id of Object.keys(next)) {
        const s = draft.statuses[id];
        if (s && s !== next[id]) {
          next[id] = s;
          differs = true;
        }
      }
      if (differs) {
        setStatuses(next);
        setRestored(true);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [win.canSave, surface, section.id, date, base, initial]);

  // Keep the work in progress on the phone until it is saved.
  React.useEffect(() => {
    if (!win.canSave || outcome) return;
    if (changedIds.length) writeDraft(section.id, date, { statuses, base, at: Date.now() });
    else clearDraft(section.id, date);
  }, [statuses, changedIds.length, win.canSave, outcome, section.id, date, base]);

  const cycle = (id: string) => setStatuses((s) => ({ ...s, [id]: NEXT_STATUS[s[id]] }));
  const setOne = (id: string, status: Status) => setStatuses((s) => ({ ...s, [id]: status }));
  const allPresent = () =>
    setStatuses(Object.fromEntries(students.map((s) => [s.id, s.approvedLeave && initial[s.id] === "leave" ? "leave" : "present"])) as Record<string, Status>);

  const input = (): SaveInput => ({
    sectionId: section.id,
    date,
    entries: students.map((s) => ({ studentId: s.id, status: statuses[s.id], note: s.note })),
    reason: reason.trim() || null,
  });

  const submit = () =>
    start(async () => {
      setConfirming(false);
      const payload = input();
      const key = newKey();
      const label = `${section.label} · ${fmtDate(date, "short")}`;
      if (surface === "teacher" && !navigator.onLine) {
        enqueue({ key, input: payload, label, queuedAt: Date.now() });
        clearDraft(section.id, date);
        setOutcome({ kind: "queued" });
        return;
      }
      try {
        const res = surface === "teacher" ? await saveTeacherAttendanceAction(payload, key) : await saveAdminAttendanceAction(payload);
        if (!res.ok) {
          toast.error(res.error.message);
          return;
        }
        clearDraft(section.id, date);
        setRestored(false);
        setReason("");
        const d = res.data;
        if (surface === "admin") {
          toast.success(d.changed ? `Saved — ${plural(d.changed, "change")}` : "Saved", {
            description: d.alerted ? `${plural(d.alerted, "parent")} told about the absence.` : undefined,
          });
          return;
        }
        setOutcome({ kind: "saved", counts: d.counts, changed: d.changed, alerted: d.alerted, withdrawn: d.withdrawn, first: d.mode === "first" || d.mode === "late", at: new Date(d.savedAt).toISOString() });
      } catch (e) {
        if (surface === "teacher" && isNetworkError(e)) {
          enqueue({ key, input: payload, label, queuedAt: Date.now() });
          clearDraft(section.id, date);
          setOutcome({ kind: "queued" });
          return;
        }
        toast.error("Couldn't save. Check your connection and try again.");
      }
    });

  const onSubmit = () => {
    if (needsReason && reason.trim().length < 3) return void toast.error("Say why this past day is being changed.");
    if (surface === "teacher" && newlyAbsent.length) setConfirming(true);
    else submit();
  };

  /* ---------------------------------------------------------------- render */

  const prev = addDays(date, -1);
  const next = addDays(date, 1);
  const dayNav = (
    <div className="flex items-center gap-1">
      <Link href={`${basePath}?date=${prev}`} aria-label="Previous day" className="flex size-9 items-center justify-center rounded-full border bg-card text-muted-foreground transition hover:bg-muted active:scale-95">
        <ChevronLeft className="size-4" />
      </Link>
      {next <= today ? (
        <Link href={`${basePath}?date=${next}`} aria-label="Next day" className="flex size-9 items-center justify-center rounded-full border bg-card text-muted-foreground transition hover:bg-muted active:scale-95">
          <ChevronRight className="size-4" />
        </Link>
      ) : (
        <span aria-hidden className="flex size-9 items-center justify-center rounded-full border bg-card text-muted-foreground/30">
          <ChevronRight className="size-4" />
        </span>
      )}
    </div>
  );

  const header = (
    <div className={cn("rounded-3xl border bg-card p-4 shadow-soft", surface === "admin" && "rounded-2xl")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Attendance register</p>
          <h1 className="text-2xl font-semibold tracking-tight">Class {section.label}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm font-medium">
            {fmtDate(date, "weekday")}
            {isToday ? (
              <span className="rounded-full bg-primary/10 px-2 py-px text-xs text-primary">Today</span>
            ) : (
              <Link href={basePath} className="text-xs text-primary">
                Go to today
              </Link>
            )}
          </p>
        </div>
        {dayNav}
      </div>
      {day.kind === "working" && <StatusLine marked={marked} />}
    </div>
  );

  if (day.kind !== "working") {
    return (
      <div className="space-y-4">
        {header}
        <div className="flex flex-col items-center rounded-3xl border border-dashed bg-card/60 px-6 py-12 text-center">
          <span className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
            {day.kind === "holiday" ? <PartyPopper className="size-7" /> : <Sun className="size-7" />}
          </span>
          <p className="text-lg font-semibold">{day.kind === "holiday" ? day.title ?? "Holiday" : day.kind === "weekly_off" ? (isToday ? "No school today" : "No school") : "Outside the session"}</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">{win.reason}</p>
        </div>
      </div>
    );
  }

  if (outcome?.kind === "queued") {
    return (
      <div className="space-y-4">
        {header}
        <div className="flex flex-col items-center rounded-3xl border bg-card px-6 py-10 text-center shadow-soft">
          <span className="mb-4 flex size-16 items-center justify-center rounded-full bg-warning-soft text-warning">
            <CloudOff className="size-8" />
          </span>
          <p className="text-lg font-semibold">Saved on this phone</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">
            There&apos;s no network right now. {section.label}&apos;s attendance will be sent automatically as soon as you&apos;re back online — you can close the app.
          </p>
          <Button asChild variant="outline" className="mt-6">
            <Link href={surface === "teacher" ? "/teacher" : "/admin/attendance"}>Back to home</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (outcome?.kind === "saved") {
    return (
      <div className="space-y-4">
        {header}
        <div className="flex flex-col items-center rounded-3xl border bg-card px-6 py-10 text-center shadow-soft animate-fade-in">
          <span className="mb-4 flex size-16 items-center justify-center rounded-full bg-success text-white shadow-[0_8px_24px_-6px_var(--success)]">
            <Check className="size-8" strokeWidth={3} />
          </span>
          <p className="text-lg font-semibold">{outcome.first ? "Attendance submitted" : outcome.changed ? `${plural(outcome.changed, "change")} saved` : "Nothing changed"}</p>
          <p className="text-sm text-muted-foreground">
            Class {section.label} · {fmtTime(outcome.at)}
          </p>
          <CountChips counts={outcome.counts} className="mt-5 justify-center" />
          {(outcome.alerted > 0 || outcome.withdrawn > 0) && (
            <p className="mt-5 flex items-center gap-2 rounded-xl bg-muted/70 px-3.5 py-2.5 text-left text-sm">
              <BellRing className="size-4 shrink-0 text-primary" />
              <span>
                {outcome.alerted > 0 && `Parents of ${plural(outcome.alerted, "absent student")} have been told.`}
                {outcome.alerted > 0 && outcome.withdrawn > 0 && " "}
                {outcome.withdrawn > 0 && `${plural(outcome.withdrawn, "parent")} got a correction.`}
              </span>
            </p>
          )}
          <div className="mt-6 flex w-full gap-2">
            <Button asChild variant="outline" className="flex-1">
              <Link href="/teacher">Back to home</Link>
            </Button>
            {win.canSave && (
              <Button variant="soft" className="flex-1" onClick={() => setOutcome(null)}>
                <History /> Review
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Not taken, and too late to take: don't show a register full of default "present".
  if (!marked && !win.canSave) {
    return (
      <div className="space-y-4">
        {header}
        <div className="flex flex-col items-center rounded-3xl border border-dashed bg-card/60 px-6 py-12 text-center">
          <span className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <Lock className="size-6" />
          </span>
          <p className="text-lg font-semibold">{date > today ? "Not yet" : "Attendance wasn't taken"}</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">{win.reason}</p>
        </div>
      </div>
    );
  }

  const visible = filter === "all" ? students : students.filter((s) => statuses[s.id] === filter);
  const submitLabel = !marked ? (win.mode === "late" ? "Send attendance" : "Submit attendance") : changedIds.length ? `Save ${plural(changedIds.length, "change")}` : "No changes";

  return (
    <div className={cn("space-y-3", surface === "teacher" && "pb-20")}>
      {header}

      {/* summary — tap to show only those students */}
      <div className="grid grid-cols-4 gap-2">
        {ORDER.map((s) => {
          const st = STATUS_STYLE[s];
          const on = filter === s;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(on ? "all" : s)}
              className={cn(
                "flex flex-col items-center rounded-2xl border bg-card py-2.5 shadow-soft transition active:scale-[0.97]",
                on && "border-transparent ring-2 ring-primary",
                counts[s] === 0 && !on && "opacity-60",
              )}
            >
              <span className="text-xl font-semibold tabular-nums">{counts[s]}</span>
              <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <span className={cn("size-1.5 rounded-full", st.dot)} />
                {st.label}
              </span>
            </button>
          );
        })}
      </div>

      {(win.reason || restored) && (
        <div className={cn("flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-sm", win.canSave ? "bg-info-soft text-info" : "bg-muted text-muted-foreground")}>
          {win.canSave ? <Info className="mt-0.5 size-4 shrink-0" /> : <Lock className="mt-0.5 size-4 shrink-0" />}
          <div className="min-w-0 flex-1">
            {restored ? "We kept the changes you hadn't saved." : win.reason}
            {restored && win.reason && <span className="block opacity-80">{win.reason}</span>}
          </div>
          {restored && (
            <button
              type="button"
              className="flex shrink-0 items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
              onClick={() => {
                setStatuses(initial);
                setRestored(false);
                clearDraft(section.id, date);
              }}
            >
              <Undo2 className="size-3.5" /> Discard
            </button>
          )}
        </div>
      )}

      {editable && (
        <div className="flex items-center justify-between gap-2 px-1">
          <p className="text-xs text-muted-foreground">
            {surface === "teacher" ? (
              <>
                Everyone starts <b className="font-medium text-success">present</b>. Tap a name to change.
              </>
            ) : (
              "Everyone starts present. Pick a status for anyone who isn't."
            )}
          </p>
          <div className="flex shrink-0 gap-1">
            {changedIds.length > 0 && marked && (
              <Button variant="ghost" size="sm" onClick={() => setStatuses(initial)}>
                <RotateCcw /> Undo
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={allPresent} disabled={counts.present + students.filter((s) => s.approvedLeave && statuses[s.id] === "leave").length === students.length}>
              <CheckCheck /> All present
            </Button>
          </div>
        </div>
      )}

      {students.length === 0 ? (
        <p className="rounded-2xl bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">No students were in this class on this day.</p>
      ) : (
        <ul className={cn("overflow-hidden rounded-2xl border bg-card shadow-soft", surface === "admin" && "sm:grid sm:grid-cols-2 sm:divide-x-0")}>
          {visible.map((s) => (
            <RegisterRow
              key={s.id}
              student={s}
              status={statuses[s.id]}
              changed={!!marked && statuses[s.id] !== initial[s.id]}
              editable={editable}
              surface={surface}
              onCycle={() => cycle(s.id)}
              onSet={(v) => setOne(s.id, v)}
            />
          ))}
          {visible.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground sm:col-span-2">Nobody is marked {STATUS_STYLE[filter as Status].label.toLowerCase()}.</li>}
        </ul>
      )}

      {editable && students.length > 0 && (
        <SubmitBar surface={surface}>
          {needsReason || (surface === "admin" && marked) ? (
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={needsReason ? "Reason for changing a past day (required)" : "Reason (optional) — kept in the audit log"}
              rows={1}
              className="min-h-10 flex-1 resize-none"
              aria-label="Reason"
            />
          ) : surface === "admin" ? (
            <p className="flex-1 text-sm text-muted-foreground">
              {counts.present + counts.late} of {students.length} in school
            </p>
          ) : null}
          <Button size={surface === "teacher" ? "xl" : "lg"} className={cn(surface === "teacher" && "w-full shadow-lifted")} disabled={!dirty} loading={pending} onClick={onSubmit}>
            {!pending && <Send />}
            {submitLabel}
            {surface === "teacher" && !marked && <span className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums">{counts.present + counts.late}/{students.length}</span>}
          </Button>
        </SubmitBar>
      )}

      <Sheet open={confirming} onOpenChange={setConfirming}>
        <SheetContent side="bottom" className="mx-auto max-w-[480px]">
          <div className="space-y-4 px-5 pb-5 pt-2">
            <div>
              <SheetTitle className="text-lg">Submit attendance for {section.label}?</SheetTitle>
              <SheetDescription className="mt-0.5">
                {counts.present + counts.late} of {students.length} in school today.
              </SheetDescription>
            </div>
            <CountChips counts={counts} />
            <div className="rounded-2xl border bg-danger-soft/40 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-danger">Absent · {newlyAbsent.length}</p>
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {newlyAbsent.map((s) => (
                  <li key={s.id} className="flex items-center gap-2.5 text-sm font-medium">
                    <Avatar name={s.name} src={s.photo} size={28} />
                    {s.name}
                    {s.rollNumber != null && <span className="text-xs font-normal text-muted-foreground">Roll {s.rollNumber}</span>}
                  </li>
                ))}
              </ul>
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <BellRing className="mt-0.5 size-4 shrink-0 text-primary" />
              Parents of {plural(newlyAbsent.length, "absent student")} will get a notification now. If you made a mistake, correct it today and they&apos;ll be told.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" onClick={() => setConfirming(false)}>
                Go back
              </Button>
              <Button size="lg" loading={pending} onClick={submit}>
                Submit
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function SubmitBar({ surface, children }: { surface: "teacher" | "admin"; children: React.ReactNode }) {
  if (surface === "admin")
    return <div className="sticky bottom-0 z-10 -mx-1 flex items-end gap-3 rounded-2xl border bg-card/95 p-3 shadow-lifted backdrop-blur">{children}</div>;
  // sits just above the bottom tab bar
  return (
    <div className="fixed inset-x-0 z-20 mx-auto max-w-[480px] px-4" style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}>
      {children}
    </div>
  );
}

function StatusLine({ marked }: { marked: RegisterView["marked"] }) {
  if (!marked)
    return (
      <p className="mt-3 flex items-center gap-2 rounded-xl bg-warning-soft/70 px-3 py-2 text-sm font-medium">
        <span className="size-2 animate-pulse rounded-full bg-warning" /> Not taken yet
      </p>
    );
  const edited = marked.updatedAt && marked.updatedAt !== marked.markedAt;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl bg-success-soft/70 px-3 py-2 text-sm">
      <Check className="size-4 text-success" strokeWidth={3} />
      <span className="font-medium">
        Taken at {fmtTime(marked.markedAt)}
        {marked.markedBy && ` by ${marked.markedBy}`}
      </span>
      {edited && (
        <span className="basis-full pl-6 text-xs text-muted-foreground">
          Changed at {fmtTime(marked.updatedAt!)}
          {marked.updatedBy && marked.updatedBy !== marked.markedBy && ` by ${marked.updatedBy}`}
        </span>
      )}
    </p>
  );
}

export function CountChips({ counts, className }: { counts: Counts; className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {ORDER.filter((s) => s === "present" || counts[s] > 0).map((s) => (
        <span key={s} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", STATUS_STYLE[s].pill)}>
          <b className="tabular-nums">{counts[s]}</b> {STATUS_STYLE[s].label.toLowerCase()}
        </span>
      ))}
    </div>
  );
}

function RegisterRow({
  student: s,
  status,
  changed,
  editable,
  surface,
  onCycle,
  onSet,
}: {
  student: RegisterView["students"][number];
  status: Status;
  changed: boolean;
  editable: boolean;
  surface: "teacher" | "admin";
  onCycle: () => void;
  onSet: (s: Status) => void;
}) {
  const st = STATUS_STYLE[status];
  const who = (
    <>
      <span className="w-6 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</span>
      <Avatar name={s.name} src={s.photo} size={38} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">{s.name}</span>
        {(s.approvedLeave || changed || s.note) && (
          <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {s.approvedLeave && <span className="font-medium text-info">Leave approved</span>}
            {changed && <span className="font-medium text-primary">Changed</span>}
            {s.note && <span className="truncate">{s.note}</span>}
          </span>
        )}
      </span>
    </>
  );
  const rowCls = cn("flex w-full items-center gap-3 border-b px-3 py-2.5 text-left transition-colors last:border-0", st.row);

  if (surface === "admin")
    return (
      <li className={rowCls}>
        {who}
        <div role="radiogroup" aria-label={`${s.name} attendance`} className="flex shrink-0 gap-1">
          {ORDER.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={status === v}
              aria-label={STATUS_STYLE[v].label}
              title={STATUS_STYLE[v].label}
              disabled={!editable}
              onClick={() => onSet(v)}
              className={cn(
                "h-8 min-w-8 rounded-lg px-1.5 text-xs font-semibold transition",
                status === v ? STATUS_STYLE[v].cell : "bg-muted text-muted-foreground hover:bg-accent",
                !editable && status !== v && "opacity-40",
              )}
            >
              {STATUS_STYLE[v].short}
            </button>
          ))}
        </div>
      </li>
    );

  const pill = <span className={cn("inline-flex h-8 min-w-[76px] items-center justify-center rounded-full px-3 text-[13px] font-semibold", st.pill)}>{st.label}</span>;
  return (
    <li className="border-b last:border-0">
      {editable ? (
        <button type="button" onClick={onCycle} aria-label={`${s.name}: ${st.label}. Tap to change.`} className={cn(rowCls, "border-0 active:brightness-95")}>
          {who}
          {pill}
        </button>
      ) : (
        <div className={cn(rowCls, "border-0")}>
          {who}
          {pill}
        </div>
      )}
    </li>
  );
}
