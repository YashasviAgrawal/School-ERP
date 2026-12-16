"use client";
import * as React from "react";
import { Clock, Coffee, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, Users } from "lucide-react";
import {
  BELL_KIND_LABEL,
  type BellKind,
  type BellScheduleView,
  type BellSetup,
  DAY_SHORT,
  STANDARD_BELLS,
  STANDARD_CLASSES,
  SaveBellSchedule,
  clock,
  toHhmm,
  toMinutes,
} from "@erp/contracts";
import {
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { TimetableTabs } from "./tabs";

export function BellsPage() {
  return (
    <RequirePermission permission={["timetable.view", "timetable.manage"]}>
      <Bells />
    </RequirePermission>
  );
}

type ClassRef = { id: string; name: string };
/** Classes in the school's usual order: Nursery, LKG, UKG, Class 1 … 12, then any others by name. */
export const classOrder = (a: { name: string }, b: { name: string }) => {
  const rank = (n: string) => {
    const i = (STANDARD_CLASSES as readonly string[]).indexOf(n);
    return i === -1 ? 100 : i;
  };
  return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, "en", { numeric: true });
};

function Bells() {
  const { can } = useSession();
  const manage = can("timetable.manage");
  const { data, error, reload, setData } = useApi<BellSetup>("/timetable/bells");
  const [editing, setEditing] = React.useState<BellScheduleView | "new" | null>(null);
  const [removing, setRemoving] = React.useState<BellScheduleView | null>(null);

  const classes: ClassRef[] = React.useMemo(() => (data ? [...data.schedules.flatMap((s) => s.classes), ...data.unassigned].sort(classOrder) : []), [data]);

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="Bell timings for each wing of the school. Every class follows one wing: its school days and when each period and break starts."
        actions={
          manage &&
          data &&
          data.schedules.length > 0 && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add a wing
            </Button>
          )
        }
      />
      <TimetableTabs />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : data.schedules.length === 0 ? (
        <Card>
          <EmptyState
            icon={Clock}
            title="No bell timings yet"
            description="Start from a usual day (assembly, eight periods, a short break and lunch) and change the times to the school's. A school with a junior and a senior wing can add one for each."
            action={
              manage && (
                <Button onClick={() => setEditing("new")}>
                  <Sparkles /> Set up the bell timings
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {data.unassigned.length > 0 && (
            <Note tone="info">
              {data.unassigned.map((k) => k.name).join(", ")} {data.unassigned.length === 1 ? "isn't" : "aren't"} in a wing, so{" "}
              {data.unassigned.length === 1 ? "it follows" : "they follow"} {data.schedules[0]!.name}.
            </Note>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {data.schedules.map((s) => (
              <WingCard key={s.id} s={s} manage={manage} onEdit={() => setEditing(s)} onRemove={() => setRemoving(s)} />
            ))}
          </div>
        </div>
      )}

      {data && (
        <WingEditor
          open={editing !== null}
          onOpenChange={(v) => !v && setEditing(null)}
          wing={editing === "new" ? null : editing}
          first={data.schedules.length === 0}
          classes={classes}
          wingOf={(id) => data.schedules.find((s) => s.classes.some((k) => k.id === id))?.name ?? null}
          onSaved={(fresh) => setData(fresh)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Remove ${removing?.name ?? "this wing"}?`}
        description={
          removing?.classes.length
            ? `${removing.classes.map((k) => k.name).join(", ")} will follow another wing's timings. If their timetable doesn't fit those, the wing stays and you'll see which sections.`
            : "No classes follow it."
        }
        confirmLabel="Remove wing"
        onConfirm={async () => {
          const fresh = await api.delete<BellSetup>(`/timetable/bells/${removing!.id}`);
          setData(fresh);
          toast.success(`${removing!.name} removed`);
        }}
      />
    </div>
  );
}

function WingCard({ s, manage, onEdit, onRemove }: { s: BellScheduleView; manage: boolean; onEdit: () => void; onRemove: () => void }) {
  const first = s.rows[0];
  const last = s.rows[s.rows.length - 1];
  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex items-start justify-between gap-3 border-b p-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight">{s.name}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {pluralize(s.periods, "period")}
            {first && last ? ` · ${clock(first.starts)} to ${clock(last.ends)}` : ""}
          </p>
          <div className="mt-3 flex flex-wrap gap-1">
            {DAY_SHORT.map((d, i) => (
              <span
                key={d}
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                  s.days.includes(i + 1) ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground/60 line-through",
                )}
              >
                {d}
              </span>
            ))}
          </div>
        </div>
        {manage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${s.name}: more`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil /> Change timings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onRemove} className="text-danger focus:text-danger">
                <Trash2 /> Remove wing
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <ol className="flex-1 divide-y text-sm">
        {s.rows.map((r, i) => (
          <li key={i} className={cn("flex items-center gap-3 px-5 py-2", r.kind !== "period" && "bg-muted/40 text-muted-foreground")}>
            <span className="w-36 shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
              {clock(r.starts)} – {clock(r.ends)}
            </span>
            <span className={cn("flex items-center gap-1.5", r.kind === "period" && "font-medium")}>
              {r.kind === "break" && <Coffee className="size-3.5" />}
              {r.kind === "period" ? `Period ${r.periodNo}` : (r.label ?? BELL_KIND_LABEL[r.kind])}
            </span>
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{toMinutes(r.ends) - toMinutes(r.starts)} min</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-1.5 border-t bg-muted/20 px-5 py-3">
        <Users className="size-3.5 text-muted-foreground" />
        {s.classes.length ? (
          s.classes.map((k) => (
            <Badge key={k.id} tone="outline">
              {k.name}
            </Badge>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">No classes yet</span>
        )}
      </div>
    </Card>
  );
}

type Row = { kind: BellKind; label: string; starts: string; ends: string };
const toRow = (r: { kind: BellKind; label?: string | null; starts: string; ends: string }): Row => ({
  kind: r.kind,
  label: r.label ?? "",
  starts: r.starts,
  ends: r.ends,
});
const after = (hhmm: string, min: number) => toHhmm(Math.min(toMinutes(hhmm) + min, 23 * 60 + 59));

function WingEditor({
  open,
  onOpenChange,
  wing,
  first,
  classes,
  wingOf,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  wing: BellScheduleView | null;
  first: boolean;
  classes: ClassRef[];
  wingOf: (classId: string) => string | null;
  onSaved: (s: BellSetup) => void;
}) {
  const [name, setName] = React.useState("");
  const [days, setDays] = React.useState<number[]>([]);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(wing?.name ?? (first ? "Whole school" : ""));
      setDays(wing?.days ?? [1, 2, 3, 4, 5, 6]);
      setRows((wing?.rows ?? STANDARD_BELLS).map(toRow));
      setPicked(wing ? wing.classes.map((k) => k.id) : first ? classes.map((k) => k.id) : []);
      setErrors({});
    }
  }

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = (kind: BellKind) =>
    setRows((rs) => {
      const start = rs[rs.length - 1]?.ends ?? "08:00";
      return [...rs, { kind, label: kind === "break" ? "Break" : "", starts: start, ends: after(start, kind === "period" ? 40 : 15) }];
    });
  let n = 0;
  const numbers = rows.map((r) => (r.kind === "period" ? ++n : null));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = {
      name,
      days,
      rows: rows.map((r) => ({ kind: r.kind, label: r.kind === "period" ? null : r.label.trim() || null, starts: r.starts, ends: r.ends })),
      classIds: picked,
    };
    const c = check(SaveBellSchedule, body);
    if (!c.ok) return setErrors(c.errors);
    setErrors({});
    setBusy(true);
    try {
      const fresh = wing ? await api.put<BellSetup>(`/timetable/bells/${wing.id}`, body) : await api.post<BellSetup>("/timetable/bells", body);
      onSaved(fresh);
      toast.success(wing ? `${name.trim()} saved` : `${name.trim()} added`);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <DialogHeader>
            <DialogTitle>{wing ? `Change ${wing.name}` : first ? "Set up the bell timings" : "Add a wing"}</DialogTitle>
            <DialogDescription>
              Periods are numbered from the top. Changing a time moves every timetable period in this row with it; a change that would leave timetable periods
              behind is refused with the sections it would affect.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <Field label="Name" error={errors.name} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Senior wing" maxLength={40} />
            </Field>
            <Field label="School days" error={errors.days}>
              <div className="flex flex-wrap gap-1" role="group" aria-label="School days">
                {DAY_SHORT.map((d, i) => {
                  const on = days.includes(i + 1);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setDays((ds) => (on ? ds.filter((x) => x !== i + 1) : [...ds, i + 1].sort((a, b) => a - b)))}
                      className={cn(
                        "h-10 w-11 rounded-lg border text-[13px] font-medium transition",
                        on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium">The day</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows(STANDARD_BELLS.map(toRow))}>
                <Sparkles /> Start from a usual day
              </Button>
            </div>
            <div className="overflow-hidden rounded-xl border">
              <div className="hidden grid-cols-[128px_1fr_112px_112px_36px] gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:grid">
                <span>Row</span>
                <span>Shown as</span>
                <span>Starts</span>
                <span>Ends</span>
                <span />
              </div>
              <ul className="divide-y">
                {rows.map((r, i) => {
                  const err = errors[`rows.${i}.starts`] ?? errors[`rows.${i}.ends`] ?? errors[`rows.${i}.label`];
                  return (
                    <li key={i} className={cn("px-3 py-2", r.kind !== "period" && "bg-muted/30")}>
                      <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[128px_1fr_112px_112px_36px]">
                        <Select value={r.kind} onChange={(e) => set(i, { kind: e.target.value as BellKind })} aria-label={`Row ${i + 1}: kind`} className="h-9">
                          {(["period", "break", "assembly"] as const).map((k) => (
                            <option key={k} value={k}>
                              {BELL_KIND_LABEL[k]}
                            </option>
                          ))}
                        </Select>
                        {r.kind === "period" ? (
                          <span className="px-1 text-sm font-medium">Period {numbers[i]}</span>
                        ) : (
                          <Input
                            value={r.label}
                            onChange={(e) => set(i, { label: e.target.value })}
                            placeholder={BELL_KIND_LABEL[r.kind]}
                            maxLength={30}
                            className="h-9"
                            aria-label={`Row ${i + 1}: name`}
                          />
                        )}
                        <Input
                          type="time"
                          value={r.starts}
                          onChange={(e) => set(i, { starts: e.target.value })}
                          className="h-9"
                          aria-label={`Row ${i + 1}: starts`}
                        />
                        <Input
                          type="time"
                          value={r.ends}
                          onChange={(e) => set(i, { ends: e.target.value })}
                          className="h-9"
                          aria-label={`Row ${i + 1}: ends`}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                          aria-label={`Remove row ${i + 1}`}
                          className="justify-self-end"
                        >
                          <Trash2 />
                        </Button>
                      </div>
                      {err && <p className="mt-1 text-xs text-danger">{err}</p>}
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap gap-2 border-t bg-muted/20 px-3 py-2">
                <Button type="button" variant="outline" size="sm" onClick={() => add("period")}>
                  <Plus /> Period
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => add("break")}>
                  <Coffee /> Break
                </Button>
              </div>
            </div>
            {errors.rows && <p className="mt-1.5 text-xs text-danger">{errors.rows}</p>}
          </div>

          <Field label="Classes that follow it" hint="A class can be in one wing; picking it here moves it from another." error={errors.classIds}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {classes.map((k) => {
                const other = wingOf(k.id);
                const moving = other && other !== wing?.name;
                return (
                  <label key={k.id} className="flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted/40">
                    <Checkbox
                      checked={picked.includes(k.id)}
                      onCheckedChange={(v) => setPicked((p) => (v ? [...p, k.id] : p.filter((x) => x !== k.id)))}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{k.name}</span>
                      {moving && <span className="block truncate text-xs text-muted-foreground">now in {other}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </Field>

          {errors._ && <Note tone="danger">{errors._}</Note>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {wing ? "Save timings" : first ? "Save bell timings" : "Add wing"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
