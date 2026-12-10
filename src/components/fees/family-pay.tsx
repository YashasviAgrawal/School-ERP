"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, ChevronDown, CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { inr } from "@/components/fees/bits";
import { abandonPaymentAction, confirmPaymentAction, startPaymentAction } from "@/server/modules/fees/actions";
import type { Checkout } from "@/server/modules/fees/online";
import type { FamilyInstalment } from "@/server/modules/fees/family";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type RazorpayResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, fn: (r: unknown) => void) => void };
declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

/** Razorpay's own checkout page, loaded only when a parent pays. */
function loadRazorpay(): Promise<RazorpayCtor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (window.Razorpay ? ok(window.Razorpay) : fail(new Error("no Razorpay")));
    s.onerror = () => fail(new Error("Razorpay did not load"));
    document.body.appendChild(s);
  });
}

/** Start a payment for these instalments and see it through to the receipt. */
export function usePay(studentId: string, brandColor: string) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const pay = async (sessionId: string, instalmentIds: string[]) => {
    if (busy) return;
    setBusy(true);
    const res = await startPaymentAction(studentId, sessionId, instalmentIds);
    if (!res.ok) {
      setBusy(false);
      return void toast.error(res.error.message);
    }
    const co: Checkout = res.data;
    if (co.provider === "test") return router.push(co.url);
    try {
      const Razorpay = await loadRazorpay();
      let settled = false;
      const rzp = new Razorpay({
        key: co.keyId,
        order_id: co.providerOrderId,
        amount: co.amount * 100,
        currency: co.currency,
        name: co.name,
        description: co.description,
        prefill: { name: co.prefill.name, contact: co.prefill.contact ?? undefined },
        theme: { color: brandColor },
        handler: async (r: RazorpayResponse) => {
          settled = true;
          const done = await confirmPaymentAction(studentId, co.orderId, { providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
          setBusy(false);
          if (!done.ok) {
            toast.warning(t.fees.notConfirmed);
            return router.refresh();
          }
          router.push(`/family/fees/receipts/${done.data.paymentId}?paid=1`);
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
            if (settled) return;
            void abandonPaymentAction(studentId, co.orderId, "Closed the payment window.");
            toast(t.fees.closed);
          },
        },
      });
      rzp.on("payment.failed", () => toast.error(t.fees.failed));
      rzp.open();
    } catch {
      setBusy(false);
      toast.error(t.fees.failed);
    }
  };
  return { pay, busy };
}

export function PayButton({ studentId, sessionId, instalmentIds, label, brandColor, variant = "onBrand", className }: { studentId: string; sessionId: string; instalmentIds: string[]; label: string; brandColor: string; variant?: "onBrand" | "default"; className?: string }) {
  const { pay, busy } = usePay(studentId, brandColor);
  return (
    <Button
      size="lg"
      onClick={() => pay(sessionId, instalmentIds)}
      disabled={busy}
      className={cn(variant === "onBrand" && "bg-white text-primary shadow-soft hover:bg-white/90", "w-full rounded-2xl", className)}
      data-testid="pay-now"
    >
      {busy ? <Loader2 className="animate-spin" /> : <CreditCard />} {label}
    </Button>
  );
}

/**
 * The year's instalments. A parent ticks what to pay: ticking one takes every earlier unpaid
 * one with it (the school is paid oldest first), unticking one drops the later ones.
 */
export function InstalmentList({ studentId, sessionId, instalments, canPay, preselect, brandColor }: { studentId: string; sessionId: string; instalments: FamilyInstalment[]; canPay: boolean; preselect: string[]; brandColor: string }) {
  const t = useT();
  const open = instalments.filter((i) => i.status !== "paid" && i.toPay > 0);
  const [picked, setPicked] = React.useState<Set<string>>(new Set(preselect));
  const [shown, setShown] = React.useState<string | null>(null);
  const { pay, busy } = usePay(studentId, brandColor);
  const toggle = (id: string) => {
    const at = open.findIndex((i) => i.id === id);
    setPicked(picked.has(id) ? new Set(open.slice(0, at).map((i) => i.id)) : new Set(open.slice(0, at + 1).map((i) => i.id)));
  };
  const total = open.filter((i) => picked.has(i.id)).reduce((s, i) => s + i.toPay, 0);
  const tone = { paid: "bg-success-soft text-success", due: "bg-warning-soft text-warning", overdue: "bg-danger-soft text-danger", upcoming: "bg-muted text-muted-foreground" } as const;

  return (
    <div>
      {canPay && open.length > 1 && <p className="mb-2 px-1 text-xs text-muted-foreground">{t.fees.pickHint}</p>}
      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft" data-testid="instalments">
        {instalments.map((i) => {
          const isOpen = open.some((o) => o.id === i.id);
          const expanded = shown === i.id;
          return (
            <div key={i.id} className="border-b last:border-0">
              <div className="flex items-center gap-3 px-3 py-3">
                {canPay && isOpen ? (
                  <Checkbox checked={picked.has(i.id)} onCheckedChange={() => toggle(i.id)} aria-label={i.name} className="size-5" data-testid={`pick-${i.name}`} />
                ) : (
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full", i.status === "paid" ? "bg-success text-white" : "border-2 border-muted")}>{i.status === "paid" && <Check className="size-3" strokeWidth={3} />}</span>
                )}
                <button type="button" onClick={() => setShown(expanded ? null : i.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={expanded}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{i.name}</span>
                    <span className="block text-[13px] text-muted-foreground">{i.status === "paid" && i.clearedOn ? t.fees.paidOn(t.date(i.clearedOn, "short")) : t.fees.dueOn(t.date(i.dueDate, "short"))}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[15px] font-semibold tabular-nums">{inr(i.status === "paid" ? i.paid + i.fine.paid : i.toPay)}</span>
                    <span className={cn("mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium", tone[i.status])}>{t.fees.status[i.status]}</span>
                  </span>
                  <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />
                </button>
              </div>
              {expanded && (
                <dl className="mx-3 mb-3 space-y-1.5 rounded-xl bg-muted/50 p-3 text-sm">
                  {i.lines.map((l) => (
                    <div key={l.head} className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">{l.head}</dt>
                      <dd className="tabular-nums">
                        {l.concession > 0 && <span className="mr-1.5 text-xs text-muted-foreground line-through">{inr(l.amount)}</span>}
                        {inr(l.payable)}
                      </dd>
                    </div>
                  ))}
                  {(i.fine.owed > 0 || i.fine.paid > 0) && (
                    <div className="flex justify-between gap-3 text-danger">
                      <dt>
                        {t.fees.fine} · {t.fees.daysLate(i.fine.days)}
                      </dt>
                      <dd className="tabular-nums">{inr(i.fine.owed + i.fine.paid)}</dd>
                    </div>
                  )}
                  {i.fine.waived > 0 && <p className="text-xs text-success">{t.fees.fineWaived}</p>}
                  {i.paid > 0 && i.status !== "paid" && (
                    <div className="flex justify-between gap-3 border-t pt-1.5">
                      <dt className="text-muted-foreground">{t.fees.paidSoFar}</dt>
                      <dd className="tabular-nums text-success">-{inr(i.paid)}</dd>
                    </div>
                  )}
                  {i.status !== "paid" && (
                    <div className="flex justify-between gap-3 border-t pt-1.5 font-semibold">
                      <dt>{t.fees.toPay}</dt>
                      <dd className="tabular-nums">{inr(i.toPay)}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          );
        })}
      </div>
      {canPay && picked.size > 0 && (
        <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mt-3">
          <Button size="lg" className="w-full rounded-2xl shadow-lifted" onClick={() => pay(sessionId, [...picked])} disabled={busy || total <= 0} data-testid="pay-selected">
            {busy ? <Loader2 className="animate-spin" /> : <CreditCard />} {t.fees.paySelected(inr(total), picked.size)}
          </Button>
        </div>
      )}
    </div>
  );
}
