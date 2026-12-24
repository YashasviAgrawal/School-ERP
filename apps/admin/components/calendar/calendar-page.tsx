"use client";
import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  ClipboardPen,
  Clock,
  FileBarChart2,
  LayoutGrid,
  List,
  type LucideIcon,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import {
  CalendarEventBody,
  EVENT_NAMES,
  SaveHoliday,
  clock,
  dayRange,
  itemDays,
  type CalendarItem,
  type CalendarKind,
  type CalendarView,
  type EventAudience,
  type EventKind,
  type SavedEvent,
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
  Select,
  Skeleton,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { ExcelButton } from "../excel-button";
import { addDays, addMonths, longDay, monthName, relativeDay, shortDay } from "../attendance/shared";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";

export function CalendarPage() {
  return (
    <RequirePermission permission={["calendar.view", "calendar.manage"]}>
      <SchoolCalendar />
    </RequirePermission>
  );
}

/** The same colour and icon for each kind of day everywhere on the page. */
const KIND: Record<CalendarKind, { label: string; plural: string; icon: LucideIcon; dot: string; chip: string }> = {
  holiday: { label: "Holiday", plural: "Holidays", icon: CalendarHeart, dot: "bg-danger", chip: "bg-danger-soft text-danger" },
  ptm: {
    label: "Parent-teacher meeting",
    plural: "Meetings",
    icon: Users,
    dot: "bg-warning",
    chip: "bg-warning-soft text-[color-mix(in_oklch,var(--warning)_62%,black)] dark:text-warning",
  },
  event: { label: "Event", plural: "Events", icon: Sparkles, dot: "bg-primary", chip: "bg-primary/10 text-primary-ink" },
  exam: { label: "Exam", plural: "Exams", icon: FileBarChart2, dot: "bg-info", chip: "bg-info-soft text-info" },
  test: {
    label: "Class test",
    plural: "Class tests",
    icon: ClipboardPen,
    dot: "bg-violet-500",
    chip: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  },
};
const KINDS: CalendarKind[] = ["holiday", "ptm", "event", "exam", "test"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The Monday on or before the 1st, and the six weeks from it. */
function gridOf(month: string) {
  const first = `${month}-01`;
  const back = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -back);
  return { start, end: addDays(start, 41), days: Array.from({ length: 42 }, (_, i) => addDays(start, i)) };
}

/** "9:00 am to 1:00 pm", "From 10:00 am", or "All day". */
function timeOf(i: Pick<CalendarItem, "startsAt" | "endsAt">) {
  if (!i.startsAt) return "All day";
  return i.endsAt ? `${clock(i.startsAt)} to ${clock(i.endsAt)}` : `From ${clock(i.startsAt)}`;
}

type Editing = { kind: EventKind | "holiday"; item: CalendarItem | null; day: string | null };

function SchoolCalendar() {
  const today0 = React.useMemo(() => indiaDay(new Date()), []);
  const [month, setMonth] = React.useState(today0.slice(0, 7));
  const [view, setView] = React.useState<"month" | "list">("month");
  const [classId, setClassId] = React.useState("");
  const [hidden, setHidden] = React.useState<CalendarKind[]>([]);
  const [day, setDay] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<CalendarItem | null>(null);
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [removing, setRemoving] = React.useState<CalendarItem | null>(null);
  const [tellOff, setTellOff] = React.useState(true);

  const grid = gridOf(month);
  const cal = useApi<CalendarView>("/calendar", { from: grid.start, to: grid.end, classId: classId || undefined });
  const soon = useApi<CalendarView>("/calendar", { from: today0, to: addDays(today0, 60), classId: classId || undefined });
  const data = cal.data;
  const today = data?.today ?? today0;
  const can = data?.can ?? { events: false, holidays: false };
  const reload = () => {
    cal.reload();
    soon.reload();
  };

  const shown = React.useMemo(() => (data?.items ?? []).filter((i) => !hidden.includes(i.kind)), [data, hidden]);
  const byDay = React.useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const i of shown) for (const d of itemDays(i, grid.start, grid.end)) m.set(d, [...(m.get(d) ?? []), i]);
    return m;
  }, [shown, grid.start, grid.end]);
  const holidayOn = (d: string) => (data?.items ?? []).find((i) => i.kind === "holiday" && i.startsOn <= d && d <= i.endsOn);
  const inMonth = (i: CalendarItem) => i.startsOn <= `${month}-31` && i.endsOn >= `${month}-01`;
  const counts = KINDS.map((k) => [k, (data?.items ?? []).filter((i) => i.kind === k && inMonth(i)).length] as const);

  const add = (d: string | null) => setEditing({ kind: can.events ? "event" : "holiday", item: null, day: d });

  if (cal.error && !data) return <ErrorState error={cal.error} onRetry={cal.reload} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="School calendar"
        description={
          <>
            {data ? `${data.session.name}: ` : ""}holidays, events, parent-teacher meetings, exams and class tests in one place. Families see their own
            class&apos;s days in the app.
          </>
        }
        actions={
          <>
            <ExcelButton
              path="/calendar/export"
              query={{ classId: classId || undefined }}
              fileName={`Academic calendar${data ? ` ${data.session.name}` : ""}.xlsx`}
            />
            {(can.events || can.holidays) && (
              <Button onClick={() => add(null)}>
                <Plus /> Add to the calendar
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
                <ChevronRight />
              </Button>
            </div>
            <h2 className="min-w-40 text-lg font-semibold tracking-tight" aria-live="polite">
              {monthName(month)}
            </h2>
            {month !== today.slice(0, 7) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMonth(today.slice(0, 7));
                  setDay(today);
                }}
              >
                Today
              </Button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class" className="h-9 w-44">
                <option value="">{data?.scope === "mine" ? "All my classes" : "Whole school"}</option>
                {(data?.classes ?? []).map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </Select>
              <div className="inline-flex rounded-lg bg-muted p-1" role="radiogroup" aria-label="View">
                {(
                  [
                    ["month", "Month", LayoutGrid],
                    ["list", "List", List],
                  ] as const
                ).map(([v, label, Icon]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={view === v}
                    onClick={() => setView(v)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-medium transition",
                      view === v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" /> {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b px-4 py-2.5" aria-label="Show">
            {counts.map(([k, n]) => {
              const on = !hidden.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setHidden((h) => (on ? [...h, k] : h.filter((x) => x !== k)))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                    on ? "border-border bg-card text-foreground" : "border-dashed text-muted-foreground/70 line-through",
                  )}
                >
                  <span className={cn("size-2 rounded-full", KIND[k].dot, !on && "opacity-40")} />
                  {KIND[k].plural}
                  <span className="tabular-nums text-muted-foreground">{n}</span>
                </button>
              );
            })}
          </div>

          {!data ? (
            <div className="grid grid-cols-7 gap-px p-4">
              {Array.from({ length: 35 }, (_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : view === "month" ? (
            <MonthGrid days={grid.days} month={month} today={today} selected={day} byDay={byDay} holidayOn={holidayOn} onDay={setDay} onItem={setOpen} />
          ) : (
            <MonthList month={month} today={today} items={shown.filter(inMonth)} onItem={setOpen} />
          )}
        </Card>

        <aside className="min-w-0 space-y-4">
          {day ? (
            <DayPanel
              day={day}
              today={today}
              items={byDay.get(day) ?? []}
              holiday={holidayOn(day)}
              canAdd={can.events || can.holidays}
              onAdd={() => add(day)}
              onClose={() => setDay(null)}
              onItem={setOpen}
            />
          ) : (
            <ComingUp view={soon.data} today={today} hidden={hidden} onItem={setOpen} />
          )}
        </aside>
      </div>

      <ItemDialog
        item={open}
        today={today}
        onClose={() => setOpen(null)}
        onEdit={(i) => {
          setOpen(null);
          setEditing({ kind: i.kind === "holiday" ? "holiday" : (i.kind as EventKind), item: i, day: null });
        }}
        onRemove={(i) => {
          setOpen(null);
          setTellOff(true);
          setRemoving(i);
        }}
      />
      {data && (
        <EntryDialog
          editing={editing}
          onClose={() => setEditing(null)}
          view={data}
          today={today}
          holidayOn={holidayOn}
          onSaved={(d) => {
            reload();
            if (d) {
              setMonth(d.slice(0, 7));
              setDay(d);
            }
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={removing ? `Remove ${removing.title}?` : ""}
        description={
          removing?.kind === "holiday"
            ? `${dayRange(removing.startsOn, removing.endsOn)} become school days again: registers can be marked on them.`
            : removing
              ? `${dayRange(removing.startsOn, removing.endsOn)}. It comes off every calendar, the families' too.`
              : ""
        }
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!removing) return;
          if (removing.kind === "holiday") {
            await api.delete(`/calendar/holidays/${removing.id}`);
            toast.success(`${removing.title} removed`);
          } else {
            const tell = tellOff && removing.endsOn >= today;
            const r = await api.delete<{ told: number }>(`/calendar/events/${removing.id}`, { query: { notify: tell ? "true" : undefined } });
            toast.success(r.told ? `${removing.title} called off. ${pluralize(r.told, "person", "people")} told.` : `${removing.title} removed`);
          }
          setRemoving(null);
          reload();
        }}
      >
        {removing && removing.kind !== "holiday" && removing.endsOn >= today && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm">
            <Checkbox checked={tellOff} onCheckedChange={(v) => setTellOff(v === true)} className="mt-0.5" />
            <span>
              <span className="font-medium">Tell them it is called off</span>
              <span className="block text-muted-foreground">
                {removing.appliesTo === "Staff only" ? "The staff" : `Families (${removing.appliesTo})`} get a message in the app.
              </span>
            </span>
          </label>
        )}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The month grid and the list
// ---------------------------------------------------------------------------

function Chip({ item, onClick, compact }: { item: CalendarItem; onClick: () => void; compact?: boolean }) {
  const k = KIND[item.kind];
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={`${k.label}: ${item.title}`}
      className={cn(
        "flex w-full min-w-0 items-center gap-1 rounded-md text-left font-medium transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary-ink",
        compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-xs",
        k.chip,
      )}
    >
      {item.startsAt && !compact && <span className="shrink-0 tabular-nums opacity-75">{clock(item.startsAt).replace(" am", "").replace(" pm", "")}</span>}
      <span className="truncate">{item.title}</span>
    </button>
  );
}

function MonthGrid({
  days,
  month,
  today,
  selected,
  byDay,
  holidayOn,
  onDay,
  onItem,
}: {
  days: string[];
  month: string;
  today: string;
  selected: string | null;
  byDay: Map<string, CalendarItem[]>;
  holidayOn: (d: string) => CalendarItem | undefined;
  onDay: (d: string) => void;
  onItem: (i: CalendarItem) => void;
}) {
  // a last week wholly in the next month is left off
  const weeks = days.slice(35, 42).every((d) => d.slice(0, 7) !== month) ? days.slice(0, 35) : days;
  return (
    <div role="grid" aria-label={monthName(month)}>
      <div role="row" className="grid grid-cols-7 border-b bg-muted/40">
        {WEEKDAYS.map((w, i) => (
          <div key={w} role="columnheader" className={cn("px-2 py-2 text-xs font-medium text-muted-foreground", i === 6 && "text-muted-foreground/60")}>
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {weeks.map((d, i) => {
          const items = byDay.get(d) ?? [];
          const other = d.slice(0, 7) !== month;
          const holiday = holidayOn(d);
          const isToday = d === today;
          const more = items.length - 3;
          return (
            <div
              key={d}
              role="gridcell"
              aria-selected={selected === d}
              onClick={() => onDay(d)}
              className={cn(
                "group relative min-h-14 cursor-pointer border-b border-r p-1 transition hover:bg-muted/30 sm:min-h-28 sm:p-1.5",
                i % 7 === 6 && "border-r-0",
                other && "bg-muted/25",
                holiday && !other && "bg-danger-soft/35",
                i % 7 === 6 && !holiday && !other && "bg-muted/15",
                selected === d && "ring-2 ring-inset ring-primary-ink/60",
              )}
            >
              <div className="mb-1 flex items-center justify-between">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDay(d);
                  }}
                  aria-label={`${longDay(d)}${items.length ? `, ${pluralize(items.length, "entry", "entries")}` : ""}`}
                  className={cn(
                    "grid size-7 place-items-center rounded-full text-[13px] tabular-nums transition",
                    isToday ? "bg-primary font-semibold text-primary-foreground" : other ? "text-muted-foreground/50" : "text-foreground hover:bg-muted",
                  )}
                >
                  {Number(d.slice(8))}
                </button>
              </div>
              <div className="hidden space-y-0.5 sm:block">
                {items.slice(0, more > 0 ? 2 : 3).map((it) => (
                  <Chip key={it.key} item={it} compact onClick={() => onItem(it)} />
                ))}
                {more > 0 && <p className="px-1.5 text-[11px] font-medium text-muted-foreground">+{more + 1} more</p>}
              </div>
              {/* too narrow for names on a phone: a dot for each entry, and the day lists them */}
              <div className="flex flex-wrap gap-1 px-1 sm:hidden" aria-hidden>
                {items.slice(0, 6).map((it) => (
                  <span key={it.key} className={cn("size-1.5 rounded-full", KIND[it.kind].dot)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MonthList({ month, today, items, onItem }: { month: string; today: string; items: CalendarItem[]; onItem: (i: CalendarItem) => void }) {
  if (!items.length)
    return (
      <EmptyState
        icon={CalendarDays}
        title={`Nothing on the calendar in ${monthName(month)}`}
        description="Pick another month, or show the kinds you've hidden."
        className="py-16"
      />
    );
  // each entry once, under its first day in the month
  const groups = new Map<string, CalendarItem[]>();
  for (const i of items) {
    const d = i.startsOn < `${month}-01` ? `${month}-01` : i.startsOn;
    groups.set(d, [...(groups.get(d) ?? []), i]);
  }
  return (
    <ol className="divide-y">
      {[...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, list]) => (
          <li key={d} className={cn("flex gap-4 px-4 py-3", d < today && "opacity-60")}>
            <div
              className={cn("flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5", d === today ? "bg-primary text-primary-foreground" : "bg-muted/60")}
            >
              <span className="text-[11px] font-medium uppercase opacity-80">{shortDay(d).slice(0, 3)}</span>
              <span className="text-lg font-semibold leading-tight tabular-nums">{Number(d.slice(8))}</span>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              {list.map((i) => (
                <ItemRow key={i.key} item={i} today={today} onClick={() => onItem(i)} />
              ))}
            </div>
          </li>
        ))}
    </ol>
  );
}

function ItemRow({ item, today, onClick, showDay }: { item: CalendarItem; today: string; onClick: () => void; showDay?: boolean }) {
  const k = KIND[item.kind];
  const Icon = k.icon;
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-3 rounded-lg p-2 text-left transition hover:bg-muted/50">
      <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", k.chip)}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {showDay && <>{item.startsOn === item.endsOn ? relativeDay(item.startsOn, today) : dayRange(item.startsOn, item.endsOn)} · </>}
          {item.kind === "event" || item.kind === "ptm" || (item.kind === "exam" && item.startsAt) ? `${timeOf(item)} · ` : ""}
          {item.appliesTo}
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// The side panel: a day, or what is coming up
// ---------------------------------------------------------------------------

function DayPanel({
  day,
  today,
  items,
  holiday,
  canAdd,
  onAdd,
  onClose,
  onItem,
}: {
  day: string;
  today: string;
  items: CalendarItem[];
  holiday: CalendarItem | undefined;
  canAdd: boolean;
  onAdd: () => void;
  onClose: () => void;
  onItem: (i: CalendarItem) => void;
}) {
  const rel = relativeDay(day, today);
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{rel === shortDay(day) ? (day < today ? "Past" : "Coming") : rel}</p>
          <h3 className="text-base font-semibold">{longDay(day)}</h3>
          {holiday && (
            <p className="mt-0.5 text-sm text-danger">
              {holiday.title}
              {holiday.appliesTo !== "Whole school" && ` (${holiday.appliesTo})`}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon" aria-label="Back to what's coming up" onClick={onClose}>
          <X />
        </Button>
      </div>
      {items.length ? (
        <div className="-mx-2 space-y-0.5">
          {items.map((i) => (
            <ItemRow key={i.key} item={i} today={today} onClick={() => onItem(i)} />
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing on this day.</p>
      )}
      {canAdd && (
        <Button variant="outline" className="mt-3 w-full" onClick={onAdd}>
          <Plus /> Add on {shortDay(day)}
        </Button>
      )}
    </Card>
  );
}

function ComingUp({
  view,
  today,
  hidden,
  onItem,
}: {
  view: CalendarView | undefined;
  today: string;
  hidden: CalendarKind[];
  onItem: (i: CalendarItem) => void;
}) {
  const items = (view?.items ?? []).filter((i) => i.endsOn >= today && !hidden.includes(i.kind)).slice(0, 8);
  const next = (k: CalendarKind) => view?.items.find((i) => i.kind === k && i.startsOn >= today);
  return (
    <>
      <Card className="p-4">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-base font-semibold">Coming up</h3>
          <span className="text-xs text-muted-foreground">Next 60 days</span>
        </div>
        {!view ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : items.length ? (
          <div className="-mx-2 space-y-0.5">
            {items.map((i) => (
              <ItemRow key={i.key} item={i} today={today} showDay onClick={() => onItem(i)} />
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing in the next 60 days.</p>
        )}
      </Card>
      {view && (
        <div className="grid grid-cols-2 gap-3">
          {(["holiday", "ptm"] as const).map((k) => {
            const n = next(k);
            const Icon = KIND[k].icon;
            return (
              <Card key={k} className="p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Icon className="size-3.5" /> Next {k === "ptm" ? "meeting" : "holiday"}
                </p>
                <p className="mt-1 truncate text-sm font-semibold">{n ? relativeDay(n.startsOn, today) : "None soon"}</p>
                {n && <p className="truncate text-xs text-muted-foreground">{n.title}</p>}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// One entry, and adding or changing one
// ---------------------------------------------------------------------------

function ItemDialog({
  item,
  today,
  onClose,
  onEdit,
  onRemove,
}: {
  item: CalendarItem | null;
  today: string;
  onClose: () => void;
  onEdit: (i: CalendarItem) => void;
  onRemove: (i: CalendarItem) => void;
}) {
  const k = item ? KIND[item.kind] : null;
  const Icon = k?.icon ?? CalendarDays;
  return (
    <Dialog open={!!item} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        {item && k && (
          <>
            <DialogHeader>
              <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", k.chip)}>
                <Icon className="size-3.5" /> {k.label}
              </span>
              <DialogTitle className="text-xl">{item.title}</DialogTitle>
              <DialogDescription>
                {item.startsOn === item.endsOn ? longDay(item.startsOn) : dayRange(item.startsOn, item.endsOn)}
                {item.endsOn < today && " (past)"}
              </DialogDescription>
            </DialogHeader>
            <dl className="space-y-2.5 text-sm">
              {(item.kind === "event" || item.kind === "ptm" || item.startsAt) && (
                <Row icon={Clock} label="Time">
                  {timeOf(item)}
                </Row>
              )}
              {item.place && (
                <Row icon={MapPin} label="Where">
                  {item.place}
                </Row>
              )}
              <Row icon={Users} label="For">
                {item.appliesTo}
              </Row>
              {item.by && (
                <Row icon={UserRound} label={item.kind === "test" ? "Set by" : "Added by"}>
                  {item.by}
                </Row>
              )}
            </dl>
            {item.details && <p className="whitespace-pre-line rounded-lg bg-muted/50 p-3 text-sm leading-relaxed">{item.details}</p>}
            <DialogFooter className="gap-2 sm:justify-between">
              {item.editable ? (
                <>
                  <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => onRemove(item)}>
                    <Trash2 /> Remove
                  </Button>
                  <Button onClick={() => onEdit(item)}>
                    <Pencil /> Change
                  </Button>
                </>
              ) : item.kind === "exam" ? (
                <Button asChild variant="outline" className="ml-auto">
                  <Link href={`/exams/${item.id}`}>
                    Open the exam <ArrowRight />
                  </Link>
                </Button>
              ) : item.kind === "test" ? (
                <Button asChild variant="outline" className="ml-auto">
                  <Link href="/exams/tests">
                    Open class tests <ArrowRight />
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" className="ml-auto" onClick={onClose}>
                  Close
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="flex w-24 shrink-0 items-center gap-2 text-muted-foreground">
        <Icon className="size-4" /> {label}
      </dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}

const AUDIENCES: [EventAudience, string][] = [
  ["school", "Whole school"],
  ["classes", "Some classes"],
  ["staff", "Staff only"],
];

function EntryDialog({
  editing,
  onClose,
  view,
  today,
  holidayOn,
  onSaved,
}: {
  editing: Editing | null;
  onClose: () => void;
  view: CalendarView;
  today: string;
  holidayOn: (d: string) => CalendarItem | undefined;
  onSaved: (day: string | null) => void;
}) {
  const [kind, setKind] = React.useState<EventKind | "holiday">("event");
  const [title, setTitle] = React.useState("");
  const [startsOn, setStartsOn] = React.useState("");
  const [endsOn, setEndsOn] = React.useState("");
  const [allDay, setAllDay] = React.useState(false);
  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [place, setPlace] = React.useState("");
  const [details, setDetails] = React.useState("");
  const [audience, setAudience] = React.useState<EventAudience>("school");
  const [picked, setPicked] = React.useState<string[]>([]);
  const [notify, setNotify] = React.useState(true);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const year = { from: view.session.startsOn, to: view.session.endsOn, name: view.session.name };

  const [was, setWas] = React.useState<Editing | null>(null);
  if (editing !== was) {
    setWas(editing);
    if (editing) {
      const i = editing.item;
      const first = editing.day && editing.day >= today ? editing.day : (editing.day ?? addDays(today, 1));
      setKind(editing.kind);
      setTitle(i?.title ?? "");
      setStartsOn(i?.startsOn ?? first);
      setEndsOn(i?.endsOn ?? first);
      setAllDay(i ? !i.startsAt : false);
      setStartsAt(i ? (i.startsAt ?? "") : "09:00");
      setEndsAt(i ? (i.endsAt ?? "") : "");
      setPlace(i?.place ?? "");
      setDetails(i?.details ?? "");
      setAudience(i?.audience ?? (i?.kind === "holiday" && i.classIds.length ? "classes" : "school"));
      setPicked(i?.classIds ?? []);
      setNotify(!i);
      setErrors({});
    }
  }
  if (!editing) return <Dialog open={false} />;
  const item = editing.item;
  const isHoliday = kind === "holiday";
  const past = (endsOn || startsOn) < today;
  const clashDay =
    !isHoliday && startsOn ? itemDays({ startsOn, endsOn: endsOn || startsOn }, startsOn, endsOn || startsOn).find((d) => holidayOn(d)) : undefined;
  const clash = clashDay ? holidayOn(clashDay) : undefined;
  const kinds = [
    ...(view.can.events && (!item || !isHoliday) ? (["event", "ptm"] as const) : []),
    ...(view.can.holidays && !item ? (["holiday"] as const) : []),
  ];
  const who =
    audience === "staff"
      ? "The staff get a message in the app."
      : audience === "classes"
        ? "The families of the classes you picked, and the teachers who teach them, get a message in the app."
        : "Every family and the staff get a message in the app.";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (audience === "classes" && !picked.length) return setErrors({ classIds: "Pick at least one class, or make it for the whole school." });
    setBusy(true);
    try {
      if (isHoliday) {
        const body = { title, startsOn, endsOn: endsOn || startsOn, classIds: audience === "classes" ? picked : [] };
        const c = check(SaveHoliday, body);
        if (!c.ok) return setErrors(c.errors);
        if (item) await api.patch(`/calendar/holidays/${item.id}`, body);
        else await api.post("/calendar/holidays", body);
        toast.success(
          item
            ? `${title.trim()} saved`
            : `${title.trim()} added. Registers can't be marked on ${pluralize(itemDays(body, body.startsOn, body.endsOn).length, "day")}.`,
        );
      } else {
        const body = {
          kind,
          title,
          startsOn,
          endsOn: endsOn || startsOn,
          startsAt: allDay ? null : startsAt || null,
          endsAt: allDay ? null : endsAt || null,
          place,
          details,
          audience: kind === "ptm" && audience === "staff" ? "school" : audience,
          classIds: audience === "classes" ? picked : [],
          notify: notify && !past,
        };
        const c = check(CalendarEventBody, body);
        if (!c.ok) return setErrors(c.errors);
        const r = item ? await api.patch<SavedEvent>(`/calendar/events/${item.id}`, body) : await api.post<SavedEvent>("/calendar/events", body);
        toast.success(`${r.item.title} ${item ? "saved" : "added"}${r.told ? `. ${pluralize(r.told, "person", "people")} told in the app.` : "."}`);
      }
      setErrors({});
      onSaved(item ? null : startsOn);
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !busy && !v && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{item ? `Change ${item.title}` : "Add to the calendar"}</DialogTitle>
            <DialogDescription>
              {isHoliday
                ? `Within ${year.name}. Registers can't be marked on these days.`
                : `Within ${year.name}. It shows on the calendar of everyone it is for.`}
            </DialogDescription>
          </DialogHeader>

          {kinds.length > 1 && (
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="What it is">
              {kinds.map((k) => {
                const Icon = KIND[k].icon;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => {
                      setKind(k);
                      setErrors({});
                      if (k === "ptm" && !title) setTitle("Parent-teacher meeting");
                      if (k !== "ptm" && title === "Parent-teacher meeting") setTitle("");
                      if (k === "ptm" && audience === "staff") setAudience("school");
                      if (k === "holiday" && audience === "staff") setAudience("school");
                    }}
                    className={cn(
                      "flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center text-[13px] font-medium transition",
                      kind === k ? "border-primary-ink bg-primary/5 text-foreground ring-2 ring-primary-ink/20" : "text-muted-foreground hover:bg-muted/40",
                    )}
                  >
                    <span className={cn("grid size-8 place-items-center rounded-lg", KIND[k].chip)}>
                      <Icon className="size-4" />
                    </span>
                    {k === "ptm" ? "Parent-teacher meeting" : KIND[k].label}
                  </button>
                );
              })}
            </div>
          )}

          <Field label="Name" error={errors.title} required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isHoliday ? "Diwali break" : kind === "ptm" ? "Parent-teacher meeting" : "Annual sports day"}
              maxLength={isHoliday ? 60 : 80}
            />
          </Field>
          {!isHoliday && !item && (
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {EVENT_NAMES[kind].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setTitle(n);
                    if (n === "Staff meeting") setAudience("staff");
                  }}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs transition",
                    title === n ? "border-primary-ink bg-primary/10 text-primary-ink" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" error={errors.startsOn} required>
              <Input
                type="date"
                value={startsOn}
                min={year.from}
                max={year.to}
                onChange={(e) => {
                  setStartsOn(e.target.value);
                  if (!endsOn || endsOn < e.target.value || endsOn === startsOn) setEndsOn(e.target.value);
                }}
              />
            </Field>
            <Field label="To" hint="The same day for one day" error={errors.endsOn}>
              <Input type="date" value={endsOn} min={startsOn || year.from} max={year.to} onChange={(e) => setEndsOn(e.target.value)} />
            </Field>
          </div>
          {clash && clashDay && (
            <Note tone="warning">
              {shortDay(clashDay)} is a holiday{clash.appliesTo !== "Whole school" ? ` for ${clash.appliesTo}` : ""}: {clash.title}. Keep the day if the school
              is coming in.
            </Note>
          )}

          {!isHoliday && (
            <>
              <div className="space-y-2">
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={allDay} onCheckedChange={(v) => setAllDay(v === true)} /> All day
                </label>
                {!allDay && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Starts" error={errors.startsAt}>
                      <Input type="time" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                    </Field>
                    <Field label="Ends" hint="Leave empty if open-ended" error={errors.endsAt}>
                      <Input type="time" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                    </Field>
                  </div>
                )}
              </div>
              <Field label="Where" error={errors.place}>
                <Input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="The main hall" maxLength={80} />
              </Field>
            </>
          )}

          <Field label="For" error={errors.classIds ?? errors.audience}>
            <div className="space-y-3">
              <div className="inline-flex flex-wrap rounded-lg bg-muted p-1" role="radiogroup" aria-label="Who it is for">
                {AUDIENCES.filter(([a]) => a !== "staff" || kind === "event").map(([a, label]) => (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={audience === a}
                    onClick={() => setAudience(a)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-[13px] font-medium transition",
                      audience === a ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {audience === "classes" && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {view.classes.map((k) => (
                    <label key={k.id} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted/40">
                      <Checkbox
                        checked={picked.includes(k.id)}
                        onCheckedChange={(v) => setPicked((p) => (v ? [...p, k.id] : p.filter((x) => x !== k.id)))}
                        aria-label={k.name}
                      />
                      {k.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </Field>

          {!isHoliday && (
            <Field label="Details" hint="What families should know or bring" error={errors.details}>
              <Textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                rows={3}
                maxLength={600}
                placeholder="Meet the class teacher and see the answer sheets."
              />
            </Field>
          )}

          {!isHoliday &&
            (past ? (
              <Note tone="info">This day has passed, so nobody is told.</Note>
            ) : (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm">
                <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} className="mt-0.5" />
                <span>
                  <span className="font-medium">{item ? "Tell them about this change" : "Tell them now"}</span>
                  <span className="block text-muted-foreground">{who}</span>
                </span>
              </label>
            ))}

          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {item ? "Save" : isHoliday ? "Add holiday" : kind === "ptm" ? "Add meeting" : "Add event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
