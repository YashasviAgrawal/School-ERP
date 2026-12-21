"use client";
import * as React from "react";
import { CircleCheck, FileDown, Wallet } from "lucide-react";
import {
  COUNTER_MODES,
  CollectBody,
  PAYMENT_MODE_LABEL,
  allocate,
  fineFor,
  rupees,
  rupeesInWords,
  type FeeReceiptView,
  type StudentDues,
  type StudentFees,
} from "@erp/contracts";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, cn } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { Note } from "../bits";
import { shortDay } from "../attendance/shared";
import { DueBadge, RupeeInput, parseRupees } from "./shared";
import { openReceiptPdf } from "./receipt";

type Mode = (typeof COUNTER_MODES)[number];

const REFERENCE: Record<Mode, { label: string; placeholder: string } | null> = {
  cash: null,
  upi: { label: "UPI reference", placeholder: "12-digit UTR, optional" },
  card: { label: "Card approval code", placeholder: "Optional" },
  cheque: { label: "Cheque number and bank", placeholder: "004512, SBI" },
  bank: { label: "Transfer reference", placeholder: "UTR, optional" },
};

/**
 * The dues as they stand on the payment date: a fine keeps growing until an
 * instalment is paid off, so money that came in earlier owes less of it.
 */
function duesOn(fees: StudentFees, paidOn: string): StudentDues {
  return {
    ...fees.dues,
    instalments: fees.dues.instalments.map((d) => {
      if (d.balance <= 0 || paidOn === fees.today) return d;
      const amount = fineFor(fees.lateFine, d.dueOn, paidOn).amount;
      return { ...d, fine: { ...d.fine, amount, owed: Math.max(0, amount - d.fine.paid - d.fine.waived) } };
    }),
  };
}

export function CollectDialog({
  fees,
  open,
  onOpenChange,
  onCollected,
}: {
  fees: StudentFees;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCollected: (r: FeeReceiptView) => void;
}) {
  const [paidOn, setPaidOn] = React.useState(fees.today);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [amount, setAmount] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>("cash");
  const [reference, setReference] = React.useState("");
  const [note, setNote] = React.useState("");
  const [waive, setWaive] = React.useState(false);
  const [waiveReason, setWaiveReason] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<FeeReceiptView | null>(null);

  const owing = fees.dues.instalments.filter((d) => d.balance > 0 || d.fine.owed > 0);

  // a fresh form each time it opens: what has fallen due is ticked
  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const due = owing.filter((d) => d.dueOn <= fees.today).map((d) => d.id);
      setPicked(due.length ? due : owing.slice(0, 1).map((d) => d.id));
      setPaidOn(fees.today);
      setAmount("");
      setTouched(false);
      setMode("cash");
      setReference("");
      setNote("");
      setWaive(false);
      setWaiveReason("");
      setErrors({});
      setDone(null);
    }
  }

  const dues = duesOn(fees, paidOn);
  const chosen = dues.instalments.filter((d) => picked.includes(d.id));
  const fine = chosen.reduce((s, d) => s + d.fine.owed, 0);
  const skip = new Set(waive ? chosen.map((d) => d.id) : []);
  const total = chosen.reduce((s, d) => s + d.balance + (skip.has(d.id) ? 0 : d.fine.owed), 0);
  const typed = parseRupees(amount);
  const value = touched ? typed : total;
  const { lines } = allocate(dues, picked, value && !Number.isNaN(value) ? value : 0, skip);
  const part = value !== null && !Number.isNaN(value) && value > 0 && value < total;

  const toggle = (id: string, on: boolean) => {
    setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
    setTouched(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = {
      studentId: fees.student.id,
      instalmentIds: picked,
      amount: value ?? NaN,
      mode,
      reference: reference.trim() || null,
      paidOn,
      note: note.trim() || null,
      waiveFine: waive && fine > 0 ? { reason: waiveReason } : null,
    };
    if (value === null || Number.isNaN(value)) return setErrors({ amount: "Enter the amount received, in whole rupees." });
    if (value > total) return setErrors({ amount: `That is more than the ${rupees(total)} due for what is ticked.` });
    const c = check(CollectBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      const r = await api.post<FeeReceiptView>("/fees/receipts", body);
      setDone(r);
      onCollected(r);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  // what the money pays for, in the receipt's words
  const byInstalment = new Map<string, { label: string; amount: number }[]>();
  for (const l of lines) {
    const d = dues.instalments.find((x) => x.id === l.instalmentId)!;
    const label = l.headId ? (d.lines.find((x) => x.headId === l.headId)?.head ?? "Fee") : "Late fine";
    byInstalment.set(d.name, [...(byInstalment.get(d.name) ?? []), { label, amount: l.amount }]);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {done ? (
          <div className="space-y-5 py-2 text-center">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-success-soft text-success">
              <CircleCheck className="size-7" />
            </span>
            <DialogHeader className="items-center text-center sm:text-center">
              <DialogTitle className="text-xl">{rupees(done.amount)} received</DialogTitle>
              <DialogDescription>
                Receipt <span className="font-mono font-medium text-foreground">{done.number}</span> for {done.student.name}, by{" "}
                {PAYMENT_MODE_LABEL[done.mode].toLowerCase()}. The family gets it in the app.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              <Button onClick={() => void openReceiptPdf(done.id)}>
                <FileDown /> Print receipt
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <DialogHeader>
              <DialogTitle>Collect fee</DialogTitle>
              <DialogDescription>
                {fees.student.name} · {fees.student.admissionNo}
                {fees.student.section ? ` · ${fees.student.section}` : ""}
              </DialogDescription>
            </DialogHeader>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-[13px] font-medium">Paying for</legend>
              {owing.length === 0 && <Note tone="success">Nothing is due. Every instalment is paid.</Note>}
              <div className="overflow-hidden rounded-xl border">
                {dues.instalments
                  .filter((d) => owing.some((o) => o.id === d.id))
                  .map((d) => {
                    const on = picked.includes(d.id);
                    return (
                      <label key={d.id} className={cn("flex cursor-pointer items-center gap-3 border-b px-3.5 py-3 last:border-0", on && "bg-primary/5")}>
                        <Checkbox checked={on} onCheckedChange={(v) => toggle(d.id, v === true)} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                            {d.name} <DueBadge status={d.status} />
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            Due {shortDay(d.dueOn)}
                            {d.paid > 0 ? ` · ${rupees(d.paid)} paid` : ""}
                            {d.fine.owed > 0 ? ` · late fine ${rupees(d.fine.owed)}` : ""}
                          </span>
                        </span>
                        <span className="text-right text-sm font-semibold tabular-nums">{rupees(d.balance + d.fine.owed)}</span>
                      </label>
                    );
                  })}
              </div>
              {errors.instalmentIds && <p className="text-xs text-danger">{errors.instalmentIds}</p>}
            </fieldset>

            {fine > 0 && fees.can.waive && (
              <div className="space-y-3 rounded-xl border border-warning/30 bg-warning-soft/50 p-3.5">
                <label className="flex cursor-pointer items-center gap-3 text-sm">
                  <Checkbox
                    checked={waive}
                    onCheckedChange={(v) => {
                      setWaive(v === true);
                      setTouched(false);
                    }}
                  />
                  <span>
                    Let the late fine of <span className="font-semibold tabular-nums">{rupees(fine)}</span> go
                  </span>
                </label>
                {waive && (
                  <Field label="Why" error={errors["waiveFine.reason"]} hint="Goes on the receipt and in the audit log.">
                    <Input
                      value={waiveReason}
                      onChange={(e) => setWaiveReason(e.target.value)}
                      maxLength={200}
                      placeholder="Delay in salary, letter from the parent"
                    />
                  </Field>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Amount received"
                htmlFor="collect-amount"
                error={errors.amount}
                hint={part ? "A part payment: it goes to the oldest fees first." : total > 0 ? `${rupees(total)} is due for what is ticked.` : undefined}
              >
                <RupeeInput
                  id="collect-amount"
                  value={touched ? amount : total ? String(total) : ""}
                  onChange={(e) => {
                    setTouched(true);
                    setAmount(e.target.value.replace(/[^\d]/g, ""));
                  }}
                  className="[&_input]:h-11 [&_input]:text-lg [&_input]:font-semibold"
                />
              </Field>
              <Field label="Received on" error={errors.paidOn} hint={paidOn !== fees.today ? "The late fine is worked out for this day." : undefined}>
                <Input
                  type="date"
                  value={paidOn}
                  max={fees.today}
                  onChange={(e) => {
                    setPaidOn(e.target.value || fees.today);
                    setTouched(false);
                  }}
                  className="h-11"
                />
              </Field>
            </div>

            <Field label="Paid by">
              <div className="grid grid-cols-5 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Paid by">
                {COUNTER_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={cn(
                      "h-9 truncate rounded-lg px-1 text-sm font-medium text-muted-foreground transition",
                      mode === m && "bg-card text-foreground shadow-soft",
                    )}
                  >
                    {m === "bank" ? "Bank" : PAYMENT_MODE_LABEL[m]}
                  </button>
                ))}
              </div>
            </Field>
            {REFERENCE[mode] && (
              <Field label={REFERENCE[mode]!.label} error={errors.reference} required={mode === "cheque"}>
                <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder={REFERENCE[mode]!.placeholder} />
              </Field>
            )}
            <Field label="Note" error={errors.note} hint="Printed on the receipt.">
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            </Field>

            {lines.length > 0 && (
              <div className="rounded-xl bg-muted/50 px-3.5 py-3 text-sm">
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">On the receipt</p>
                {[...byInstalment.entries()].map(([name, ls]) => (
                  <div key={name} className="flex justify-between gap-3 py-0.5">
                    <span className="text-muted-foreground">
                      {name}: {ls.map((l) => l.label).join(", ")}
                    </span>
                    <span className="tabular-nums">{rupees(ls.reduce((s, l) => s + l.amount, 0))}</span>
                  </div>
                ))}
                {value ? <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">{rupeesInWords(value)}</p> : null}
              </div>
            )}

            {errors._ && <Note tone="danger">{errors._}</Note>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" size="lg" loading={busy} disabled={!picked.length || !value}>
                <Wallet /> Take {value && !Number.isNaN(value) ? rupees(value) : "payment"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
