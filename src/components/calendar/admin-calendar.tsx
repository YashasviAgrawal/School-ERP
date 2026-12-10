"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellRing, CalendarPlus, ChevronLeft, ChevronRight, Info, Lock, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { TYPE_STYLE, type CalType } from "@/components/calendar/styles";
import { rangeText, type AgendaItem } from "@/components/calendar/agenda";
import { createEventAction, deleteEventAction, updateEventAction } from "@/server/core/calendar/actions";
import { addDays, addMonths, fmtDate, fmtMonth, monthMatrix } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type AdminItem = AgendaItem & { sectionIds: string[] | null; source: "manual" | "test" | "exam"; editable: boolean };
export type PickerClass = { id: string; name: string; sections: { id: string; label: string }[] };
type DayKind = "working" | "holiday" | "weekly_off" | "outside_session";

const MANUAL: ("holiday" | "event" | "ptm")[] = ["holiday", "event", "ptm"];

/* --------------------------------------------------------------- month grid */

export function AdminCalendar({
  month,
  items,
  kinds,
  today,
  canManage,
  classes,
  basePath,
  typeFilter,
}: {
  month: string;
  items: AdminItem[];
  kinds: Record<string, DayKind>;
  today: string;
  canManage: boolean;
  classes: PickerClass[];
  basePath: string;
  typeFilter: string;
}) {
  const [editing, setEditing] = React.useState<AdminItem | null>(null);
  const [adding, setAdding] = React.useState<string | null>(null);
  const [viewing, setViewing] = React.useState<AdminItem | null>(null);
  const byDay = new Map<string, AdminItem[]>();
  for (const it of items)
    for (let d = it.startDate; d <= it.endDate; d = addDays(d, 1)) if (d.startsWith(month)) byDay.set(d, [...(byDay.get(d) ?? []), it]);
  const q = (m: string) => `${basePath}?month=${m}${typeFilter ? `&types=${typeFilter}` : ""}`;

  const open = (it: AdminItem) => (it.editable && canManage ? setEditing(it) : setViewing(it));

  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon-sm" aria-label="Previous month">
            <Link href={q(addMonths(month, -1))}>
              <ChevronLeft />
            </Link>
          </Button>
          <h2 className="min-w-40 text-center text-lg font-semibold tracking-tight">{fmtMonth(month)}</h2>
          <Button asChild variant="ghost" size="icon-sm" aria-label="Next month">
            <Link href={q(addMonths(month, 1))}>
              <ChevronRight />
            </Link>
          </Button>
          {month !== today.slice(0, 7) && (
            <Button asChild variant="outline" size="sm" className="ml-2">
              <Link href={q(today.slice(0, 7))}>Today</Link>
            </Button>
          )}
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setAdding(month === today.slice(0, 7) ? today : `${month}-01`)}>
            <CalendarPlus /> Add to calendar
          </Button>
        )}
      </div>
      <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="py-2">
            {d}
          </div>
        ))}
      </div>
      {monthMatrix(month).map((week, wi) => (
        <div key={wi} className="grid grid-cols-7 border-b last:border-0">
          {week.map((date, di) => {
            if (!date) return <div key={di} className="min-h-28 border-r bg-muted/20 last:border-r-0" />;
            const list = byDay.get(date) ?? [];
            const kind = kinds[date];
            const off = kind === "weekly_off" || kind === "outside_session";
            // a holiday for some classes only doesn't close the school
            const holiday = list.some((i) => i.type === "holiday" && !i.sectionIds);
            return (
              <div
                key={di}
                className={cn(
                  "group relative min-h-28 border-r p-1.5 last:border-r-0",
                  off && "bg-muted/40",
                  holiday && TYPE_STYLE.holiday.soft,
                  canManage && kind !== "outside_session" && "cursor-pointer hover:bg-primary/[0.03]",
                )}
                onClick={() => canManage && kind !== "outside_session" && setAdding(date)}
              >
                <div className="mb-1 flex items-center justify-between px-1">
                  <span
                    className={cn(
                      "flex size-7 items-center justify-center rounded-full text-[13px] font-medium",
                      date === today ? "bg-primary text-primary-foreground" : off ? "text-muted-foreground/60" : "text-foreground/80",
                    )}
                  >
                    {Number(date.slice(8))}
                  </span>
                  {canManage && kind !== "outside_session" && <CalendarPlus className="size-3.5 text-muted-foreground opacity-0 transition group-hover:opacity-100" />}
                </div>
                <div className="space-y-1">
                  {list.slice(0, 3).map((it) => {
                    const st = TYPE_STYLE[it.type];
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          open(it);
                        }}
                        className={cn("flex w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[11.5px] font-medium transition hover:brightness-95", st.chip)}
                        title={`${it.title} · ${it.audienceLabel}`}
                      >
                        {it.startTime && it.startDate === date && <span className="shrink-0 opacity-70">{it.startTime}</span>}
                        <span className="truncate">{it.title}</span>
                        {it.sectionIds && <span className="ml-auto shrink-0 rounded bg-white/60 px-1 text-[10px] dark:bg-black/20">{it.sectionIds.length}</span>}
                      </button>
                    );
                  })}
                  {list.length > 3 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewing(list[3]);
                      }}
                      className="px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      +{list.length - 3} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {adding && <EventDialog key={`new-${adding}`} open onOpenChange={(o) => !o && setAdding(null)} classes={classes} initial={{ date: adding }} />}
      {editing && <EventDialog key={editing.id} open onOpenChange={(o) => !o && setEditing(null)} classes={classes} item={editing} />}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-md">
          {viewing && <ItemDetail item={viewing} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ItemDetail({ item }: { item: AdminItem }) {
  const st = TYPE_STYLE[item.type];
  return (
    <>
      <DialogHeader>
        <span className={cn("mb-1 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", st.chip)}>
          <st.icon className="size-3.5" /> {st.label}
        </span>
        <DialogTitle>{item.title}</DialogTitle>
        <DialogDescription>
          {rangeText(item)} · {item.audienceLabel}
        </DialogDescription>
      </DialogHeader>
      {item.description && <p className="text-sm">{item.description}</p>}
      {!item.editable && (
        <p className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0" />
          {item.source === "test" ? "Placed by a class test. Change it from Tests." : item.source === "exam" ? "Placed by the exam date sheet. Change it there." : "You can view this but not change it."}
        </p>
      )}
    </>
  );
}

/* ------------------------------------------------------------- add / edit */

type Form = {
  type: "holiday" | "event" | "ptm";
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  multi: boolean;
  startTime: string;
  endTime: string;
  whole: boolean;
  sectionIds: string[];
  notify: boolean;
};

function EventDialog({
  open,
  onOpenChange,
  classes,
  item,
  initial,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  classes: PickerClass[];
  item?: AdminItem;
  initial?: { date: string };
}) {
  const router = useRouter();
  const [v, setV] = React.useState<Form>(() =>
    item
      ? {
          type: item.type as Form["type"],
          title: item.title,
          description: item.description ?? "",
          startDate: item.startDate,
          endDate: item.endDate,
          multi: item.endDate !== item.startDate,
          startTime: item.startTime ?? "",
          endTime: item.endTime ?? "",
          whole: !item.sectionIds,
          sectionIds: item.sectionIds ?? [],
          notify: false,
        }
      : { type: "holiday", title: "", description: "", startDate: initial!.date, endDate: initial!.date, multi: false, startTime: "", endTime: "", whole: true, sectionIds: [], notify: true },
  );
  const [errors, setErrors] = React.useState<Record<string, string[] | undefined>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [pending, start] = React.useTransition();
  const set = <K extends keyof Form>(k: K, val: Form[K]) => setV((x) => ({ ...x, [k]: val }));
  const picked = new Set(v.sectionIds);
  const toggle = (ids: string[], on: boolean) => set("sectionIds", on ? [...new Set([...v.sectionIds, ...ids])] : v.sectionIds.filter((id) => !ids.includes(id)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.whole && !v.sectionIds.length) return setError("Pick at least one class, or choose the whole school.");
    start(async () => {
      const input = {
        type: v.type,
        title: v.title,
        description: v.description,
        startDate: v.startDate,
        endDate: v.multi ? v.endDate : v.startDate,
        startTime: v.type === "holiday" ? null : v.startTime || null,
        endTime: v.type === "holiday" ? null : v.endTime || null,
        sectionIds: v.whole ? null : v.sectionIds,
        notify: v.notify,
      };
      const res = item ? await updateEventAction(item.id, input) : await createEventAction(input);
      if (!res.ok) {
        setError(res.error.message);
        setErrors((res.error.details as Record<string, string[]>) ?? {});
        return;
      }
      toast.success(item ? "Calendar updated" : `${TYPE_STYLE[v.type].label} added`, { description: v.notify ? "Parents and staff have been told." : undefined });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{item ? "Edit calendar item" : "Add to the calendar"}</DialogTitle>
            <DialogDescription>Exams and class tests appear here on their own once they are scheduled.</DialogDescription>
          </DialogHeader>

          <div role="radiogroup" aria-label="Type" className="grid grid-cols-3 gap-2">
            {MANUAL.map((t) => {
              const st = TYPE_STYLE[t];
              const on = v.type === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set("type", t)}
                  className={cn("flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition", on ? cn(st.chip, "ring-2") : "hover:bg-muted")}
                >
                  <st.icon className="size-4" /> {st.label}
                </button>
              );
            })}
          </div>

          <Field label="Title" required error={errors.title?.[0]}>
            <Input value={v.title} onChange={(e) => set("title", e.target.value)} placeholder={v.type === "holiday" ? "e.g. Diwali break" : v.type === "ptm" ? "e.g. Mid-year PTM" : "e.g. Annual Sports Day"} autoFocus />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={v.multi ? "From" : "Date"} required error={errors.startDate?.[0]}>
              <Input type="date" value={v.startDate} onChange={(e) => setV((x) => ({ ...x, startDate: e.target.value, endDate: x.endDate < e.target.value ? e.target.value : x.endDate }))} />
            </Field>
            {v.multi ? (
              <Field label="To" required error={errors.endDate?.[0]}>
                <Input type="date" min={v.startDate} value={v.endDate} onChange={(e) => set("endDate", e.target.value)} />
              </Field>
            ) : (
              <div className="flex items-end">
                <Button type="button" variant="ghost" size="sm" className="mb-1" onClick={() => setV((x) => ({ ...x, multi: true, endDate: addDays(x.startDate, 1) }))}>
                  + More than one day
                </Button>
              </div>
            )}
          </div>

          {v.type !== "holiday" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts at" hint="Optional" error={errors.startTime?.[0]}>
                <Input type="time" value={v.startTime} onChange={(e) => set("startTime", e.target.value)} />
              </Field>
              <Field label="Ends at" error={errors.endTime?.[0]}>
                <Input type="time" value={v.endTime} onChange={(e) => set("endTime", e.target.value)} />
              </Field>
            </div>
          )}

          <div className="grid gap-2">
            <span className="text-[13px] font-medium">Who it&apos;s for</span>
            <div className="grid grid-cols-2 gap-2">
              {[
                [true, "Whole school"],
                [false, "Selected classes"],
              ].map(([w, label]) => (
                <button
                  key={String(w)}
                  type="button"
                  aria-pressed={v.whole === w}
                  onClick={() => set("whole", w as boolean)}
                  className={cn("rounded-xl border px-3 py-2 text-sm font-medium transition", v.whole === w ? "border-primary bg-primary/5 text-primary" : "hover:bg-muted")}
                >
                  {label as string}
                </button>
              ))}
            </div>
            {!v.whole && (
              <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border p-2.5">
                {classes.map((c) => {
                  const ids = c.sections.map((s) => s.id);
                  const all = ids.length > 0 && ids.every((id) => picked.has(id));
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggle(ids, !all)}
                        className={cn("w-24 shrink-0 truncate rounded-lg px-2 py-1 text-left text-xs font-semibold transition", all ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent")}
                      >
                        {c.name}
                      </button>
                      {c.sections.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={picked.has(s.id)}
                          onClick={() => toggle([s.id], !picked.has(s.id))}
                          className={cn("rounded-lg border px-2 py-1 text-xs font-medium transition", picked.has(s.id) ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <Field label="Details" hint="Optional — shown to parents and teachers." error={errors.description?.[0]}>
            <Textarea value={v.description} onChange={(e) => set("description", e.target.value)} rows={2} placeholder={v.type === "holiday" ? "e.g. School reopens on Thursday." : "What to bring, where to go…"} />
          </Field>

          {v.type === "holiday" && (
            <p className="flex items-start gap-2 rounded-xl bg-info-soft px-3 py-2.5 text-[13px] text-info">
              <Info className="mt-0.5 size-4 shrink-0" />
              Teachers can&apos;t mark attendance on holidays. If a day was already marked, it is simply left out of attendance percentages.
            </p>
          )}

          <label className="flex items-center gap-3 rounded-xl border px-3.5 py-3">
            <BellRing className="size-4 text-primary" />
            <span className="flex-1 text-sm">
              <span className="font-medium">Let parents and staff know now</span>
              <span className="block text-xs text-muted-foreground">They get a notification in the app.</span>
            </span>
            <Switch checked={v.notify} onCheckedChange={(x) => set("notify", !!x)} aria-label="Notify parents and staff" />
          </label>

          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter className="sm:justify-between">
            {item ? (
              <Button type="button" variant="ghost" className="text-danger hover:bg-danger-soft" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={pending}>
                {item ? "Save changes" : "Add"}
              </Button>
            </div>
          </DialogFooter>
        </form>
        {item && (
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title={`Delete “${item.title}”?`}
            description={item.type === "holiday" ? "Those days become school days again, so teachers can mark attendance on them." : "It disappears from everyone's calendar."}
            confirmLabel="Delete"
            tone="danger"
            onConfirm={async () => {
              const res = await deleteEventAction(item.id);
              if (res.ok) {
                toast.success("Deleted from the calendar");
                onOpenChange(false);
                router.refresh();
              }
              return res;
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ list */

export function AdminCalendarList({ items, today, canManage, classes }: { items: AdminItem[]; today: string; canManage: boolean; classes: PickerClass[] }) {
  const [editing, setEditing] = React.useState<AdminItem | null>(null);
  const [viewing, setViewing] = React.useState<AdminItem | null>(null);
  const months = new Map<string, AdminItem[]>();
  for (const it of items) months.set(it.startDate.slice(0, 7), [...(months.get(it.startDate.slice(0, 7)) ?? []), it]);
  if (!items.length) return <p className="rounded-2xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">Nothing on the calendar yet.</p>;
  return (
    <div className="space-y-6">
      {[...months].map(([m, list]) => (
        <section key={m}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{fmtMonth(m)}</h3>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
            {list.map((it) => {
              const st = TYPE_STYLE[it.type as CalType];
              const past = it.endDate < today;
              return (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => (it.editable && canManage ? setEditing(it) : setViewing(it))}
                    className={cn("flex w-full items-center gap-4 px-4 py-3 text-left transition hover:bg-muted/50", past && "opacity-60")}
                  >
                    <span className={cn("flex size-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none", st.chip)}>
                      <span className="text-[15px] font-semibold">{Number(it.startDate.slice(8))}</span>
                      <span className="mt-0.5 text-[10px] font-medium uppercase">{fmtDate(it.startDate, "short").split(" ")[1]}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{it.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{rangeText(it)}</p>
                    </div>
                    <span className="hidden shrink-0 text-xs text-muted-foreground md:block">{it.audienceLabel}</span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", st.chip)}>{st.label}</span>
                    {!it.editable && <Lock className="size-3.5 shrink-0 text-muted-foreground" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {editing && <EventDialog key={editing.id} open onOpenChange={(o) => !o && setEditing(null)} classes={classes} item={editing} />}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-md">{viewing && <ItemDetail item={viewing} />}</DialogContent>
      </Dialog>
    </div>
  );
}
