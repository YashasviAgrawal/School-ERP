"use client";
import * as React from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, Sparkles, Undo2, UserRoundCheck, UserRoundX, Users, Wand2 } from "lucide-react";
import { AWAY_REASONS, clock, type AwayTeacher, type CoverDay, type CoverSlot, type SavedAbsence } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { DateNav, addDays, longDay, relativeDay } from "../attendance/shared";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";

export function CoverPage() {
  return (
    <RequirePermission permission="timetable.substitute">
      <Cover />
    </RequirePermission>
  );
}

const slotKey = (s: Pick<CoverSlot, "periodNo"> & { section: { id: string } }) => `${s.section.id}:${s.periodNo}`;
/** "Register" or "Period 3", and its times */
const periodName = (s: CoverSlot) => (s.periodNo === 0 ? "Register" : `Period ${s.periodNo}`);
const periodTime = (s: CoverSlot) => (s.starts && s.ends ? `${clock(s.starts)} to ${clock(s.ends)}` : "Before the first period");
const what = (s: CoverSlot) => (s.periodNo === 0 ? "Morning register" : (s.subject ?? s.label ?? "Free period"));
/** "on Wed, 23 Dec" or "today" for the sentences */
const onDay = (date: string, today: string) => (date === today ? "today" : date === addDays(today, 1) ? "tomorrow" : `on ${longDay(date)}`);

function Cover() {
  const today0 = React.useMemo(() => indiaDay(new Date()), []);
  const [date, setDate] = React.useState(today0);
  const day = useApi<CoverDay>("/cover", { date });
  const [marking, setMarking] = React.useState(false);
  const data = day.data?.date === date ? day.data : undefined;
  const today = day.data?.today ?? today0;

  if (day.error && !day.data) return <ErrorState error={day.error} onRetry={day.reload} />;

  const left = data ? data.totals.slots - data.totals.covered : 0;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Cover for an absent teacher"
        description="Mark a teacher away for the day and give each of their periods, and their class's register, to a colleague who is free then. Colleagues are told on their phone and see it on Today."
        actions={
          data?.canEdit && (
            <Button onClick={() => setMarking(true)}>
              <UserRoundX /> Mark a teacher away
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <DateNav date={date} today={today} onChange={setDate} max={addDays(today, 60)} />
        <p className="text-sm text-muted-foreground">{longDay(date)}</p>
      </div>

      {!data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[104px] rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : (
        <>
          {data.closed ? (
            <Note title={`No school ${onDay(date, today)}`}>{data.closed}. There is nothing to cover.</Note>
          ) : date < today ? (
            <Note title="A day gone by">This is the cover as it was. Days that have passed can&apos;t be changed.</Note>
          ) : null}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Teachers away" value={data.totals.away} icon={UserRoundX} tone="warning" />
            <StatCard label="Periods and registers" value={data.totals.slots} icon={ClipboardList} tone="primary" />
            <StatCard label="Covered" value={data.totals.covered} icon={UserRoundCheck} tone="success" />
            <StatCard
              label="Still to arrange"
              value={left}
              icon={left ? AlertTriangle : CheckCircle2}
              tone={left ? "danger" : "success"}
              hint={left ? "Pick a colleague for each" : data.totals.slots ? "Every period has a teacher" : undefined}
            />
          </div>

          {data.away.length === 0 ? (
            <Card>
              <EmptyState
                icon={Users}
                title={data.closed ? "Nothing to cover" : `Everyone is in ${onDay(date, today)}`}
                description={
                  data.closed
                    ? undefined
                    : "When a teacher is away, mark them here: each of their periods is offered to the colleagues who are free then, those who teach the class first."
                }
                action={
                  data.canEdit && (
                    <Button variant="outline" onClick={() => setMarking(true)}>
                      <UserRoundX /> Mark a teacher away
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <div className="space-y-5">
              {data.away.map((a) => (
                <AwayCard key={a.id} away={a} canEdit={data.canEdit} date={date} today={today} onSaved={day.reload} />
              ))}
            </div>
          )}

          <MarkAwayDialog open={marking} onOpenChange={setMarking} day={data} today={today} onSaved={day.reload} />
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- a teacher away */

function AwayCard({ away, canEdit, date, today, onSaved }: { away: AwayTeacher; canEdit: boolean; date: string; today: string; onSaved: () => void }) {
  const saved = React.useMemo(() => new Map(away.slots.map((s) => [slotKey(s), s.cover?.membershipId ?? ""])), [away]);
  const [draft, setDraft] = React.useState<Map<string, string>>(saved);
  const [tell, setTell] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [tellOff, setTellOff] = React.useState(true);

  // a fresh draft whenever the saved cover changes
  const [was, setWas] = React.useState(away);
  if (was !== away) {
    setWas(away);
    setDraft(saved);
    setError(null);
  }

  const changed = away.slots.filter((s) => (draft.get(slotKey(s)) ?? "") !== (saved.get(slotKey(s)) ?? ""));
  const gaps = away.slots.filter((s) => !draft.get(slotKey(s)) && s.options.length > 0);
  const covered = away.slots.filter((s) => {
    const id = draft.get(slotKey(s));
    return id && !(id === s.cover?.membershipId && s.problem);
  }).length;

  const fill = () => {
    const next = new Map(draft);
    const taken = new Set([...next.values()].filter(Boolean));
    for (const s of gaps) {
      // the best colleague not already given another of this teacher's periods here
      const best = s.options.find((o) => !taken.has(o.membershipId)) ?? s.options[0];
      if (best) {
        next.set(slotKey(s), best.membershipId);
        taken.add(best.membershipId);
      }
    }
    setDraft(next);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.put<SavedAbsence>(`/cover/absences/${away.id}`, {
        covers: away.slots.map((s) => ({ sectionId: s.section.id, periodNo: s.periodNo, coverId: draft.get(slotKey(s)) || null })),
        tell,
      });
      toast.success(
        `Cover saved for ${away.teacher.name}: ${r.away.covered} of ${r.away.total} covered${r.told ? `, ${pluralize(r.told, "colleague")} told` : ""}.`,
      );
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const done = covered === away.total;
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-4 border-b px-5 py-4">
        <Avatar name={away.teacher.name} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight">{away.teacher.name}</h2>
            {away.reason && <Badge tone="warning">{away.reason}</Badge>}
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Away {onDay(date, today)}
            {away.by ? ` · marked by ${away.by}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className={cn("text-sm font-semibold tabular-nums", done ? "text-success" : "text-foreground")}>
              {covered} of {away.total} covered
            </p>
            <div className="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className={cn("h-full rounded-full transition-all", done ? "bg-success" : "bg-warning")}
                style={{ width: `${away.total ? (covered / away.total) * 100 : 100}%` }}
              />
            </div>
          </div>
          {canEdit && (
            <Button variant="ghost" size="sm" onClick={() => setRemoving(true)}>
              <Undo2 /> In after all
            </Button>
          )}
        </div>
      </div>

      {away.slots.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">No periods {onDay(date, today)} and no register: nothing to cover.</p>
      ) : (
        <ul className="divide-y">
          {away.slots.map((s) => (
            <SlotRow
              key={slotKey(s)}
              slot={s}
              value={draft.get(slotKey(s)) ?? ""}
              canEdit={canEdit}
              onChange={(v) => setDraft((d) => new Map(d).set(slotKey(s), v))}
            />
          ))}
        </ul>
      )}

      {canEdit && away.slots.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t bg-muted/30 px-5 py-3">
          {gaps.length > 0 && (
            <Button variant="outline" size="sm" onClick={fill}>
              <Wand2 /> Fill {gaps.length === 1 ? "the gap" : `the ${gaps.length} gaps`} with the best free colleagues
            </Button>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <div className="ml-auto flex items-center gap-3">
            {changed.length > 0 && (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={tell} onCheckedChange={(v) => setTell(v === true)} /> Tell the colleagues
                </label>
                <Button variant="ghost" size="sm" onClick={() => setDraft(saved)} disabled={busy}>
                  Undo
                </Button>
              </>
            )}
            <Button size="sm" onClick={save} loading={busy} disabled={changed.length === 0}>
              {changed.length ? `Save ${pluralize(changed.length, "change")}` : "Saved"}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`${away.teacher.name} is in after all?`}
        description={away.slots.some((s) => s.cover) ? "Their cover is called off and the periods go back to them." : "They are no longer marked away."}
        confirmLabel="Call off the cover"
        onConfirm={async () => {
          const r = await api.delete<{ told: number }>(`/cover/absences/${away.id}`, { query: { tell: tellOff ? "true" : "false" } });
          toast.success(`${away.teacher.name} is back on the timetable${r.told ? `; ${pluralize(r.told, "colleague")} told` : ""}.`);
          onSaved();
        }}
      >
        {away.slots.some((s) => s.cover) && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={tellOff} onCheckedChange={(v) => setTellOff(v === true)} /> Tell the colleagues who were covering
          </label>
        )}
      </ConfirmDialog>
    </Card>
  );
}

function SlotRow({ slot, value, canEdit, onChange }: { slot: CoverSlot; value: string; canEdit: boolean; onChange: (v: string) => void }) {
  const chosen = slot.options.find((o) => o.membershipId === value);
  const problem = value && value === slot.cover?.membershipId ? slot.problem : null;
  const register = slot.periodNo === 0;
  return (
    <li className="grid grid-cols-1 gap-3 px-5 py-3.5 sm:grid-cols-[190px_minmax(0,1fr)_minmax(0,420px)] sm:items-center">
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex size-10 shrink-0 flex-col items-center justify-center rounded-lg text-xs font-semibold",
            register ? "bg-info-soft text-info" : "bg-primary-soft text-primary-soft-foreground",
          )}
        >
          {register ? <ClipboardList className="size-4" /> : <span className="text-base leading-none">{slot.periodNo}</span>}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium">{periodName(slot)}</p>
          <p className="text-xs whitespace-nowrap text-muted-foreground">{periodTime(slot)}</p>
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {slot.section.label} <span className="font-normal text-muted-foreground">· {what(slot)}</span>
        </p>
        {problem ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-danger">
            <AlertTriangle className="size-3.5" /> {problem}
          </p>
        ) : chosen ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            {chosen.why && <Sparkles className="size-3.5 text-primary-ink" />}
            {chosen.name.split(" ")[0]} {chosen.why ? chosen.why.charAt(0).toLowerCase() + chosen.why.slice(1) : "is free then"} ·{" "}
            {pluralize(chosen.load, "period")} that day
          </p>
        ) : !value && slot.options.length === 0 ? (
          <p className="mt-0.5 text-xs font-medium text-danger">Nobody is free then.</p>
        ) : null}
      </div>
      <div>
        {canEdit ? (
          <Select
            aria-label={`Cover for ${periodName(slot).toLowerCase()} in ${slot.section.label}`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={cn(!value && "text-muted-foreground", problem && "border-danger")}
          >
            <option value="">No cover yet</option>
            {slot.options.map((o) => (
              <option key={o.membershipId} value={o.membershipId}>
                {o.name}
                {o.why ? ` · ${o.why}` : ""} · {pluralize(o.load, "period")}
              </option>
            ))}
          </Select>
        ) : (
          <p className={cn("text-sm", slot.cover ? "font-medium" : "text-muted-foreground")}>{slot.cover?.name ?? "No cover"}</p>
        )}
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- marking someone away */

function MarkAwayDialog({
  open,
  onOpenChange,
  day,
  today,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  day: CoverDay;
  today: string;
  onSaved: () => void;
}) {
  const [who, setWho] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [fill, setFill] = React.useState(true);
  const [tell, setTell] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // a fresh form each time it opens
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setWho("");
      setReason("");
      setFill(true);
      setTell(true);
      setError(null);
    }
  }

  const person = day.staff.find((s) => s.membershipId === who);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!who) {
      setError("Pick the teacher who is away.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<SavedAbsence>("/cover/absences", { date: day.date, membershipId: who, reason: reason.trim() || null, fill, tell: fill && tell });
      const { covered, total } = r.away;
      toast.success(
        total === 0
          ? `${r.away.teacher.name} is marked away. They have no periods that day.`
          : `${r.away.teacher.name} is marked away: ${covered} of ${total} covered${r.told ? `, ${pluralize(r.told, "colleague")} told` : ""}.`,
      );
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Mark a teacher away</DialogTitle>
            <DialogDescription>
              For {onDay(day.date, today)} ({relativeDay(day.date, today) === "Today" ? longDay(day.date) : relativeDay(day.date, today)}). Their periods go to
              the colleagues free then.
            </DialogDescription>
          </DialogHeader>

          <Field label="Teacher" htmlFor="away-who">
            <Select id="away-who" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Pick a teacher</option>
              {day.staff.map((s) => (
                <option key={s.membershipId} value={s.membershipId}>
                  {s.name} · {s.periods ? pluralize(s.periods, "period") : "no periods"}
                  {s.classTeacherOf ? ` · class teacher of ${s.classTeacherOf}` : ""}
                </option>
              ))}
            </Select>
          </Field>
          {person && (
            <p className="-mt-3 text-sm text-muted-foreground">
              {person.periods || person.classTeacherOf
                ? `${[person.periods ? pluralize(person.periods, "period") : null, person.classTeacherOf ? `the ${person.classTeacherOf} register` : null]
                    .filter(Boolean)
                    .join(" and ")} to cover.`
                : "Nothing to cover that day."}
            </p>
          )}

          <Field label="Why (optional)" htmlFor="away-reason" hint="Only the office sees this.">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {AWAY_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  aria-pressed={reason === r}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    reason === r ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "hover:bg-muted",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
            <Input id="away-reason" value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} placeholder="Unwell, on leave, a workshop…" />
          </Field>

          <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
            <label className="flex items-start gap-2.5 text-sm">
              <Checkbox checked={fill} onCheckedChange={(v) => setFill(v === true)} className="mt-0.5" />
              <span>
                <span className="font-medium">Give each period to the best free colleague now</span>
                <span className="block text-muted-foreground">
                  Those who teach the class first, then the subject, then whoever has the lightest day. You can change any.
                </span>
              </span>
            </label>
            {fill && (
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox checked={tell} onCheckedChange={(v) => setTell(v === true)} className="mt-0.5" />
                <span>
                  <span className="font-medium">Tell them</span>
                  <span className="block text-muted-foreground">Each colleague gets a message with their periods and times.</span>
                </span>
              </label>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Mark away
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
