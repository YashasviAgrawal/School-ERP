"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, Copy, Eraser, MoreHorizontal, Plus, Coffee, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { clearDayAction, copyDayAction, setSlotAction } from "@/server/modules/timetable/actions";
import { DAY_NAMES, DAY_SHORT, clock, type BellRow } from "@/lib/timetable";
import { cn } from "@/lib/utils";

type Subject = { id: string; name: string; color: string; teacher: { id: string; name: string } | null };
type Slot = { day: number; periodNo: number; subject: { id: string; name: string; color: string } | null; teacher: { id: string; name: string } | null; label: string | null };

export type GridProps = {
  sectionId: string;
  label: string;
  days: number[];
  rows: BellRow[];
  slots: Slot[];
  subjects: Subject[];
  teachers: { id: string; name: string; designation: string }[];
  busy: Record<string, { staffId: string; where: string }[]>;
  canEdit: boolean;
};

const ACTIVITIES = ["Games", "Library", "Activity", "Music", "Yoga", "Free period"];

export function TimetableGrid(p: GridProps) {
  const [open, setOpen] = React.useState<{ day: number; periodNo: number } | null>(null);
  const [copyFrom, setCopyFrom] = React.useState<number | null>(null);
  const [clearing, setClearing] = React.useState<number | null>(null);
  const router = useRouter();
  const cell = new Map(p.slots.map((s) => [`${s.day}:${s.periodNo}`, s]));
  const filled = (day: number) => p.slots.filter((s) => s.day === day).length;

  return (
    <>
      <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="w-24 px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">Period</th>
              {p.days.map((d) => (
                <th key={d} className="px-1.5 py-2 text-left">
                  <div className="flex items-center justify-between gap-1 pl-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide">{DAY_SHORT[d]}</span>
                    {p.canEdit && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted" aria-label={`${DAY_NAMES[d]} options`}>
                            <MoreHorizontal className="size-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem disabled={!filled(d)} onSelect={() => setCopyFrom(d)}>
                            <Copy /> Copy {DAY_NAMES[d]} to other days…
                          </DropdownMenuItem>
                          <DropdownMenuItem tone="danger" disabled={!filled(d)} onSelect={() => setClearing(d)}>
                            <Eraser /> Clear {DAY_NAMES[d]}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r, i) =>
              r.kind === "break" ? (
                <tr key={i} className="border-b bg-muted/30">
                  <td className="px-3 py-1.5 text-[11px] tabular-nums text-muted-foreground">
                    {clock(r.start)}–{clock(r.end)}
                  </td>
                  <td colSpan={p.days.length} className="px-3 py-1.5">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Coffee className="size-3.5" /> {r.label || "Break"}
                    </span>
                  </td>
                </tr>
              ) : (
                <tr key={i} className="border-b last:border-0">
                  <td className="px-3 py-2 align-top">
                    <p className="font-semibold">P{r.periodNo}</p>
                    <p className="text-[11px] tabular-nums text-muted-foreground">
                      {clock(r.start)}–{clock(r.end)}
                    </p>
                  </td>
                  {p.days.map((d) => {
                    const s = cell.get(`${d}:${r.periodNo}`);
                    return (
                      <td key={d} className="p-1">
                        <button
                          type="button"
                          disabled={!p.canEdit}
                          onClick={() => setOpen({ day: d, periodNo: r.periodNo! })}
                          aria-label={`${DAY_NAMES[d]} period ${r.periodNo}: ${s?.subject?.name ?? s?.label ?? "empty"}`}
                          className={cn(
                            "group flex h-14 w-full flex-col items-start justify-center rounded-xl px-2.5 text-left transition",
                            p.canEdit && "hover:ring-2 hover:ring-primary/40 active:scale-[0.98]",
                            !s && "border border-dashed border-border text-muted-foreground",
                            s?.label && !s.subject && "bg-muted/70",
                          )}
                          style={s?.subject ? { background: `color-mix(in oklab, ${s.subject.color} 13%, transparent)` } : undefined}
                        >
                          {s?.subject ? (
                            <>
                              <span className="flex w-full items-center gap-1.5 truncate text-[13px] font-semibold">
                                <span className="size-2 shrink-0 rounded-full" style={{ background: s.subject.color }} />
                                <span className="truncate">{s.subject.name}</span>
                              </span>
                              <span className={cn("mt-0.5 w-full truncate text-[11px]", s.teacher ? "text-muted-foreground" : "font-medium text-warning")}>{s.teacher?.name ?? "No teacher"}</span>
                            </>
                          ) : s?.label ? (
                            <span className="text-[13px] font-medium text-muted-foreground">{s.label}</span>
                          ) : (
                            <Plus className="mx-auto size-4 opacity-40 transition group-hover:opacity-80" />
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <SubjectBalance subjects={p.subjects} slots={p.slots} />

      {open && (
        <CellDialog
          key={`${open.day}:${open.periodNo}`}
          {...p}
          day={open.day}
          periodNo={open.periodNo}
          at={p.rows.find((r) => r.periodNo === open.periodNo)!}
          current={cell.get(`${open.day}:${open.periodNo}`) ?? null}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
      {copyFrom !== null && <CopyDialog days={p.days} from={copyFrom} sectionId={p.sectionId} onClose={() => setCopyFrom(null)} onDone={() => router.refresh()} />}
      <ConfirmDialog
        open={clearing !== null}
        onOpenChange={(o) => !o && setClearing(null)}
        tone="danger"
        title={`Clear ${clearing ? DAY_NAMES[clearing] : ""}?`}
        description={`Every period of Class ${p.label} on ${clearing ? DAY_NAMES[clearing] : ""} becomes empty. Other days are not touched.`}
        confirmLabel="Clear day"
        onConfirm={async () => {
          const res = await clearDayAction(p.sectionId, clearing!);
          if (res.ok) {
            toast.success(`${DAY_NAMES[clearing!]} cleared`);
            setClearing(null);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

function SubjectBalance({ subjects, slots }: { subjects: Subject[]; slots: Slot[] }) {
  const count = (id: string) => slots.filter((s) => s.subject?.id === id).length;
  const activities = slots.filter((s) => !s.subject && s.label).length;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="mr-1 text-xs font-medium text-muted-foreground">Lessons a week</span>
      {subjects.map((s) => (
        <span key={s.id} className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs">
          <span className="size-2 rounded-full" style={{ background: s.color }} />
          {s.name}
          <span className={cn("font-semibold tabular-nums", !count(s.id) && "text-warning")}>{count(s.id)}</span>
        </span>
      ))}
      {activities > 0 && <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">Activities {activities}</span>}
    </div>
  );
}

function CellDialog(
  p: GridProps & {
    day: number;
    periodNo: number;
    at: BellRow;
    current: Slot | null;
    onClose: () => void;
    onSaved: () => void;
  },
) {
  const [subjectId, setSubjectId] = React.useState<string | null>(p.current?.subject?.id ?? null);
  const [staffId, setStaffId] = React.useState<string>(p.current?.teacher?.id ?? "");
  const [label, setLabel] = React.useState<string>(p.current && !p.current.subject ? (p.current.label ?? "") : "");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const busy = new Map((p.busy[`${p.day}:${p.periodNo}`] ?? []).map((b) => [b.staffId, b.where]));
  const subject = p.subjects.find((s) => s.id === subjectId) ?? null;
  const mode: "subject" | "activity" = subjectId ? "subject" : label ? "activity" : "subject";

  const chooseSubject = (s: Subject) => {
    setSubjectId(s.id);
    setLabel("");
    setError(null);
    if (s.teacher && (!staffId || staffId === subject?.teacher?.id)) setStaffId(s.teacher.id);
  };
  const chooseActivity = (a: string) => {
    setSubjectId(null);
    setLabel(a);
    setError(null);
  };

  const save = (clear = false) =>
    start(async () => {
      setError(null);
      const res = await setSlotAction(
        clear
          ? { sectionId: p.sectionId, day: p.day, periodNo: p.periodNo }
          : { sectionId: p.sectionId, day: p.day, periodNo: p.periodNo, subjectId, staffId: staffId || null, label: subjectId ? null : label || null },
      );
      if (!res.ok) return setError(res.error.message);
      toast.success(clear ? "Period cleared" : "Timetable updated");
      p.onSaved();
    });

  const assigned = subject?.teacher ? p.teachers.find((t) => t.id === subject.teacher!.id) : null;
  const others = p.teachers.filter((t) => t.id !== assigned?.id);
  const busyNow = staffId ? busy.get(staffId) : undefined;

  return (
    <Dialog open onOpenChange={(o) => !o && p.onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {DAY_NAMES[p.day]} · Period {p.periodNo}
          </DialogTitle>
          <DialogDescription>
            Class {p.label} · {clock(p.at.start)}–{clock(p.at.end)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-medium">Subject</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Subject">
              {p.subjects.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={subjectId === s.id}
                  onClick={() => chooseSubject(s)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition active:scale-95",
                    subjectId === s.id ? "border-transparent text-white shadow-soft" : "bg-card hover:bg-muted",
                  )}
                  style={subjectId === s.id ? { background: s.color } : undefined}
                >
                  {subjectId !== s.id && <span className="size-2 rounded-full" style={{ background: s.color }} />}
                  {s.name}
                </button>
              ))}
            </div>
            {!p.subjects.length && <p className="text-sm text-muted-foreground">No subjects are set up for this class yet (Academics → Subjects).</p>}
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">Or an activity</p>
            <div className="flex flex-wrap gap-2">
              {ACTIVITIES.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => chooseActivity(a)}
                  className={cn("rounded-full border px-3 py-1.5 text-sm transition active:scale-95", mode === "activity" && label === a ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
                >
                  {a}
                </button>
              ))}
            </div>
            {mode === "activity" && (
              <Input className="mt-2" value={label} maxLength={30} onChange={(e) => setLabel(e.target.value)} aria-label="Activity name" placeholder="Name the activity" />
            )}
          </div>

          <Field label="Teacher" hint={subject?.teacher ? `${subject.teacher.name} teaches ${subject.name} to ${p.label}.` : mode === "activity" ? "Optional for an activity." : undefined}>
            <Select value={staffId} onChange={(e) => (setStaffId(e.target.value), setError(null))}>
              <option value="">{mode === "activity" ? "No teacher" : "Choose a teacher"}</option>
              {assigned && (
                <optgroup label={`Teaches ${subject!.name}`}>
                  <option value={assigned.id} disabled={busy.has(assigned.id) && assigned.id !== p.current?.teacher?.id}>
                    {assigned.name}
                    {busy.has(assigned.id) ? ` — busy in ${busy.get(assigned.id)}` : ""}
                  </option>
                </optgroup>
              )}
              <optgroup label={assigned ? "Other teachers" : "Teachers"}>
                {others.map((t) => (
                  <option key={t.id} value={t.id} disabled={busy.has(t.id)}>
                    {t.name}
                    {busy.has(t.id) ? ` — busy in ${busy.get(t.id)}` : ""}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>

          {busyNow && !error && (
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-warning">
              <UserRound className="mt-0.5 size-4 shrink-0" /> This teacher is already in Class {busyNow} at this time.
            </p>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger">
              <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
        </div>

        <DialogFooter className="sm:justify-between">
          {p.current ? (
            <Button variant="ghost" className="text-danger" onClick={() => save(true)} disabled={pending}>
              <Eraser /> Clear period
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={p.onClose}>
              Cancel
            </Button>
            <Button onClick={() => save()} loading={pending} disabled={!subjectId && !label.trim()}>
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CopyDialog({ days, from, sectionId, onClose, onDone }: { days: number[]; from: number; sectionId: string; onClose: () => void; onDone: () => void }) {
  const [to, setTo] = React.useState<number[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Copy {DAY_NAMES[from]}</DialogTitle>
          <DialogDescription>The days you pick are replaced with {DAY_NAMES[from]}&apos;s lessons. A lesson whose teacher is busy elsewhere then is skipped.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          {days
            .filter((d) => d !== from)
            .map((d) => (
              <label key={d} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-muted">
                <Checkbox checked={to.includes(d)} onCheckedChange={(c) => setTo((x) => (c ? [...x, d] : x.filter((y) => y !== d)))} />
                <span className="text-sm">{DAY_NAMES[d]}</span>
              </label>
            ))}
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!to.length}
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await copyDayAction({ sectionId, fromDay: from, toDays: to });
                if (!res.ok) return setError(res.error.message);
                const { copied, skipped } = res.data;
                if (skipped.length) toast.warning(`Copied ${copied} lessons; ${skipped.length} skipped`, { description: skipped.slice(0, 4).join(" · ") });
                else toast.success(`Copied to ${to.length} day${to.length > 1 ? "s" : ""}`);
                onClose();
                onDone();
              })
            }
          >
            Copy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
