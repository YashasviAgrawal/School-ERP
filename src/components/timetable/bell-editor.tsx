"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, Coffee, Plus, Trash2, BellRing, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { deleteScheduleAction, saveScheduleAction } from "@/server/modules/timetable/actions";
import { DAY_SHORT, clock12, fromMinutes, toMinutes } from "@/lib/timetable";
import { cn } from "@/lib/utils";

type Row = { kind: "period" | "break"; label: string; start: string; end: string };
export type ScheduleView = { id: string; name: string; isDefault: boolean; classIds: string[]; days: number[]; rows: { kind: "period" | "break"; label: string | null; start: string; end: string }[] };
type ClassOpt = { id: string; name: string };

export function BellSchedules({ sessionId, schedules, classes, readOnly }: { sessionId: string; schedules: ScheduleView[]; classes: ClassOpt[]; readOnly: boolean }) {
  const [draft, setDraft] = React.useState(false);
  const main = schedules.find((s) => s.isDefault);
  const ownerOf = (classId: string) => schedules.find((s) => !s.isDefault && s.classIds.includes(classId))?.name ?? main?.name ?? null;
  return (
    <div className="space-y-6">
      {schedules.map((s) => (
        <ScheduleCard key={s.id} sessionId={sessionId} schedule={s} classes={classes} ownerOf={ownerOf} readOnly={readOnly} />
      ))}
      {!schedules.length && <ScheduleCard sessionId={sessionId} schedule={null} classes={classes} ownerOf={ownerOf} readOnly={readOnly} />}
      {draft && main && (
        <ScheduleCard
          sessionId={sessionId}
          schedule={{ ...main, id: "", name: "", isDefault: false, classIds: [] }}
          classes={classes}
          ownerOf={ownerOf}
          readOnly={readOnly}
          isNew
          onCancel={() => setDraft(false)}
          onSaved={() => setDraft(false)}
        />
      )}
      {!draft && main && !readOnly && (
        <button
          type="button"
          onClick={() => setDraft(true)}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed py-5 text-sm font-medium text-muted-foreground transition hover:border-primary hover:text-primary"
        >
          <Plus className="size-4" /> Add a separate schedule for a wing (e.g. junior classes)
        </button>
      )}
    </div>
  );
}

const STARTER: Row[] = [
  { kind: "break", label: "Assembly", start: "07:50", end: "08:10" },
  ...[0, 1, 2].map((i) => ({ kind: "period" as const, label: "", start: fromMinutes(490 + i * 40), end: fromMinutes(530 + i * 40) })),
  { kind: "break", label: "Short break", start: "10:10", end: "10:25" },
  ...[0, 1].map((i) => ({ kind: "period" as const, label: "", start: fromMinutes(625 + i * 40), end: fromMinutes(665 + i * 40) })),
  { kind: "break", label: "Lunch", start: "11:45", end: "12:15" },
  ...[0, 1, 2].map((i) => ({ kind: "period" as const, label: "", start: fromMinutes(735 + i * 40), end: fromMinutes(775 + i * 40) })),
];

function ScheduleCard({
  sessionId,
  schedule,
  classes,
  ownerOf,
  readOnly,
  isNew,
  onCancel,
  onSaved,
}: {
  sessionId: string;
  schedule: ScheduleView | null;
  classes: ClassOpt[];
  ownerOf: (classId: string) => string | null;
  readOnly: boolean;
  isNew?: boolean;
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const initialRows = React.useMemo<Row[]>(() => (schedule?.rows.length ? schedule.rows.map((r) => ({ kind: r.kind, label: r.label ?? "", start: r.start, end: r.end })) : STARTER), [schedule]);
  const [name, setName] = React.useState(schedule?.name || (schedule ? "" : "School day"));
  const [rows, setRows] = React.useState<Row[]>(initialRows);
  const [days, setDays] = React.useState<number[]>(schedule?.days ?? [1, 2, 3, 4, 5, 6]);
  const [classIds, setClassIds] = React.useState<string[]>(schedule?.classIds ?? []);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const isDefault = schedule ? schedule.isDefault : true;
  const wasPeriods = schedule && !isNew ? schedule.rows.filter((r) => r.kind === "period").length : 0;
  const periods = rows.filter((r) => r.kind === "period").length;
  const dirty =
    isNew ||
    !schedule ||
    name !== schedule.name ||
    JSON.stringify(days) !== JSON.stringify(schedule.days) ||
    JSON.stringify([...classIds].sort()) !== JSON.stringify([...schedule.classIds].sort()) ||
    JSON.stringify(rows) !== JSON.stringify(initialRows);

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = (kind: Row["kind"]) =>
    setRows((rs) => {
      const last = rs.at(-1);
      const lastPeriod = [...rs].reverse().find((r) => r.kind === "period");
      const len = kind === "break" ? 15 : lastPeriod ? toMinutes(lastPeriod.end) - toMinutes(lastPeriod.start) : 40;
      const s = last ? toMinutes(last.end) : 480;
      return [...rs, { kind, label: kind === "break" ? "Break" : "", start: fromMinutes(s), end: fromMinutes(Math.min(s + len, 23 * 60 + 59)) }];
    });

  // live numbering and a check that each row starts after the one above ends
  let n = 0;
  const numbered = rows.map((r, i) => ({ ...r, no: r.kind === "period" ? ++n : null, overlap: i > 0 && r.start < rows[i - 1].end, backwards: r.end <= r.start }));
  const problems = numbered.some((r) => r.overlap || r.backwards);

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveScheduleAction({
        id: schedule?.id || undefined,
        sessionId,
        name,
        classIds,
        days,
        rows: rows.map((r) => ({ kind: r.kind, label: r.label || null, start: r.start, end: r.end })),
      });
      if (!res.ok) return setError(res.error.message);
      toast.success("Bell schedule saved", { description: res.data.removed ? `${res.data.removed} timetable periods that no longer exist were cleared.` : undefined });
      onSaved?.();
      router.refresh();
    });

  return (
    <section className="rounded-2xl border bg-card shadow-soft">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <BellRing className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} disabled={readOnly} aria-label="Schedule name" placeholder="Name, e.g. Junior wing" className="h-9 max-w-xs text-base font-semibold" />
        </div>
        {isDefault ? (
          <Badge tone="primary">
            <Star /> Main schedule
          </Badge>
        ) : (
          !isNew &&
          !readOnly && (
            <Button variant="ghost" size="sm" className="text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete
            </Button>
          )
        )}
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-[1fr_280px]">
        <div>
          <div className="mb-2 grid grid-cols-[64px_1fr_104px_104px_36px] gap-2 px-1 text-xs font-medium text-muted-foreground">
            <span />
            <span>Name</span>
            <span>Starts</span>
            <span>Ends</span>
            <span />
          </div>
          <ol className="space-y-1.5">
            {numbered.map((r, i) => (
              <li key={i} className={cn("grid grid-cols-[64px_1fr_104px_104px_36px] items-center gap-2 rounded-xl px-1 py-1", r.kind === "break" && "bg-muted/50")}>
                <span className={cn("flex h-8 items-center justify-center rounded-lg text-xs font-semibold", r.kind === "period" ? "bg-primary/10 text-primary" : "text-muted-foreground")}>
                  {r.kind === "period" ? `P${r.no}` : <Coffee className="size-4" />}
                </span>
                {r.kind === "break" ? (
                  <Input value={r.label} onChange={(e) => update(i, { label: e.target.value })} disabled={readOnly} className="h-8" aria-label={`Row ${i + 1} name`} />
                ) : (
                  <span className="px-1 text-sm text-muted-foreground">Period {r.no}</span>
                )}
                <Input
                  type="time"
                  value={r.start}
                  onChange={(e) => update(i, { start: e.target.value })}
                  disabled={readOnly}
                  className={cn("h-8 tabular-nums", r.overlap && "border-danger")}
                  aria-label={`Row ${i + 1} start`}
                />
                <Input type="time" value={r.end} onChange={(e) => update(i, { end: e.target.value })} disabled={readOnly} className={cn("h-8 tabular-nums", r.backwards && "border-danger")} aria-label={`Row ${i + 1} end`} />
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
                    aria-label={`Remove row ${i + 1}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ol>
          {!readOnly && (
            <div className="mt-3 flex gap-2">
              <Button variant="outline" size="sm" onClick={() => add("period")}>
                <Plus /> Period
              </Button>
              <Button variant="outline" size="sm" onClick={() => add("break")}>
                <Coffee /> Break
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-medium">School days</p>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={days.includes(d)}
                  onClick={() => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d].sort()))}
                  className={cn("h-9 w-11 rounded-lg border text-sm font-medium transition", days.includes(d) ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}
                >
                  {DAY_SHORT[d]}
                </button>
              ))}
            </div>
          </div>
          {isDefault ? (
            <p className="rounded-xl bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">Every class follows this schedule unless you give a wing its own.</p>
          ) : (
            <div>
              <p className="mb-2 text-sm font-medium">Classes on this schedule</p>
              <div className="flex flex-wrap gap-1.5">
                {classes.map((c) => {
                  const on = classIds.includes(c.id);
                  const elsewhere = ownerOf(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={on}
                      title={!on && elsewhere ? `Now on ${elsewhere}` : undefined}
                      onClick={() => setClassIds((x) => (on ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                      className={cn("rounded-full border px-2.5 py-1 text-xs font-medium transition", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Picking a class moves it off the schedule it follows now.</p>
            </div>
          )}
          <div className="rounded-xl border bg-muted/30 px-3 py-2.5 text-sm">
            <p className="font-medium">
              {periods} periods · {days.length} days
            </p>
            {rows.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {clock12(rows[0].start)} to {clock12(rows.at(-1)!.end)}
              </p>
            )}
          </div>
        </div>
      </div>

      {(error || problems || (wasPeriods > periods && dirty)) && (
        <div className="space-y-2 px-5 pb-2">
          {problems && (
            <p className="flex items-center gap-2 text-sm text-danger">
              <CircleAlert className="size-4" /> A row starts before the one above it ends, or ends before it starts.
            </p>
          )}
          {wasPeriods > periods && dirty && (
            <p className="flex items-center gap-2 text-sm text-warning">
              <CircleAlert className="size-4" /> Lessons in periods {periods + 1}–{wasPeriods} will be removed from these classes&apos; timetables.
            </p>
          )}
          {error && (
            <p role="alert" className="flex items-center gap-2 text-sm text-danger">
              <CircleAlert className="size-4" /> {error}
            </p>
          )}
        </div>
      )}

      {!readOnly && (
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          {isNew ? (
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          ) : (
            dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setRows(initialRows);
                  setName(schedule?.name ?? "School day");
                  setDays(schedule?.days ?? [1, 2, 3, 4, 5, 6]);
                  setClassIds(schedule?.classIds ?? []);
                  setError(null);
                }}
              >
                Undo changes
              </Button>
            )
          )}
          <Button onClick={save} loading={pending} disabled={!dirty || problems || !name.trim()}>
            {isNew || !schedule ? "Create schedule" : "Save changes"}
          </Button>
        </div>
      )}

      {schedule && !isNew && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          tone="danger"
          title={`Delete “${schedule.name}”?`}
          description="Its classes go back to the main schedule. Lessons in periods the main schedule doesn't have are removed."
          confirmLabel="Delete schedule"
          onConfirm={async () => {
            const res = await deleteScheduleAction(schedule.id);
            if (res.ok) {
              toast.success("Schedule deleted");
              setConfirmDelete(false);
              router.refresh();
            }
            return res;
          }}
        />
      )}
    </section>
  );
}
