"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, CheckCircle2, ChevronDown, CreditCard, FileText, Landmark, Printer, QrCode, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DueBadge, inr, Money } from "@/components/fees/bits";
import { collectAction } from "@/server/modules/fees/actions";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Line = { headId: string; head: string; amount: number; concession: number; payable: number; paid: number };
type Inst = {
  id: string;
  name: string;
  dueDate: string;
  status: "paid" | "due" | "overdue";
  payable: number;
  paid: number;
  balance: number;
  advance: number;
  fine: { amount: number; paid: number; waived: number; owed: number; days: number };
  lines: Line[];
};

const MODES = [
  { key: "cash", label: "Cash", icon: Banknote },
  { key: "upi", label: "UPI", icon: QrCode },
  { key: "cheque", label: "Cheque", icon: FileText },
  { key: "card", label: "Card", icon: CreditCard },
  { key: "bank", label: "Bank", icon: Landmark },
] as const;
type Mode = (typeof MODES)[number]["key"];

const REF_LABEL: Record<Mode, string> = { cash: "", upi: "UPI reference (optional)", cheque: "Cheque number and bank", card: "Card slip number (optional)", bank: "Transfer reference / UTR (optional)" };

/**
 * The counter on a student's fee page: tick the instalments being paid (whatever is due is
 * ticked already), check the amount, pick how it was paid, and the receipt is ready.
 */
export function CollectPanel({
  studentId,
  sessionId,
  firstName,
  today,
  canCollect,
  canWaive,
  fineRule,
  instalments,
}: {
  studentId: string;
  sessionId: string;
  firstName: string;
  today: string;
  canCollect: boolean;
  canWaive: boolean;
  fineRule: string | null;
  instalments: Inst[];
}) {
  const router = useRouter();
  const open = instalments.filter((i) => i.status !== "paid");
  // what is due now is ticked; if nothing is due yet, the next instalment
  const initial = open.filter((i) => i.status === "overdue" || i.dueDate <= today);
  const [picked, setPicked] = React.useState<Set<string>>(new Set((initial.length ? initial : open.slice(0, 1)).map((i) => i.id)));
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [waive, setWaive] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const chosen = open.filter((i) => picked.has(i.id));
  const fine = chosen.reduce((s, i) => s + i.fine.owed, 0);
  const owed = chosen.reduce((s, i) => s + i.balance, 0) + (waive ? 0 : fine);
  const [typed, setAmount] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  // the amount follows the ticks until the office types its own
  const amount = touched ? typed : owed ? String(owed) : "";
  const [mode, setMode] = React.useState<Mode>("cash");
  const [reference, setReference] = React.useState("");
  const [paidOn, setPaidOn] = React.useState(today);
  const [note, setNote] = React.useState("");
  const [pending, start] = React.useTransition();
  const [done, setDone] = React.useState<{ id: string; receiptNo: string; amount: number } | null>(null);

  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const n = Number(amount);
  const valid = chosen.length > 0 && Number.isInteger(n) && n > 0 && n <= owed && (mode !== "cheque" || reference.trim().length > 0) && (!waive || reason.trim().length >= 3);

  const submit = () =>
    start(async () => {
      const res = await collectAction({
        studentId,
        sessionId,
        instalmentIds: chosen.map((i) => i.id),
        amount: n,
        mode,
        reference: reference.trim() || null,
        paidOn,
        note: note.trim() || null,
        waiveFine: waive && fine > 0 ? { reason: reason.trim() } : null,
      });
      if (!res.ok) return void toast.error(res.error.message);
      setDone(res.data);
      setTouched(false);
      setReference("");
      setNote("");
      setWaive(false);
      setReason("");
      router.refresh();
    });

  return (
    <Card className="overflow-hidden" data-testid="collect-panel">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <div>
          <h2 className="font-semibold">Instalments</h2>
          <p className="text-xs text-muted-foreground">{fineRule ? `Late fine: ${fineRule}` : "No late fine"}</p>
        </div>
      </div>
      <ul className="divide-y">
        {instalments.map((i) => {
          const isOpen = i.status !== "paid";
          const on = picked.has(i.id);
          const ex = expanded.has(i.id);
          return (
            <li key={i.id} className={cn("transition", on && "bg-primary/[0.035]")}>
              <div className="flex items-center gap-3 px-5 py-3.5">
                {canCollect && (
                  <Checkbox checked={on} disabled={!isOpen} onCheckedChange={(v) => toggle(i.id, v === true)} aria-label={`Pay ${i.name}`} data-testid={`pick-${i.name}`} />
                )}
                <button type="button" onClick={() => setExpanded((s) => new Set(s.has(i.id) ? [...s].filter((x) => x !== i.id) : [...s, i.id]))} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      {i.name} <DueBadge status={i.status} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Due {fmtDate(i.dueDate, "medium")}
                      {i.paid > 0 && i.balance > 0 && ` · ${inr(i.paid)} paid`}
                      {i.advance > 0 && ` · ${inr(i.advance)} paid ahead`}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money value={isOpen ? i.balance : i.payable} className={cn("block font-semibold", !isOpen && "text-muted-foreground")} />
                    {i.fine.owed > 0 && <span className="text-xs font-medium text-danger">+ {inr(i.fine.owed)} fine</span>}
                    {i.fine.waived > 0 && i.fine.owed === 0 && <span className="text-xs text-muted-foreground">fine waived</span>}
                  </div>
                  <ChevronDown className={cn("size-4 text-muted-foreground transition", ex && "rotate-180")} />
                </button>
              </div>
              {ex && (
                <div className="px-5 pb-4">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground">
                        <th className="py-1 text-left font-medium">Head</th>
                        <th className="py-1 text-right font-medium">Fee</th>
                        <th className="py-1 text-right font-medium">Concession</th>
                        <th className="py-1 text-right font-medium">Paid</th>
                        <th className="py-1 text-right font-medium">Left</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dashed">
                      {i.lines.map((l) => (
                        <tr key={l.headId}>
                          <td className="py-1.5">{l.head}</td>
                          <td className="py-1.5 text-right"><Money value={l.amount} muted /></td>
                          <td className="py-1.5 text-right text-success">{l.concession ? `- ${inr(l.concession)}` : <span className="text-muted-foreground/60">-</span>}</td>
                          <td className="py-1.5 text-right"><Money value={l.paid} muted /></td>
                          <td className="py-1.5 text-right font-medium"><Money value={Math.max(0, l.payable - l.paid)} muted /></td>
                        </tr>
                      ))}
                      {(i.fine.amount > 0 || i.fine.paid > 0) && (
                        <tr className="text-danger">
                          <td className="py-1.5">Late fine{i.fine.days ? ` (${i.fine.days} days)` : ""}</td>
                          <td className="py-1.5 text-right">{inr(i.fine.amount)}</td>
                          <td className="py-1.5 text-right">{i.fine.waived ? `- ${inr(i.fine.waived)}` : "-"}</td>
                          <td className="py-1.5 text-right">{inr(i.fine.paid)}</td>
                          <td className="py-1.5 text-right font-medium">{inr(i.fine.owed)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {canCollect && open.length > 0 && (
        <div className="space-y-4 border-t bg-muted/30 p-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
            <Field label="Amount received" hint={chosen.length ? `Due for ${chosen.map((i) => i.name).join(", ")}: ${inr(owed)}` : "Tick what is being paid"}>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
                <Input
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => {
                    setTouched(true);
                    setAmount(e.target.value.replace(/[^\d]/g, ""));
                  }}
                  className="h-12 pl-7 text-lg font-semibold tabular-nums"
                  aria-invalid={n > owed || undefined}
                  data-testid="collect-amount"
                />
              </div>
            </Field>
            <Field label="Date received">
              <Input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} className="h-12" />
            </Field>
          </div>
          {n > owed && <p className="-mt-2 text-sm text-danger">That is more than is due for the ticked instalments. Tick the next one to take an advance.</p>}
          <div>
            <p className="mb-2 text-[13px] font-medium">Paid by</p>
            <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Paid by">
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.key}
                  onClick={() => setMode(m.key)}
                  className={cn("flex flex-col items-center gap-1 rounded-xl border bg-card px-2 py-2.5 text-xs font-medium transition hover:border-primary/40", mode === m.key && "border-primary bg-primary/5 text-primary ring-2 ring-primary/15")}
                >
                  <m.icon className="size-5" />
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          {mode !== "cash" && (
            <Field label={REF_LABEL[mode]}>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder={mode === "cheque" ? "e.g. 004512, SBI" : ""} />
            </Field>
          )}
          <Field label="Note on the receipt (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Paid by grandfather" />
          </Field>
          {canWaive && fine > 0 && (
            <div className="rounded-xl border bg-card p-3">
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-sm font-medium">Waive the late fine ({inr(fine)})</span>
                  <span className="block text-xs text-muted-foreground">Recorded with your name and the reason.</span>
                </span>
                <Switch checked={waive} onCheckedChange={setWaive} />
              </label>
              {waive && <Input className="mt-3" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Why, e.g. parent was in hospital" autoFocus />}
            </div>
          )}
          <Button size="lg" className="h-12 w-full text-base" disabled={!valid} loading={pending} onClick={submit} data-testid="collect-submit">
            Receive {n > 0 ? inr(n) : ""}
          </Button>
        </div>
      )}
      {open.length === 0 && (
        <div className="flex items-center gap-3 border-t bg-success-soft/50 px-5 py-4 text-sm font-medium text-success">
          <CheckCircle2 className="size-5" /> {firstName}&apos;s fees for this session are all paid.
        </div>
      )}
      {!canCollect && open.length > 0 && (
        <div className="flex items-center gap-2 border-t px-5 py-3 text-xs text-muted-foreground">
          <Timer className="size-3.5" /> Collecting fees needs the &ldquo;Collect fees&rdquo; permission.
        </div>
      )}

      <Dialog open={!!done} onOpenChange={(v) => !v && setDone(null)}>
        <DialogContent className="max-w-sm text-center">
          <DialogHeader className="items-center">
            <span className="mx-auto mb-2 flex size-14 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="size-7" />
            </span>
            <DialogTitle>{done ? `${inr(done.amount)} received` : ""}</DialogTitle>
            <DialogDescription>
              Receipt <span className="font-semibold text-foreground" data-testid="receipt-no">{done?.receiptNo}</span>. {firstName}&apos;s parents have been sent a copy in the app.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:justify-center">
            <Button variant="outline" onClick={() => setDone(null)}>
              Done
            </Button>
            {done && (
              <Button asChild>
                <a href={`/admin/fees/receipts/${done.id}/pdf`} target="_blank" rel="noreferrer">
                  <Printer /> Print receipt
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

