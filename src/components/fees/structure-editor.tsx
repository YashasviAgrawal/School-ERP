"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, Copy, Eye, EyeOff, Lock, MoveRight, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/misc";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { APPLIES_SHORT, inr } from "@/components/fees/bits";
import { copyStructureAction, publishStructureAction, saveStructureAction } from "@/server/modules/fees/actions";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Inst = { key: string; id: string | null; name: string; dueDate: string };
type Head = { id: string; name: string; applies: string; archived: boolean };

const PLANS = [
  { key: "monthly", label: "Monthly", every: 1 },
  { key: "quarterly", label: "Quarterly", every: 3 },
  { key: "half", label: "Half-yearly", every: 6 },
  { key: "yearly", label: "Once a year", every: 12 },
] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Instalments for a plan: due on `day` of the first month of each period inside the session. */
function planInstalments(every: number, day: number, start: string, end: string): Omit<Inst, "key" | "id">[] {
  const out: Omit<Inst, "key" | "id">[] = [];
  let y = Number(start.slice(0, 4));
  let m = Number(start.slice(5, 7)) - 1;
  for (let n = 0; n < 24; n++) {
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    let due = `${y}-${String(m + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
    if (due < start) due = start;
    if (due > end) break;
    const name = every === 12 ? "Annual fee" : every === 1 ? MONTHS[m] : every === 3 ? `Quarter ${n + 1}` : `Term ${n + 1}`;
    out.push({ name, dueDate: due });
    m += every;
    y += Math.floor(m / 12);
    m %= 12;
  }
  // a monthly plan longer than a year repeats month names: add the year
  if (every === 1 && new Set(out.map((o) => o.name)).size < out.length) for (const o of out) o.name = `${o.name} ${o.dueDate.slice(0, 4)}`;
  return out;
}

export function StructureEditor({
  sessionId,
  session,
  klass,
  status,
  publishedBefore,
  editable,
  initial,
  heads,
  paid,
  note: initialNote,
  others,
}: {
  sessionId: string;
  session: { name: string; startDate: string; endDate: string };
  klass: { id: string; name: string };
  status: "draft" | "published" | null;
  publishedBefore: boolean;
  editable: boolean;
  initial: { instalments: { id: string; name: string; dueDate: string }[]; amounts: { instalmentId: string; headId: string; amount: number }[] };
  heads: Head[];
  paid: Record<string, number>;
  note: string | null;
  others: { classId: string; className: string; status: "draft" | "published" | null }[];
}) {
  const router = useRouter();
  const counter = React.useRef(0);
  const fresh = () => `n${++counter.current}`;
  const start = React.useMemo(
    () => ({
      insts: initial.instalments.map((i) => ({ key: i.id, id: i.id, name: i.name, dueDate: i.dueDate })),
      cells: Object.fromEntries(initial.amounts.map((a) => [`${a.instalmentId}:${a.headId}`, String(a.amount)])) as Record<string, string>,
    }),
    [initial],
  );
  const [insts, setInsts] = React.useState<Inst[]>(start.insts);
  const [cells, setCells] = React.useState<Record<string, string>>(start.cells);
  const [note, setNote] = React.useState(initialNote ?? "");
  const [dirty, setDirty] = React.useState(false);
  const [pending, run] = React.useTransition();
  const [planOpen, setPlanOpen] = React.useState(false);
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [unpublish, setUnpublish] = React.useState(false);

  // after a save the server's copy comes back: take it (new instalments now have ids)
  const [seen, setSeen] = React.useState(start);
  if (seen !== start) {
    setSeen(start);
    setInsts(start.insts);
    setCells(start.cells);
    setDirty(false);
  }
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const touch = () => setDirty(true);
  const val = (key: string, headId: string) => Number(cells[`${key}:${headId}`] || 0) || 0;
  const setCell = (key: string, headId: string, v: string) => {
    setCells((c) => ({ ...c, [`${key}:${headId}`]: v.replace(/[^\d]/g, "").slice(0, 8) }));
    touch();
  };
  const fillAcross = (headId: string) => {
    const first = insts.find((i) => val(i.key, headId) > 0);
    if (!first) return;
    const v = cells[`${first.key}:${headId}`];
    setCells((c) => ({ ...c, ...Object.fromEntries(insts.map((i) => [`${i.key}:${headId}`, v])) }));
    touch();
  };
  const colTotal = (key: string) => heads.reduce((t, h) => t + val(key, h.id), 0);
  const rowTotal = (headId: string) => insts.reduce((t, i) => t + val(i.key, headId), 0);
  const yearAll = heads.filter((h) => h.applies === "all").reduce((t, h) => t + rowTotal(h.id), 0);
  const paidIn = (inst: Inst) => !!inst.id && Object.keys(paid).some((k) => k.startsWith(`${inst.id}:`));

  const addInstalment = () => {
    const last = insts.at(-1)?.dueDate;
    let due = session.startDate;
    if (last) {
      const d = new Date(`${last}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      due = d.toISOString().slice(0, 10);
      if (due > session.endDate) due = session.endDate;
    }
    setInsts((xs) => [...xs, { key: fresh(), id: null, name: `Instalment ${xs.length + 1}`, dueDate: due }]);
    touch();
  };
  const removeInstalment = (key: string) => {
    setInsts((xs) => xs.filter((x) => x.key !== key));
    touch();
  };
  const applyPlan = (every: number, day: number) => {
    const plan = planInstalments(every, day, session.startDate, session.endDate);
    // carry each head's per-instalment amount from the first column, scaled to the new period length
    const oldEvery = insts.length ? 12 / insts.length : every;
    const next = plan.map((p) => ({ ...p, key: fresh(), id: null as string | null }));
    const nextCells: Record<string, string> = {};
    for (const h of heads) {
      const perPeriod = insts.length ? val(insts[0].key, h.id) : 0;
      if (!perPeriod || h.applies === "new_admissions") continue;
      const each = Math.round((perPeriod / oldEvery) * every);
      for (const i of next) nextCells[`${i.key}:${h.id}`] = String(each);
    }
    // admission is charged once, in the first instalment
    for (const h of heads.filter((x) => x.applies === "new_admissions")) {
      const once = rowTotal(h.id);
      if (once && next[0]) nextCells[`${next[0].key}:${h.id}`] = String(once);
    }
    setInsts(next);
    setCells(nextCells);
    setPlanOpen(false);
    touch();
  };

  const payload = () => ({
    instalments: insts.map((i) => ({ id: i.id, key: i.key, name: i.name, dueDate: i.dueDate })),
    amounts: insts.flatMap((i) => heads.map((h) => ({ key: i.key, headId: h.id, amount: val(i.key, h.id) })).filter((x) => x.amount > 0)),
    note: note.trim() || null,
  });
  const save = (then?: () => Promise<void>) =>
    run(async () => {
      const res = await saveStructureAction(sessionId, klass.id, payload());
      if (!res.ok) return void toast.error(res.error.message);
      setDirty(false);
      if (then) await then();
      else toast.success(status === "published" ? "Saved. Parents see the new amounts now." : "Draft saved");
      router.refresh();
    });
  const publish = () =>
    save(async () => {
      const res = await publishStructureAction(sessionId, klass.id, true);
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(`${klass.name} fees published`, { description: res.data.told ? `${res.data.told} parent${res.data.told === 1 ? " was" : "s were"} told in the app.` : publishedBefore ? "Parents see them again." : undefined });
    });

  const blank = !insts.length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {status === "published" ? <Badge tone="success" dot>Published</Badge> : status === "draft" ? <Badge tone="warning" dot>Draft: parents can&apos;t see it</Badge> : <Badge>Not started</Badge>}
          <span>
            {session.name}: {fmtDate(session.startDate, "medium")} to {fmtDate(session.endDate, "medium")}
          </span>
          {!editable && (
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3.5" /> View only
            </span>
          )}
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setPlanOpen(true)}>
              <Wand2 /> {blank ? "Start from a plan" : "Re-plan"}
            </Button>
            {status && (
              <Button variant="outline" size="sm" onClick={() => setCopyOpen(true)} disabled={dirty || !others.length}>
                <Copy /> Copy to classes
              </Button>
            )}
            {status === "published" && (
              <Button variant="outline" size="sm" onClick={() => setUnpublish(true)} disabled={pending}>
                <EyeOff /> Back to draft
              </Button>
            )}
            {status !== "published" && (
              <Button size="sm" variant="outline" onClick={publish} disabled={pending || blank} data-testid="publish">
                <Eye /> {dirty ? "Save and publish" : "Publish"}
              </Button>
            )}
            <Button size="sm" onClick={() => save()} loading={pending} disabled={!dirty || blank} data-testid="save-structure">
              <Save /> Save
            </Button>
          </div>
        )}
      </div>

      {blank ? (
        <Card className="flex flex-col items-center gap-3 p-10 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <CalendarPlus className="size-6" />
          </span>
          <div>
            <h2 className="font-semibold">No instalments yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Pick how often fees are paid and we will lay out the instalments for {session.name}. You can rename them, change dates and fill in amounts after.</p>
          </div>
          {editable && (
            <div className="flex gap-2">
              <Button onClick={() => setPlanOpen(true)}>
                <Wand2 /> Start from a plan
              </Button>
              <Button variant="outline" onClick={addInstalment}>
                <Plus /> Add one instalment
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm" data-testid="structure-grid">
              <thead>
                <tr className="border-b bg-muted/40 align-top">
                  <th className="sticky left-0 z-10 min-w-48 bg-muted/40 px-4 py-3 text-left font-medium text-muted-foreground backdrop-blur">Fee</th>
                  {insts.map((i, n) => (
                    <th key={i.key} className="min-w-36 px-2 py-2 text-left font-normal">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1">
                          <Input value={i.name} disabled={!editable} aria-label={`Name of instalment ${n + 1}`} className="h-8 px-2 font-medium" maxLength={40} onChange={(e) => (setInsts((xs) => xs.map((x) => (x.key === i.key ? { ...x, name: e.target.value } : x))), touch())} />
                          {editable &&
                            (paidIn(i) ? (
                              <Tooltip content="Students have paid this one, so it stays. You can still rename it or move its date.">
                                <span className="grid size-7 shrink-0 place-items-center text-muted-foreground/60">
                                  <Lock className="size-3.5" />
                                </span>
                              </Tooltip>
                            ) : (
                              <button type="button" onClick={() => removeInstalment(i.key)} aria-label={`Remove ${i.name}`} className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-danger/10 hover:text-danger">
                                <Trash2 className="size-3.5" />
                              </button>
                            ))}
                        </div>
                        <Input type="date" value={i.dueDate} min={session.startDate} max={session.endDate} disabled={!editable} aria-label={`Due date of ${i.name}`} className="h-8 px-2 text-xs" onChange={(e) => (setInsts((xs) => xs.map((x) => (x.key === i.key ? { ...x, dueDate: e.target.value } : x))), touch())} />
                      </div>
                    </th>
                  ))}
                  <th className="min-w-28 px-4 py-3 text-right font-medium text-muted-foreground">Year</th>
                  {editable && (
                    <th className="px-2 py-2">
                      <Tooltip content="Add an instalment">
                        <Button variant="ghost" size="icon" onClick={addInstalment} aria-label="Add an instalment" disabled={insts.length >= 24}>
                          <Plus />
                        </Button>
                      </Tooltip>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {heads.map((h) => (
                  <tr key={h.id} className="group border-b last:border-0 hover:bg-muted/20">
                    <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-2 text-left font-normal group-hover:bg-muted/20">
                      <span className="block font-medium">{h.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {APPLIES_SHORT[h.applies]}
                        {h.archived && " · retired"}
                      </span>
                    </th>
                    {insts.map((i) => {
                      const floor = i.id ? paid[`${i.id}:${h.id}`] : undefined;
                      const low = floor !== undefined && h.applies !== "opted" && val(i.key, h.id) < floor;
                      return (
                        <td key={i.key} className="px-2 py-1.5">
                          <div className="relative">
                            <span className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-xs text-muted-foreground">₹</span>
                            <Input
                              inputMode="numeric"
                              value={cells[`${i.key}:${h.id}`] ?? ""}
                              placeholder="0"
                              disabled={!editable}
                              aria-label={`${h.name}, ${i.name}`}
                              aria-invalid={low || undefined}
                              className={cn("h-9 pl-6 text-right tabular-nums", low && "border-danger")}
                              onChange={(e) => setCell(i.key, h.id, e.target.value)}
                            />
                          </div>
                          {low && <p className="mt-0.5 text-[11px] text-danger">At least {inr(floor!)}: already paid</p>}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{inr(rowTotal(h.id))}</td>
                    {editable && (
                      <td className="px-2">
                        {insts.length > 1 && rowTotal(h.id) > 0 && (
                          <Tooltip content="Same amount in every instalment">
                            <Button variant="ghost" size="icon" onClick={() => fillAcross(h.id)} aria-label={`Fill ${h.name} across`} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                              <MoveRight />
                            </Button>
                          </Tooltip>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/40 font-semibold">
                  <th scope="row" className="sticky left-0 z-10 bg-muted/40 px-4 py-3 text-left backdrop-blur">Total per instalment</th>
                  {insts.map((i) => (
                    <td key={i.key} className="px-3 py-3 text-right tabular-nums">
                      {inr(colTotal(i.key))}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right tabular-nums">{inr(insts.reduce((t, i) => t + colTotal(i.key), 0))}</td>
                  {editable && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      {!blank && (
        <div className="grid gap-4 md:grid-cols-[1fr_20rem]">
          <Card className="p-5">
            <label className="text-sm font-medium" htmlFor="structure-note">
              Note for the office
            </label>
            <Textarea id="structure-note" value={note} disabled={!editable} rows={2} maxLength={500} className="mt-2" placeholder="For example: as approved by the managing committee on 12 March" onChange={(e) => (setNote(e.target.value), touch())} />
          </Card>
          <Card className="p-5 text-sm">
            <p className="text-muted-foreground">A returning student pays</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{inr(yearAll)}</p>
            <p className="mt-1 text-xs text-muted-foreground">in the year, before concessions. New admissions and added fees (like transport) come on top, for the students they apply to.</p>
          </Card>
        </div>
      )}

      <PlanDialog open={planOpen} onOpenChange={setPlanOpen} replacing={!blank} onApply={applyPlan} />
      <CopyDialog open={copyOpen} onOpenChange={setCopyOpen} sessionId={sessionId} from={klass} others={others} />
      <ConfirmDialog
        open={unpublish}
        onOpenChange={setUnpublish}
        title={`Take ${klass.name} fees back to draft?`}
        description="Parents stop seeing these fees until you publish again. This only works while nobody has paid against them."
        confirmLabel="Back to draft"
        onConfirm={async () => {
          const res = await publishStructureAction(sessionId, klass.id, false);
          if (res.ok) {
            toast.success("Back to draft");
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}

function PlanDialog({ open, onOpenChange, replacing, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; replacing: boolean; onApply: (every: number, day: number) => void }) {
  const [plan, setPlan] = React.useState<(typeof PLANS)[number]["key"]>("quarterly");
  const [day, setDay] = React.useState("10");
  const every = PLANS.find((p) => p.key === plan)!.every;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>How often are fees paid?</DialogTitle>
          <DialogDescription>{replacing ? "This lays out new instalments in place of the ones on the grid. Amounts are carried over, spread to the new period." : "We lay out the instalments across the session. Change anything after."}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plan">
          {PLANS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={plan === p.key}
              onClick={() => setPlan(p.key)}
              className={cn("rounded-xl border p-3 text-left transition hover:border-primary/50", plan === p.key && "border-primary bg-primary/5 ring-1 ring-primary")}
            >
              <span className="block font-medium">{p.label}</span>
              <span className="text-xs text-muted-foreground">{12 / p.every} instalment{p.every === 12 ? "" : "s"}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Due on day</span>
          <Select value={day} onChange={(e) => setDay(e.target.value)} className="w-24" aria-label="Due on day of the month">
            {Array.from({ length: 28 }, (_, n) => (
              <option key={n + 1} value={n + 1}>
                {n + 1}
              </option>
            ))}
          </Select>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => onApply(every, Number(day))}>
            <Wand2 /> {replacing ? "Replace instalments" : "Lay them out"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CopyDialog({ open, onOpenChange, sessionId, from, others }: { open: boolean; onOpenChange: (o: boolean) => void; sessionId: string; from: { id: string; name: string }; others: { classId: string; className: string; status: "draft" | "published" | null }[] }) {
  const router = useRouter();
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [pending, run] = React.useTransition();
  const open_ = others.filter((o) => o.status !== "published");
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? (p.delete(id), new Set(p)) : new Set(p.add(id))));
  const go = () =>
    run(async () => {
      const res = await copyStructureAction(sessionId, from.id, [...picked]);
      if (!res.ok) return void toast.error(res.error.message);
      const { copied, skipped } = res.data;
      toast.success(copied.length ? `Copied to ${copied.join(", ")}` : "Nothing copied", { description: skipped.length ? `Left alone (published or paid): ${skipped.join(", ")}` : copied.length ? "They are drafts: check them, then publish." : undefined });
      setPicked(new Set());
      onOpenChange(false);
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Copy {from.name} fees to</DialogTitle>
          <DialogDescription>Instalments, dates and amounts are copied as a draft, replacing what is there. Published classes are left alone.</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {others.map((o) => (
            <label key={o.classId} className={cn("flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted", o.status === "published" && "opacity-50")}>
              <Checkbox checked={picked.has(o.classId)} disabled={o.status === "published"} onCheckedChange={() => toggle(o.classId)} />
              <span className="flex-1 text-sm font-medium">{o.className}</span>
              <span className="text-xs text-muted-foreground">{o.status === "published" ? "Published" : o.status === "draft" ? "Draft, will be replaced" : "Not started"}</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => setPicked(new Set(open_.map((o) => o.classId)))} className="mr-auto">
            Pick all open
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={go} loading={pending} disabled={!picked.size}>
            <Copy /> Copy to {picked.size || ""} class{picked.size === 1 ? "" : "es"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
