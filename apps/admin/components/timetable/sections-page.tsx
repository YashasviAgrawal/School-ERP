"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Clock, Copy, Eraser, Plus, TriangleAlert, Users } from "lucide-react";
import { ApiError } from "@erp/api-client";
import {
  type BellRow,
  type Clash,
  type CopyDayResult,
  DAY_NAMES,
  DAY_SHORT,
  type SectionTimetable,
  type SlotView,
  type Structure,
  type SubjectLoad,
  type TeacherLoad,
  clock,
  dayOfWeek,
  sectionLabel,
} from "@erp/contracts";
import {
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
  Progress,
  Select,
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { TimetableTabs } from "./tabs";

export function TimetablePage() {
  return (
    <RequirePermission permission={["timetable.view", "timetable.manage"]}>
      <Timetables />
    </RequirePermission>
  );
}

/** Well-apart hues for the subjects most schools teach, so neighbouring periods never look alike. */
const KNOWN: [RegExp, number][] = [
  [/english/i, 255],
  [/hindi/i, 30],
  [/math/i, 300],
  [/social|history|geography|civics/i, 60],
  [/computer|coding|\bit\b/i, 200],
  [/science|physics|chemistry|biology|evs|environment/i, 150],
  [/sanskrit|urdu|french|german|punjabi|tamil|telugu|marathi|bengali/i, 340],
  [/art|drawing|craft/i, 90],
  [/physical|sport|games|yoga/i, 175],
  [/music|dance/i, 275],
];
const HUES = [225, 120, 15, 320, 190, 45, 285, 105];
/** A steady colour per subject (by name), so Maths looks the same in every section and every week. */
export function subjectColor(name: string) {
  const known = KNOWN.find(([re]) => re.test(name));
  if (known) return `oklch(0.62 0.15 ${known[1]})`;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `oklch(0.62 0.15 ${HUES[h % HUES.length]})`;
}
const tint = (color: string) => ({
  backgroundColor: `color-mix(in oklch, ${color} 10%, transparent)`,
  borderColor: `color-mix(in oklch, ${color} 30%, transparent)`,
});
const span = (r: { starts: string; ends: string }) => `${clock(r.starts)} to ${clock(r.ends)}`;
const key = (day: number, periodNo: number) => `${day}:${periodNo}`;

function Timetables() {
  const { can } = useSession();
  const manage = can("timetable.manage");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const structure = useApi<Structure>("/academics/structure");

  const sections = React.useMemo(
    () =>
      [...(structure.data?.classes ?? [])]
        .sort((a, b) => a.position - b.position)
        .map((k) => ({ id: k.id, name: k.name, sections: k.sections.map((s) => ({ id: s.id, label: sectionLabel(k.name, s.name), students: s.students })) }))
        .filter((k) => k.sections.length),
    [structure.data],
  );
  const flat = sections.flatMap((k) => k.sections);
  const sectionId = params.get("section") ?? flat.find((s) => s.students > 0)?.id ?? flat[0]?.id ?? null;
  const pick = (id: string) => router.replace(`${pathname}?section=${id}`, { scroll: false });

  const tt = useApi<SectionTimetable>(sectionId ? `/timetable/sections/${sectionId}` : null);
  const teachers = useApi<TeacherLoad[]>(manage ? "/timetable/teachers" : null);
  const clashes = useApi<Clash[]>(manage ? "/timetable/clashes" : null);
  const [editing, setEditing] = React.useState<{ day: number; row: BellRow } | null>(null);
  const [copying, setCopying] = React.useState(false);

  const changed = (next: SectionTimetable) => {
    tt.setData(next);
    void teachers.reload();
    void clashes.reload();
  };

  const data = tt.data?.section.id === sectionId ? tt.data : null;
  const periods = data?.schedule?.rows.filter((r) => r.kind === "period").length ?? 0;
  const filled = data?.slots.length ?? 0;
  const total = periods * (data?.days.length ?? 0);

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="Who teaches what, period by period. A teacher can't be put in two places at once, even across wings with different bells."
        actions={
          manage &&
          data?.schedule &&
          filled > 0 && (
            <Button variant="outline" onClick={() => setCopying(true)}>
              <Copy /> Copy a day
            </Button>
          )
        }
      />
      <TimetableTabs />

      {manage && clashes.data && clashes.data.length > 0 && (
        <Note tone="warning" title={`${pluralize(clashes.data.length, "clash", "clashes")} in the timetable`} className="mb-5">
          <p>A wing&apos;s bell timings changed after these were set, so one teacher now has two classes at once. Move one period of each pair.</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            {clashes.data.slice(0, 5).map((c, i) => (
              <li key={i}>{c.message}</li>
            ))}
            {clashes.data.length > 5 && <li>and {clashes.data.length - 5} more</li>}
          </ul>
        </Note>
      )}

      {structure.error && !structure.data ? (
        <ErrorState error={structure.error} onRetry={structure.reload} />
      ) : !structure.data ? (
        <Skeleton className="h-[32rem]" />
      ) : flat.length === 0 ? (
        <Card>
          <EmptyState
            icon={Users}
            title="No sections yet"
            description="Add classes and their sections first. Each section gets its own timetable."
            action={
              <Button asChild variant="outline">
                <Link href="/academics/classes">Go to Classes</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <Field label="Section" className="w-full sm:w-56">
              <Select value={sectionId ?? ""} onChange={(e) => pick(e.target.value)}>
                {sections.map((k) => (
                  <optgroup key={k.id} label={k.name}>
                    {k.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            {data && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-2 text-sm text-muted-foreground">
                {data.section.classTeacher && (
                  <span>
                    Class teacher <span className="font-medium text-foreground">{data.section.classTeacher}</span>
                  </span>
                )}
                {data.schedule && (
                  <span>
                    <span className="font-medium text-foreground">{data.schedule.name}</span> bells, {data.days.map((d) => DAY_SHORT[d - 1]).join(" ")}
                  </span>
                )}
                {total > 0 && (
                  <span>
                    <span className="font-medium text-foreground tabular-nums">
                      {filled} of {total}
                    </span>{" "}
                    periods set
                  </span>
                )}
              </div>
            )}
          </div>

          {tt.error && !data ? (
            <ErrorState error={tt.error} onRetry={tt.reload} />
          ) : !data ? (
            <Skeleton className="h-[28rem]" />
          ) : !data.schedule ? (
            <Card>
              <EmptyState
                icon={Clock}
                title="Set up the bell timings first"
                description="A timetable is made of the periods in your bell timings: when school starts, how long each period is and when the breaks are."
                action={
                  manage && (
                    <Button asChild>
                      <Link href="/timetable/bells">Set up bell timings</Link>
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
              <div>
                <Grid data={data} manage={manage} onEdit={(day, row) => setEditing({ day, row })} />
                <DayView data={data} manage={manage} onEdit={(day, row) => setEditing({ day, row })} />
              </div>
              <SubjectsPanel subjects={data.subjects} />
            </div>
          )}
        </div>
      )}

      {data && (
        <>
          <CellDialog target={editing} onOpenChange={(v) => !v && setEditing(null)} data={data} teachers={teachers.data ?? []} onSaved={changed} />
          <CopyDayDialog open={copying} onOpenChange={setCopying} data={data} onCopied={changed} />
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ grid */

function Grid({ data, manage, onEdit }: { data: SectionTimetable; manage: boolean; onEdit: (day: number, row: BellRow) => void }) {
  const today = dayOfWeek(indiaDay(new Date()));
  const slots = React.useMemo(() => new Map(data.slots.map((s) => [key(s.day, s.periodNo), s])), [data.slots]);
  const cols = data.days;

  return (
    <Card className="hidden overflow-hidden md:block">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] table-fixed border-collapse text-sm">
          <caption className="sr-only">Timetable for {data.section.label}</caption>
          <thead>
            <tr className="border-b bg-muted/40">
              <th scope="col" className="w-28 px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                Period
              </th>
              {cols.map((d) => (
                <th key={d} scope="col" className={cn("px-1.5 py-2.5 text-center text-xs font-medium", d === today ? "text-primary" : "text-muted-foreground")}>
                  <span className="hidden 2xl:inline">{DAY_NAMES[d - 1]}</span>
                  <span className="2xl:hidden">{DAY_SHORT[d - 1]}</span>
                  {d === today && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-primary align-middle" aria-label="today" />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.schedule!.rows.map((r, i) =>
              r.kind !== "period" ? (
                <tr key={i} className="border-b bg-muted/30">
                  <th scope="row" className="px-3 py-1.5 text-left text-xs font-normal text-muted-foreground tabular-nums">
                    {clock(r.starts)}
                  </th>
                  <td colSpan={cols.length} className="px-3 py-1.5 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {r.label || (r.kind === "break" ? "Break" : "Assembly")}
                  </td>
                </tr>
              ) : (
                <tr key={i} className="border-b last:border-0">
                  <th scope="row" className="px-3 py-2 text-left align-top font-normal">
                    <div className="font-medium">Period {r.periodNo}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {clock(r.starts)} to {clock(r.ends)}
                    </div>
                  </th>
                  {cols.map((d) => (
                    <td key={d} className={cn("p-1 align-top", d === today && "bg-primary/[0.03]")}>
                      <Cell slot={slots.get(key(d, r.periodNo!))} manage={manage} onEdit={() => onEdit(d, r)} day={d} periodNo={r.periodNo!} />
                    </td>
                  ))}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** On a phone: one day at a time, today first, every period full width. */
function DayView({ data, manage, onEdit }: { data: SectionTimetable; manage: boolean; onEdit: (day: number, row: BellRow) => void }) {
  const today = dayOfWeek(indiaDay(new Date()));
  const [picked, setPicked] = React.useState(today);
  const day = data.days.includes(picked) ? picked : data.days[0]!;
  const slots = React.useMemo(() => new Map(data.slots.map((s) => [key(s.day, s.periodNo), s])), [data.slots]);
  return (
    <Card className="overflow-hidden md:hidden">
      <div className="flex gap-1 border-b p-2" role="tablist" aria-label="Day">
        {data.days.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === day}
            onClick={() => setPicked(d)}
            className={cn(
              "relative flex-1 rounded-lg py-2 text-[13px] font-medium transition",
              d === day ? "bg-primary text-primary-foreground shadow-soft" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {DAY_SHORT[d - 1]}
            {d === today && <span className={cn("absolute right-1.5 top-1.5 size-1.5 rounded-full", d === day ? "bg-primary-foreground" : "bg-primary")} />}
          </button>
        ))}
      </div>
      <ul className="divide-y" role="tabpanel" aria-label={DAY_NAMES[day - 1]}>
        {data.schedule!.rows.map((r, i) =>
          r.kind !== "period" ? (
            <li key={i} className="flex items-center justify-between bg-muted/30 px-4 py-1.5 text-xs text-muted-foreground">
              <span className="font-medium uppercase tracking-wider">{r.label || (r.kind === "break" ? "Break" : "Assembly")}</span>
              <span className="tabular-nums">{span(r)}</span>
            </li>
          ) : (
            <li key={i} className="flex items-center gap-3 px-3 py-1.5">
              <div className="w-[4.5rem] shrink-0 pl-1">
                <div className="text-sm font-medium">Period {r.periodNo}</div>
                <div className="text-xs tabular-nums text-muted-foreground">{clock(r.starts)}</div>
              </div>
              <div className="min-w-0 flex-1">
                <Cell slot={slots.get(key(day, r.periodNo!))} manage={manage} onEdit={() => onEdit(day, r)} day={day} periodNo={r.periodNo!} showAdd />
              </div>
            </li>
          ),
        )}
      </ul>
    </Card>
  );
}

function Cell({
  slot,
  manage,
  onEdit,
  day,
  periodNo,
  showAdd,
}: {
  slot?: SlotView;
  manage: boolean;
  onEdit: () => void;
  day: number;
  periodNo: number;
  /** show "Add" on empty cells without hovering (touch screens) */
  showAdd?: boolean;
}) {
  const where = `${DAY_NAMES[day - 1]} period ${periodNo}`;
  const title = slot?.subject?.name ?? slot?.label;
  const color = slot ? subjectColor(slot.subject?.name ?? slot.label ?? "") : null;
  const body = slot ? (
    <>
      <div className="truncate font-medium" style={{ color: `color-mix(in oklch, ${color} 80%, var(--foreground))` }}>
        {title ?? "No subject"}
      </div>
      <div className="truncate text-xs text-muted-foreground">{slot.teacher?.name ?? (slot.subject && slot.label ? slot.label : "No teacher")}</div>
    </>
  ) : manage ? (
    <span
      className={cn(
        "flex items-center justify-center gap-1 text-xs text-muted-foreground transition",
        !showAdd && "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
      )}
    >
      <Plus className="size-3.5" /> Add
    </span>
  ) : (
    <span className="text-xs text-muted-foreground/60">Free</span>
  );
  const box = cn(
    "flex h-14 w-full flex-col justify-center rounded-lg border px-2.5 text-left",
    !slot && cn("items-center border-dashed", !showAdd && "border-transparent"),
    !slot && manage && "hover:border-border hover:bg-muted/40",
  );
  if (!manage)
    return (
      <div className={box} style={color ? tint(color) : undefined}>
        {body}
      </div>
    );
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={slot ? `${where}: ${title ?? "no subject"}${slot.teacher ? ` with ${slot.teacher.name}` : ""}. Change` : `${where}: empty. Add a period`}
      className={cn(box, "group outline-none transition focus-visible:ring-2 focus-visible:ring-ring", slot && "hover:shadow-soft")}
      style={color ? tint(color) : undefined}
    >
      {body}
    </button>
  );
}

function SubjectsPanel({ subjects }: { subjects: SubjectLoad[] }) {
  return (
    <Card className="p-5">
      <h2 className="font-medium">Periods a week</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">Placed against the class plan.</p>
      {subjects.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          This class has no subjects yet. Add them under{" "}
          <Link href="/academics/subjects" className="font-medium text-primary hover:underline">
            Subjects
          </Link>
          .
        </p>
      ) : (
        <ul className="mt-4 space-y-3.5">
          {subjects.map((s) => {
            const over = s.wanted !== null && s.placed > s.wanted;
            const done = s.wanted !== null && s.placed === s.wanted;
            return (
              <li key={s.subjectId}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: subjectColor(s.name) }} />
                    <span className="truncate font-medium">{s.name}</span>
                  </span>
                  <span className={cn("shrink-0 tabular-nums", over ? "text-warning" : done ? "text-success" : "text-muted-foreground")}>
                    {s.wanted === null ? s.placed : `${s.placed} / ${s.wanted}`}
                  </span>
                </div>
                {s.wanted !== null && (
                  <Progress
                    value={(Math.min(s.placed, s.wanted) / Math.max(1, s.wanted)) * 100}
                    className="mt-1.5 h-1.5"
                    indicatorClassName={over ? "bg-warning" : done ? "bg-success" : undefined}
                  />
                )}
                <div className="mt-1 truncate text-xs text-muted-foreground">{s.teacher ? s.teacher.name : "No subject teacher yet"}</div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- dialogs */

function CellDialog({
  target,
  onOpenChange,
  data,
  teachers,
  onSaved,
}: {
  target: { day: number; row: BellRow } | null;
  onOpenChange: (v: boolean) => void;
  data: SectionTimetable;
  teachers: TeacherLoad[];
  onSaved: (t: SectionTimetable) => void;
}) {
  const existing = target ? data.slots.find((s) => s.day === target.day && s.periodNo === target.row.periodNo) : undefined;
  const [subjectId, setSubjectId] = React.useState("");
  const [teacherId, setTeacherId] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [error, setError] = React.useState<{ busy: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState<"save" | "clear" | null>(null);

  const [was, setWas] = React.useState<typeof target>(null);
  if (target !== was) {
    setWas(target);
    if (target) {
      setSubjectId(existing?.subject?.id ?? "");
      setTeacherId(existing?.teacher?.membershipId ?? "");
      setLabel(existing?.label ?? "");
      setError(null);
    }
  }

  const subject = data.subjects.find((s) => s.subjectId === subjectId);
  const pickSubject = (id: string) => {
    const next = data.subjects.find((s) => s.subjectId === id);
    const prev = subject?.teacher?.membershipId;
    if (next?.teacher && (!teacherId || teacherId === prev)) setTeacherId(next.teacher.membershipId);
    setSubjectId(id);
  };
  const staff = React.useMemo(() => [...teachers].sort((a, b) => a.name.localeCompare(b.name)), [teachers]);
  // a teacher on the slot who no longer shows in the list (left, or not a teacher) stays pickable
  const kept = existing?.teacher && !teachers.some((t) => t.membershipId === existing.teacher!.membershipId) ? existing.teacher : null;

  const send = async (body: { subjectId: string | null; membershipId: string | null; label: string | null }, mode: "save" | "clear") => {
    if (!target) return;
    setBusy(mode);
    setError(null);
    try {
      const next = await api.put<SectionTimetable>(`/timetable/sections/${data.section.id}/slots`, { day: target.day, periodNo: target.row.periodNo, ...body });
      onSaved(next);
      toast.success(mode === "clear" ? "Period cleared" : "Period saved");
      onOpenChange(false);
    } catch (e) {
      setError({ busy: e instanceof ApiError && e.code === "TEACHER_BUSY", text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectId && !teacherId && !label.trim()) return setError({ busy: false, text: "Pick a subject, a teacher or type a label, or clear the period." });
    void send({ subjectId: subjectId || null, membershipId: teacherId || null, label: label.trim() || null }, "save");
  };

  return (
    <Dialog open={target !== null} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        {target && (
          <form onSubmit={save} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>
                {DAY_NAMES[target.day - 1]}, period {target.row.periodNo}
              </DialogTitle>
              <DialogDescription>
                {data.section.label}, {span(target.row)}
              </DialogDescription>
            </DialogHeader>
            <Field label="Subject">
              <Select value={subjectId} onChange={(e) => pickSubject(e.target.value)}>
                <option value="">No subject</option>
                {data.subjects.map((s) => (
                  <option key={s.subjectId} value={s.subjectId}>
                    {s.name}
                    {s.wanted !== null ? ` (${s.placed} of ${s.wanted} placed)` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Teacher"
              hint={subject?.teacher ? `${subject.teacher.name} teaches ${subject.name} in ${data.section.label}.` : undefined}
              error={error?.busy ? error.text : undefined}
            >
              <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
                <option value="">No teacher</option>
                {kept && <option value={kept.membershipId}>{kept.name}</option>}
                {staff.map((t) => (
                  <option key={t.membershipId} value={t.membershipId}>
                    {t.name} ({pluralize(t.periods, "period")} a week)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Label" hint="For a period without a subject (Library, Games, Club), or a note beside one.">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Library" maxLength={30} />
            </Field>
            {error && !error.busy && <Note tone="danger">{error.text}</Note>}
            <DialogFooter className="sm:justify-between">
              {existing ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  loading={busy === "clear"}
                  disabled={busy !== null}
                  onClick={() => void send({ subjectId: null, membershipId: null, label: null }, "clear")}
                >
                  <Eraser /> Clear period
                </Button>
              ) : (
                <span />
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy !== null}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy === "save"} disabled={busy !== null}>
                  Save
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CopyDayDialog({
  open,
  onOpenChange,
  data,
  onCopied,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  data: SectionTimetable;
  onCopied: (t: SectionTimetable) => void;
}) {
  const withSlots = data.days.filter((d) => data.slots.some((s) => s.day === d));
  const [from, setFrom] = React.useState(0);
  const [to, setTo] = React.useState<number[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ copied: number; skipped: string[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const f = withSlots[0] ?? data.days[0];
      setFrom(f);
      setTo(data.days.filter((d) => d !== f && !data.slots.some((s) => s.day === d)));
      setResult(null);
      setError(null);
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!to.length) return setError("Pick at least one day to copy to.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<CopyDayResult>(`/timetable/sections/${data.section.id}/copy-day`, { from, to });
      onCopied(r.timetable);
      const days = to.map((d) => DAY_SHORT[d - 1]).join(", ");
      if (r.skipped.length) setResult(r);
      else {
        toast.success(`${pluralize(r.copied, "period")} copied to ${days}`);
        onOpenChange(false);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const others = data.days.filter((d) => d !== from);
  const busyDays = others.filter((d) => to.includes(d) && data.slots.some((s) => s.day === d));

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        {result ? (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>{pluralize(result.copied, "period")} copied</DialogTitle>
              <DialogDescription>{pluralize(result.skipped.length, "period was", "periods were")} left as they were:</DialogDescription>
            </DialogHeader>
            <ul className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border bg-muted/30 p-3 text-sm">
              {result.skipped.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  {s}
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>Copy a day</DialogTitle>
              <DialogDescription>Set one day, copy it to the rest of the week, then change what differs.</DialogDescription>
            </DialogHeader>
            <Field label="Copy">
              <Select
                value={String(from)}
                onChange={(e) => {
                  const f = Number(e.target.value);
                  setFrom(f);
                  setTo((t) => t.filter((d) => d !== f));
                }}
              >
                {withSlots.map((d) => (
                  <option key={d} value={d}>
                    {DAY_NAMES[d - 1]} ({pluralize(data.slots.filter((s) => s.day === d).length, "period")})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="To">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {others.map((d) => (
                  <label key={d} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted/40">
                    <Checkbox
                      checked={to.includes(d)}
                      onCheckedChange={(v) => setTo((t) => (v ? [...t, d].sort((a, b) => a - b) : t.filter((x) => x !== d)))}
                    />
                    {DAY_NAMES[d - 1]}
                  </label>
                ))}
              </div>
            </Field>
            {busyDays.length > 0 && (
              <Note tone="warning">
                {busyDays.map((d) => DAY_NAMES[d - 1]).join(", ")} already {busyDays.length === 1 ? "has" : "have"} periods. Those that {DAY_NAMES[from - 1]}{" "}
                also has will be replaced.
              </Note>
            )}
            {error && <Note tone="danger">{error}</Note>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                <CalendarClock /> Copy
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
