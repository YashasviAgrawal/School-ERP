"use client";
import * as React from "react";
import { CalendarHeart, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { type BellSetup, type HolidayList, type HolidayView, SaveHoliday } from "@erp/contracts";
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
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { classOrder } from "./bells-page";
import { TimetableTabs } from "./tabs";

export function HolidaysPage() {
  return (
    <RequirePermission permission={["timetable.view", "timetable.manage"]}>
      <Holidays />
    </RequirePermission>
  );
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "UTC" });
const DAY = fmt({ weekday: "short", day: "numeric", month: "short" });
const MONTH = fmt({ month: "long", year: "numeric" });
const at = (d: string) => new Date(`${d}T00:00:00Z`);

function Holidays() {
  const { can } = useSession();
  const manage = can("timetable.manage");
  const { data, error, reload, setData } = useApi<HolidayList>("/calendar/holidays");
  const bells = useApi<BellSetup>(manage ? "/timetable/bells" : null);
  const classes = React.useMemo(
    () => (bells.data ? [...bells.data.schedules.flatMap((s) => s.classes), ...bells.data.unassigned].sort(classOrder) : []),
    [bells.data],
  );
  const [editing, setEditing] = React.useState<HolidayView | "new" | null>(null);
  const [removing, setRemoving] = React.useState<HolidayView | null>(null);
  const today = indiaDay(new Date());

  const months = React.useMemo(() => {
    const out = new Map<string, HolidayView[]>();
    for (const h of data?.items ?? []) out.set(h.startsOn.slice(0, 7), [...(out.get(h.startsOn.slice(0, 7)) ?? []), h]);
    return [...out.entries()];
  }, [data]);
  const next = data?.items.find((h) => h.endsOn >= today);
  const days = data?.items.filter((h) => !h.classIds.length).reduce((n, h) => n + h.days, 0) ?? 0;

  const refresh = async () => setData(await api.get<HolidayList>("/calendar/holidays"));

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="Holidays for the whole school or some classes. No register is marked on a holiday, and the app tells families the school is closed."
        actions={
          manage && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add a holiday
            </Button>
          )
        }
      />
      <TimetableTabs />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="h-96" />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarHeart}
            title="No holidays yet"
            description={`Add the ${data.sessionName} holidays: festivals, the winter break, a day off for one class's trip. Registers can't be marked on them.`}
            action={
              manage && (
                <Button onClick={() => setEditing("new")}>
                  <Plus /> Add a holiday
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground">
            {pluralize(data.items.length, "holiday")} in {data.sessionName}
            {days ? `, ${pluralize(days, "day")} off for the whole school` : ""}.
          </p>
          {months.map(([month, items]) => (
            <section key={month} aria-label={MONTH.format(at(`${month}-01`))}>
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{MONTH.format(at(`${month}-01`))}</h2>
              <Card className="overflow-hidden">
                <ul className="divide-y">
                  {items.map((h) => {
                    const past = h.endsOn < today;
                    return (
                      <li key={h.id} className={cn("flex items-center gap-4 px-5 py-3.5", past && "opacity-60")}>
                        <div className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <span className="text-lg font-semibold leading-none tabular-nums">{Number(h.startsOn.slice(8))}</span>
                          <span className="mt-0.5 text-[10px] font-medium uppercase">{fmt({ month: "short" }).format(at(h.startsOn))}</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{h.title}</span>
                            {h === next && <Badge tone="success">{h.startsOn <= today ? "On now" : "Next"}</Badge>}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {h.startsOn === h.endsOn ? DAY.format(at(h.startsOn)) : `${DAY.format(at(h.startsOn))} to ${DAY.format(at(h.endsOn))}`} ·{" "}
                            {pluralize(h.days, "day")}
                          </div>
                        </div>
                        <Badge tone={h.classIds.length ? "info" : "neutral"} className="hidden max-w-56 truncate sm:inline-flex">
                          {h.appliesTo}
                        </Badge>
                        {manage && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`${h.title}: more`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setEditing(h)}>
                                <Pencil /> Change
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setRemoving(h)} className="text-danger focus:text-danger">
                                <Trash2 /> Remove
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}

      {data && (
        <HolidayDialog
          open={editing !== null}
          onOpenChange={(v) => !v && setEditing(null)}
          holiday={editing === "new" ? null : editing}
          classes={classes}
          year={{ from: data.startsOn, to: data.endsOn, name: data.sessionName }}
          onSaved={refresh}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Remove ${removing?.title ?? "this holiday"}?`}
        description="Registers can be marked on these days again."
        confirmLabel="Remove holiday"
        onConfirm={async () => {
          await api.delete(`/calendar/holidays/${removing!.id}`);
          await refresh();
          toast.success(`${removing!.title} removed`);
        }}
      />
    </div>
  );
}

function HolidayDialog({
  open,
  onOpenChange,
  holiday,
  classes,
  year,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  holiday: HolidayView | null;
  classes: { id: string; name: string }[];
  year: { from: string; to: string; name: string };
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = React.useState("");
  const [startsOn, setStartsOn] = React.useState("");
  const [endsOn, setEndsOn] = React.useState("");
  const [some, setSome] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTitle(holiday?.title ?? "");
      setStartsOn(holiday?.startsOn ?? "");
      setEndsOn(holiday?.endsOn ?? "");
      setSome(!!holiday?.classIds.length);
      setPicked(holiday?.classIds ?? []);
      setErrors({});
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { title, startsOn, endsOn: endsOn || startsOn, classIds: some ? picked : [] };
    if (some && !picked.length) return setErrors({ classIds: "Pick at least one class, or make it for the whole school." });
    const c = check(SaveHoliday, body);
    if (!c.ok) return setErrors(startsOn ? c.errors : { ...c.errors, startsOn: "Pick the first day." });
    setErrors({});
    setBusy(true);
    try {
      if (holiday) await api.patch(`/calendar/holidays/${holiday.id}`, body);
      else await api.post("/calendar/holidays", body);
      await onSaved();
      toast.success(holiday ? `${title.trim()} saved` : `${title.trim()} added`);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{holiday ? `Change ${holiday.title}` : "Add a holiday"}</DialogTitle>
            <DialogDescription>Within the {year.name} academic year. Registers can&apos;t be marked on these days.</DialogDescription>
          </DialogHeader>
          <Field label="Name" error={errors.title} required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Diwali break" maxLength={60} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" error={errors.startsOn} required>
              <Input
                type="date"
                value={startsOn}
                min={year.from}
                max={year.to}
                onChange={(e) => {
                  setStartsOn(e.target.value);
                  if (!endsOn || endsOn < e.target.value) setEndsOn(e.target.value);
                }}
              />
            </Field>
            <Field label="To" hint="The same day for a single day off" error={errors.endsOn}>
              <Input type="date" value={endsOn} min={startsOn || year.from} max={year.to} onChange={(e) => setEndsOn(e.target.value)} />
            </Field>
          </div>
          <Field label="For" error={errors.classIds}>
            <div className="space-y-3">
              <div className="inline-flex rounded-lg bg-muted p-1" role="radiogroup" aria-label="Who it is for">
                {(
                  [
                    [false, "The whole school"],
                    [true, "Some classes"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={some === v}
                    onClick={() => setSome(v)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-[13px] font-medium transition",
                      some === v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {some && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {classes.map((k) => (
                    <label key={k.id} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted/40">
                      <Checkbox checked={picked.includes(k.id)} onCheckedChange={(v) => setPicked((p) => (v ? [...p, k.id] : p.filter((x) => x !== k.id)))} />
                      {k.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {holiday ? "Save" : "Add holiday"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
