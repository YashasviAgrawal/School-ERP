"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, Banknote, CalendarArrowUp, PiggyBank, Undo2 } from "lucide-react";
import {
  COUNTER_MODES,
  CancelCreditBody,
  CarryBody,
  PAYMENT_MODE_LABEL,
  paidBy,
  RefundBody,
  rupees,
  type CreditYear,
  type FeeCreditRow,
  type StudentFees,
} from "@erp/contracts";
import { Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { Note } from "../bits";
import { shortDay } from "../attendance/shared";
import { RupeeInput, parseRupees } from "./shared";

type Mode = (typeof COUNTER_MODES)[number];
const REFERENCE: Record<Mode, { label: string; placeholder: string } | null> = {
  cash: null,
  upi: { label: "UPI reference", placeholder: "12-digit UTR, optional" },
  card: { label: "Card reference", placeholder: "Optional" },
  cheque: { label: "Cheque number and bank", placeholder: "004512, SBI" },
  bank: { label: "Transfer reference", placeholder: "UTR, optional" },
};

/**
 * Money paid beyond a year's fees, on the student's fee page: how much is
 * left, where the rest went, and the two things the office can do with it.
 */
export function MoneyAheadCard({ fees, onSaved }: { fees: StudentFees; onSaved: (f: StudentFees) => void }) {
  const [refunding, setRefunding] = React.useState<CreditYear | null>(null);
  const [carrying, setCarrying] = React.useState<CreditYear | null>(null);
  const [undoing, setUndoing] = React.useState<FeeCreditRow | null>(null);
  const { years, history } = fees.credit;
  if (!years.length && !history.length) return null;
  const may = fees.can.refund;

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b px-5 py-3.5">
        <h2 className="flex items-center gap-2 font-semibold">
          <PiggyBank className="size-4 text-primary-ink" /> Money paid ahead
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Paid beyond what the fees ask. It pays what is still owed first; what is left beyond the year&apos;s fees can be handed back or carried into next
          year.
        </p>
      </div>
      <div className="divide-y">
        {years.map((y) => (
          <YearRow
            key={y.session.id}
            y={y}
            current={y.session.id === fees.session.id}
            may={may}
            onRefund={() => setRefunding(y)}
            onCarry={() => setCarrying(y)}
          />
        ))}
      </div>
      {history.length > 0 && (
        <div className="border-t bg-muted/20 px-5 py-3">
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Refunds and carry-overs</p>
          <ul className="divide-y divide-border/60">
            {history.map((h) => (
              <HistoryRow key={h.id} h={h} onUndo={may && !h.cancelled ? () => setUndoing(h) : undefined} />
            ))}
          </ul>
        </div>
      )}
      <RefundDialog year={refunding} fees={fees} onOpenChange={(v) => !v && setRefunding(null)} onSaved={onSaved} />
      <CarryDialog year={carrying} fees={fees} onOpenChange={(v) => !v && setCarrying(null)} onSaved={onSaved} />
      <UndoDialog row={undoing} onOpenChange={(v) => !v && setUndoing(null)} onSaved={onSaved} />
    </Card>
  );
}

function YearRow({ y, current, may, onRefund, onCarry }: { y: CreditYear; current: boolean; may: boolean; onRefund: () => void; onCarry: () => void }) {
  const c = y.credit;
  const parts = [
    c.paidAhead > 0 && `${rupees(c.paidAhead)} paid beyond instalments`,
    c.broughtForward > 0 && `${rupees(c.broughtForward)} brought from ${c.from.join(", ")}`,
    c.used > 0 && `${rupees(c.used)} used for this year's other fees`,
    c.refunded > 0 && `${rupees(c.refunded)} refunded`,
    c.carriedForward > 0 && `${rupees(c.carriedForward)} carried into ${y.carryTo?.name ?? "next year"}`,
  ].filter(Boolean);
  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            {y.session.name}
            {current && <Badge tone="neutral">This year</Badge>}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{parts.length ? parts.join(" · ") : "Nothing paid ahead"}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Left</p>
          <p className={cn("text-xl font-semibold tabular-nums", c.left > 0 ? "text-success" : "text-muted-foreground")}>{rupees(c.left)}</p>
        </div>
      </div>
      {c.overdrawn > 0 && (
        <Note tone="warning" className="mt-3" title={`${rupees(c.overdrawn)} is owed again`}>
          More was refunded or carried than is paid ahead now: the fees went up afterwards. It shows on the instalments as still to pay.
        </Note>
      )}
      {may && c.left > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={onRefund}>
            <Banknote /> Refund
          </Button>
          {y.carryTo ? (
            <Button size="sm" onClick={onCarry}>
              <CalendarArrowUp /> Carry into {y.carryTo.name}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">
              To carry it into next year, set the year up under{" "}
              <Link href="/rollover" className="font-medium underline underline-offset-2">
                Promote to next year
              </Link>
              .
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function HistoryRow({ h, onUndo }: { h: FeeCreditRow; onUndo?: () => void }) {
  const refund = h.kind === "refund";
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-xl",
          h.cancelled ? "bg-muted text-muted-foreground" : refund ? "bg-warning-soft text-warning" : "bg-primary/15 text-primary-ink",
        )}
      >
        {refund ? <Banknote className="size-4" /> : <ArrowRight className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className={cn("block font-medium", h.cancelled && "text-muted-foreground line-through")}>
          {refund ? `Refunded ${rupees(h.amount)}${h.mode ? ` ${paidBy(h.mode)}` : ""}` : `Carried ${rupees(h.amount)} into ${h.toSession}`}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {shortDay(h.on)} · {h.byName} · from {h.session}
          {h.reference ? ` · ${h.reference}` : ""}
          {h.reason ? ` · ${h.reason}` : ""}
        </span>
        {h.cancelled && (
          <span className="block truncate text-xs text-muted-foreground">
            Undone by {h.cancelled.byName}: {h.cancelled.reason}
          </span>
        )}
      </span>
      {h.cancelled ? (
        <Badge tone="neutral">Undone</Badge>
      ) : (
        onUndo && (
          <Button size="sm" variant="ghost" onClick={onUndo}>
            <Undo2 /> Undo
          </Button>
        )
      )}
    </li>
  );
}

function RefundDialog({
  year,
  fees,
  onOpenChange,
  onSaved,
}: {
  year: CreditYear | null;
  fees: StudentFees;
  onOpenChange: (v: boolean) => void;
  onSaved: (f: StudentFees) => void;
}) {
  const [amount, setAmount] = React.useState("");
  const [mode, setMode] = React.useState<Mode>("cash");
  const [reference, setReference] = React.useState("");
  const [on, setOn] = React.useState(fees.today);
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [was, setWas] = React.useState<CreditYear | null>(null);
  if (year !== was) {
    setWas(year);
    if (year) {
      setAmount(String(year.credit.left));
      setMode("cash");
      setReference("");
      setOn(fees.today);
      setReason("");
      setErrors({});
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!year) return;
    const body = { sessionId: year.session.id, amount: parseRupees(amount) ?? NaN, mode, reference: reference.trim() || null, refundedOn: on, reason };
    const c = check(RefundBody, body);
    if (!c.ok) return setErrors(c.errors);
    if (body.amount > year.credit.left) return setErrors({ amount: `Only ${rupees(year.credit.left)} is left to hand back.` });
    setBusy(true);
    try {
      onSaved(await api.post<StudentFees>(`/fees/students/${fees.student.id}/refunds`, body));
      toast.success(`${rupees(body.amount)} refunded`, { description: "The family is told in the app." });
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(year)} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Refund money paid ahead</DialogTitle>
            <DialogDescription>
              {rupees(year?.credit.left ?? 0)} is paid beyond the {year?.session.name} fees for {fees.student.name}. It is in the audit log with your name and
              the reason.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="How much" htmlFor="refund-amount" error={errors.amount}>
              <RupeeInput id="refund-amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} />
            </Field>
            <Field label="Handed back on" error={errors.refundedOn}>
              <Input type="date" value={on} max={fees.today} onChange={(e) => setOn(e.target.value || fees.today)} />
            </Field>
          </div>
          <Field label="Handed back by">
            <div className="grid grid-cols-5 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Handed back by">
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
          <Field label="Why" error={errors.reason} required>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              placeholder="Leaving the school; concession given after payment"
            />
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <Banknote /> Refund
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CarryDialog({
  year,
  fees,
  onOpenChange,
  onSaved,
}: {
  year: CreditYear | null;
  fees: StudentFees;
  onOpenChange: (v: boolean) => void;
  onSaved: (f: StudentFees) => void;
}) {
  const [amount, setAmount] = React.useState("");
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [was, setWas] = React.useState<CreditYear | null>(null);
  if (year !== was) {
    setWas(year);
    if (year) {
      setAmount(String(year.credit.left));
      setNote("");
      setErrors({});
    }
  }
  const to = year?.carryTo?.name ?? "next year";
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!year) return;
    const body = { sessionId: year.session.id, amount: parseRupees(amount) ?? NaN, note: note.trim() || null };
    const c = check(CarryBody, body);
    if (!c.ok) return setErrors(c.errors);
    if (body.amount > year.credit.left) return setErrors({ amount: `Only ${rupees(year.credit.left)} is left to carry.` });
    setBusy(true);
    try {
      onSaved(await api.post<StudentFees>(`/fees/students/${fees.student.id}/carry`, body));
      toast.success(`${rupees(body.amount)} carried into ${to}`, { description: "It pays the first instalments there." });
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(year)} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Carry into {to}</DialogTitle>
            <DialogDescription>
              {rupees(year?.credit.left ?? 0)} is paid beyond the {year?.session.name} fees. Carried into {to}, it pays the first instalments there, oldest
              first, as soon as the class&apos;s fees for {to} are published. The family is told in the app.
            </DialogDescription>
          </DialogHeader>
          <Field label="How much" htmlFor="carry-amount" error={errors.amount}>
            <RupeeInput id="carry-amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} />
          </Field>
          <Field label="Note" error={errors.note} hint="Optional, for the office.">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <CalendarArrowUp /> Carry it
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UndoDialog({ row, onOpenChange, onSaved }: { row: FeeCreditRow | null; onOpenChange: (v: boolean) => void; onSaved: (f: StudentFees) => void }) {
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [was, setWas] = React.useState<FeeCreditRow | null>(null);
  if (row !== was) {
    setWas(row);
    setReason("");
    setErrors({});
  }
  const what = row?.kind === "refund" ? "refund" : "carry-over";
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!row) return;
    const c = check(CancelCreditBody, { reason });
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      onSaved(await api.post<StudentFees>(`/fees/credits/${row.id}/cancel`, { reason }));
      toast.success(`The ${what} is undone`);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(row)} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Undo this {what}?</DialogTitle>
            <DialogDescription>
              {row?.kind === "refund"
                ? `The ${rupees(row.amount)} counts as paid ahead again. Only undo a refund that was recorded by mistake.`
                : `The ${rupees(row?.amount ?? 0)} comes back to ${row?.session}, and ${row?.toSession}'s instalments it paid are owed again.`}{" "}
              It stays on the list, marked undone, with your reason.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why" error={errors.reason} required>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Recorded by mistake" />
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Keep it
            </Button>
            <Button type="submit" variant="destructive" loading={busy}>
              <Undo2 /> Undo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
