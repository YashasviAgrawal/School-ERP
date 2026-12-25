"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowDownToLine, CalendarRange, ChevronLeft, Copy, Lock, MoreHorizontal, Plus, Send, Trash2, Undo2, X } from "lucide-react";
import { FEE_HEAD_APPLIES_LABEL, FeePlanBody, rupees, type FeeHeadView, type FeePlanView } from "@erp/contracts";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { parseRupees } from "./shared";

export function PlanPage({ classId }: { classId: string }) {
  return (
    <RequirePermission permission={["fees.view", "fees.manage"]}>
      <Plan classId={classId} />
    </RequirePermission>
  );
}

type Row = { key: string; id?: string; name: string; dueOn: string; amounts: Record<string, string>; locked: boolean };

let seq = 0;
const newKey = () => `new-${++seq}`;

const toRows = (p: FeePlanView): Row[] =>
  p.instalments.map((i) => ({
    key: i.id,
    id: i.id,
    name: i.name,
    dueOn: i.dueOn,
    locked: i.locked,
    amounts: Object.fromEntries(Object.entries(i.amounts).map(([h, a]) => [h, a ? String(a) : ""])),
  }));

/** A row as saved: what the dirty check compares. */
const comparable = (r: Row) => ({
  id: r.id,
  name: r.name,
  dueOn: r.dueOn,
  amounts: Object.entries(r.amounts)
    .filter(([, v]) => v !== "" && v !== "0")
    .sort(),
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Instalments spread over the year, each due on the 10th (or the first day of the year, if later). */
function spread(startsOn: string, endsOn: string, count: number, name: (i: number, month: number) => string): Row[] {
  const step = Math.round(12 / count);
  const [y, m] = startsOn.split("-").map(Number) as [number, number];
  const rows: Row[] = [];
  for (let i = 0; i < count; i++) {
    const total = m - 1 + i * step;
    const month = total % 12;
    let due = `${y + Math.floor(total / 12)}-${String(month + 1).padStart(2, "0")}-10`;
    if (due < startsOn) due = startsOn;
    if (due > endsOn) due = endsOn;
    rows.push({ key: newKey(), name: name(i, month), dueOn: due, amounts: {}, locked: false });
  }
  return rows;
}

const TEMPLATES = [
  { key: "monthly", label: "Monthly", count: 12, name: (_: number, month: number) => MONTHS[month]! },
  { key: "quarterly", label: "Quarterly", count: 4, name: (i: number) => `Quarter ${i + 1}` },
  { key: "terms3", label: "Three terms", count: 3, name: (i: number) => `Term ${i + 1}` },
  { key: "terms2", label: "Two terms", count: 2, name: (i: number) => `Term ${i + 1}` },
  { key: "yearly", label: "Once a year", count: 1, name: () => "Annual fee" },
] as const;

function Plan({ classId }: { classId: string }) {
  const { can } = useSession();
  const manage = can("fees.manage");
  const { data, error, reload, setData } = useApi<FeePlanView>(`/fees/plans/${classId}`);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState<"publish" | "unpublish" | "delete" | null>(null);
  const [copying, setCopying] = React.useState(false);

  const [loaded, setLoaded] = React.useState<FeePlanView | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    setRows(toRows(data));
    setNote(data.note ?? "");
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div>
        <Skeleton className="mb-6 h-12 w-72" />
        <Skeleton className="h-96" />
      </div>
    );

  const heads = data.heads;
  const dirty = JSON.stringify([rows.map(comparable), note]) !== JSON.stringify([toRows(data).map(comparable), data.note ?? ""]);
  const editable = manage;

  const amountOf = (r: Row, h: string) => {
    const v = parseRupees(r.amounts[h] ?? "");
    return v && !Number.isNaN(v) ? v : 0;
  };
  const rowTotal = (r: Row) => heads.reduce((s, h) => s + amountOf(r, h.id), 0);
  const colTotal = (h: string) => rows.reduce((s, r) => s + amountOf(r, h), 0);
  const everyone = heads.filter((h) => h.applies === "all").reduce((s, h) => s + colTotal(h.id), 0);
  const grand = rows.reduce((s, r) => s + rowTotal(r), 0);

  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setAmount = (key: string, head: string, v: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, amounts: { ...r.amounts, [head]: v.replace(/[^\d]/g, "") } } : r)));
  const fillDown = (head: string) => {
    const first = rows.find((r) => (r.amounts[head] ?? "") !== "")?.amounts[head] ?? "";
    setRows((rs) => rs.map((r) => ({ ...r, amounts: { ...r.amounts, [head]: first } })));
  };
  const addRow = () => {
    const last = rows.at(-1);
    let due = data.session.startsOn;
    if (last) {
      const d = new Date(`${last.dueOn}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      due = d.toISOString().slice(0, 10);
      if (due > data.session.endsOn) due = data.session.endsOn;
    }
    setRows((rs) => [...rs, { key: newKey(), name: `Instalment ${rs.length + 1}`, dueOn: due, amounts: last ? { ...last.amounts } : {}, locked: false }]);
  };
  const startFrom = (t: (typeof TEMPLATES)[number]) => {
    setRows(spread(data.session.startsOn, data.session.endsOn, t.count, t.name));
    setErrors({});
  };
  const undo = () => {
    setRows(toRows(data));
    setNote(data.note ?? "");
    setErrors({});
  };

  const body = () => ({
    note: note.trim() || null,
    instalments: rows.map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      name: r.name,
      dueOn: r.dueOn,
      amounts: Object.fromEntries(heads.map((h) => [h.id, amountOf(r, h.id)]).filter(([, a]) => (a as number) > 0)),
    })),
  });

  const save = async () => {
    const b = body();
    const c = check(FeePlanBody, b);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      const saved = await api.put<FeePlanView>(`/fees/plans/${classId}`, b);
      setData(saved);
      setErrors({});
      toast.success(
        saved.status === "published" ? `${saved.class.name}'s plan saved. Families see the change now.` : `${saved.class.name}'s plan saved as a draft`,
      );
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const status = data.status;
  const others = data.classes.filter((k) => k.id !== data.class.id);

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow={
          <Link href="/fees/plans" className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> Fee plans
          </Link>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {data.class.name}
            <Badge tone={status === "published" ? "success" : status === "draft" ? "warning" : "neutral"} dot>
              {status === "published" ? "Published" : status === "draft" ? "Draft" : "Not set"}
            </Badge>
          </span>
        }
        description={`${data.session.name} · ${pluralize(data.students, "student")} · ${
          status === "published" && data.publishedAt
            ? `published ${formatDate(data.publishedAt)}${data.publishedByName ? ` by ${data.publishedByName}` : ""}`
            : status === "draft"
              ? "families don't see it until it is published"
              : "no plan yet"
        }`}
        actions={
          editable && (
            <>
              {dirty && (
                <Button variant="ghost" onClick={undo} disabled={busy}>
                  <Undo2 /> Undo
                </Button>
              )}
              <Button variant={status === "published" || !dirty ? "outline" : "default"} onClick={save} loading={busy} disabled={!dirty || !rows.length}>
                {status === "published" ? "Save changes" : "Save draft"}
              </Button>
              {status === "draft" && (
                <Button onClick={() => setConfirm("publish")} disabled={dirty}>
                  <Send /> Publish
                </Button>
              )}
              {status !== "none" && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More for this plan">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setCopying(true)} disabled={dirty || !others.length}>
                      <Copy /> Copy to other classes
                    </DropdownMenuItem>
                    {status === "published" && (
                      <DropdownMenuItem onSelect={() => setConfirm("unpublish")}>
                        <Undo2 /> Back to draft
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem tone="danger" onSelect={() => setConfirm("delete")}>
                      <Trash2 /> Delete plan
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )
        }
      />

      <div className="space-y-4">
        {status === "published" && editable && (
          <Note tone="info">This plan is published. Saved changes reach families at once, and what each student owes is worked out again.</Note>
        )}
        {status === "draft" && dirty === false && editable && (
          <Note tone="warning" title="Not published yet">
            Families and the counter see this plan once it is published. Check the amounts and due dates, then publish.
          </Note>
        )}
        {!heads.length && (
          <Note tone="warning" title="No fee heads yet">
            Add Tuition and the other heads on{" "}
            <Link href="/fees/heads" className="font-medium underline underline-offset-2">
              Heads &amp; concessions
            </Link>{" "}
            first.
          </Note>
        )}

        {rows.length === 0 && heads.length > 0 ? (
          <Card className="p-6 sm:p-8">
            <div className="mx-auto max-w-xl text-center">
              <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink">
                <CalendarRange className="size-5" />
              </span>
              <h2 className="text-lg font-semibold">How does {data.class.name} pay?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Pick a pattern to start. Each instalment falls due on the 10th; change the names, dates and amounts after.
              </p>
              {editable ? (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {TEMPLATES.map((t) => (
                    <Button key={t.key} variant="outline" onClick={() => startFrom(t)}>
                      {t.label}
                      <span className="text-xs text-muted-foreground">{t.count}</span>
                    </Button>
                  ))}
                  <Button variant="ghost" onClick={addRow}>
                    <Plus /> One at a time
                  </Button>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">The fee office hasn&apos;t set this plan yet.</p>
              )}
            </div>
          </Card>
        ) : rows.length > 0 ? (
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-collapse text-sm">
                <thead className="bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))]">
                  <tr className="border-b">
                    <th className="sticky left-0 z-10 bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))] px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Instalment
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Due on</th>
                    {heads.map((h) => (
                      <th key={h.id} className="min-w-32 px-3 py-2 text-right align-bottom">
                        <HeadHeader head={h} onFill={editable && rows.length > 1 ? () => fillDown(h.id) : undefined} />
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Total</th>
                    {editable && <th className="w-10" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, n) => (
                    <tr key={r.key} className="border-b last:border-0 hover:bg-muted/20">
                      <td className="sticky left-0 z-10 bg-card px-3 py-2">
                        <div className="flex items-center gap-2">
                          {r.locked && (
                            <Tooltip content="Money has come in against it, so it stays. Its amounts can still change.">
                              <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Has payments" />
                            </Tooltip>
                          )}
                          <Input
                            aria-label={`Instalment ${n + 1} name`}
                            value={r.name}
                            onChange={(e) => set(r.key, { name: e.target.value })}
                            maxLength={30}
                            disabled={!editable}
                            aria-invalid={Boolean(errors[`instalments.${n}.name`])}
                            className="h-9 min-w-36"
                          />
                        </div>
                        {errors[`instalments.${n}.name`] && <p className="mt-1 text-xs text-danger">{errors[`instalments.${n}.name`]}</p>}
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="date"
                          aria-label={`${r.name} due on`}
                          value={r.dueOn}
                          min={data.session.startsOn}
                          max={data.session.endsOn}
                          onChange={(e) => set(r.key, { dueOn: e.target.value })}
                          disabled={!editable}
                          className="h-9 w-40"
                        />
                      </td>
                      {heads.map((h) => (
                        <td key={h.id} className="px-3 py-2">
                          <div className="relative">
                            <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-muted-foreground">₹</span>
                            <input
                              aria-label={`${h.name} in ${r.name}`}
                              inputMode="numeric"
                              value={r.amounts[h.id] ?? ""}
                              onChange={(e) => setAmount(r.key, h.id, e.target.value)}
                              disabled={!editable}
                              placeholder="0"
                              className="h-9 w-full rounded-lg border border-input bg-card pl-6 pr-2.5 text-right text-sm tabular-nums outline-none transition placeholder:text-muted-foreground/40 focus-visible:border-primary-ink focus-visible:ring-4 focus-visible:ring-primary-ink/15 disabled:opacity-70"
                            />
                          </div>
                        </td>
                      ))}
                      <td className="px-4 py-2 text-right font-medium tabular-nums">{rupees(rowTotal(r))}</td>
                      {editable && (
                        <td className="pr-3">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Remove ${r.name}`}
                            disabled={r.locked}
                            onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                          >
                            <X />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))] font-medium">
                    <td className="sticky left-0 z-10 bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))] px-4 py-3" colSpan={2}>
                      Year
                    </td>
                    {heads.map((h) => (
                      <td key={h.id} className="px-3 py-3 text-right tabular-nums">
                        {rupees(colTotal(h.id))}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right tabular-nums">{rupees(grand)}</td>
                    {editable && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
            {editable && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
                <Button variant="ghost" size="sm" onClick={addRow} disabled={rows.length >= 24}>
                  <Plus /> Add instalment
                </Button>
                <p className="text-sm text-muted-foreground">
                  A student paying every head for everyone: <span className="font-semibold text-foreground tabular-nums">{rupees(everyone)}</span> a year
                </p>
              </div>
            )}
          </Card>
        ) : null}

        {(rows.length > 0 || data.note) && (
          <Card className="p-4">
            <Field label="Note for families" hint="Shown with the dues in the app, e.g. how to pay by cheque.">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} disabled={!editable} className="min-h-16" />
            </Field>
          </Card>
        )}

        {(errors._ || errors.instalments) && <Note tone="danger">{errors._ ?? errors.instalments}</Note>}
      </div>

      <ConfirmDialog
        open={confirm === "publish"}
        onOpenChange={(v) => !v && setConfirm(null)}
        tone="default"
        title={`Publish ${data.class.name}'s plan?`}
        description={`The families of ${pluralize(data.students, "student")} see what they owe in the app, the counter can take the fees, and reminders follow the fee settings.`}
        confirmLabel="Publish"
        onConfirm={async () => {
          setData(await api.post<FeePlanView>(`/fees/plans/${classId}/publish`));
          toast.success(`${data.class.name}'s plan is published`);
        }}
      />
      <ConfirmDialog
        open={confirm === "unpublish"}
        onOpenChange={(v) => !v && setConfirm(null)}
        tone="default"
        title="Take the plan back to draft?"
        description="Families stop seeing these dues until it is published again. Not possible once money has come in against it."
        confirmLabel="Back to draft"
        onConfirm={async () => {
          setData(await api.post<FeePlanView>(`/fees/plans/${classId}/unpublish`));
          toast.success("The plan is a draft again");
        }}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(v) => !v && setConfirm(null)}
        title={`Delete ${data.class.name}'s plan?`}
        description="Its instalments and amounts go. Not possible once money has come in against it."
        confirmLabel="Delete plan"
        onConfirm={async () => {
          setData(await api.delete<FeePlanView>(`/fees/plans/${classId}`));
          toast.success("Plan deleted");
        }}
      />
      <CopyDialog
        open={copying}
        onOpenChange={setCopying}
        from={data}
        onCopied={(names) => toast.success(`Copied to ${names} as ${names.includes(",") ? "drafts" : "a draft"}`)}
      />
    </div>
  );
}

function HeadHeader({ head, onFill }: { head: FeeHeadView; onFill?: () => void }) {
  return (
    <div className="flex items-end justify-end gap-1">
      <div className="min-w-0 text-right">
        <div className="truncate text-xs font-semibold uppercase tracking-wide text-foreground/80">{head.name}</div>
        <div className="truncate text-[11px] font-normal normal-case text-muted-foreground">
          {head.archived ? "Archived" : head.applies === "all" ? "Everyone" : FEE_HEAD_APPLIES_LABEL[head.applies]}
        </div>
      </div>
      {onFill && (
        <Tooltip content={`Same ${head.name} in every instalment`}>
          <button
            type="button"
            onClick={onFill}
            aria-label={`Same ${head.name} in every instalment`}
            className="mb-0.5 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <ArrowDownToLine className="size-3.5" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

function CopyDialog({
  open,
  onOpenChange,
  from,
  onCopied,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  from: FeePlanView;
  onCopied: (names: string) => void;
}) {
  const [picked, setPicked] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicked([]);
      setError(null);
    }
  }
  const others = from.classes.filter((k) => k.id !== from.class.id);
  const copy = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/fees/plans/${from.class.id}/copy`, { classIds: picked });
      onCopied(
        others
          .filter((k) => picked.includes(k.id))
          .map((k) => k.name)
          .join(", "),
      );
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Copy {from.class.name}&apos;s plan</DialogTitle>
          <DialogDescription>The instalments, due dates and amounts go to each class as a draft, to check and publish there.</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {others.map((k) => {
            const locked = k.status === "published";
            return (
              <label key={k.id} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-muted/50", locked && "cursor-not-allowed opacity-60")}>
                <Checkbox
                  checked={picked.includes(k.id)}
                  disabled={locked}
                  onCheckedChange={(v) => setPicked((p) => (v ? [...p, k.id] : p.filter((x) => x !== k.id)))}
                />
                <span className="flex-1 text-sm font-medium">{k.name}</span>
                <span className="text-xs text-muted-foreground">{locked ? "Published" : k.status === "draft" ? "Replaces its draft" : "No plan"}</span>
              </label>
            );
          })}
        </div>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void copy()} loading={busy} disabled={!picked.length}>
            <Copy /> Copy to {picked.length ? pluralize(picked.length, "class", "classes") : "classes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
