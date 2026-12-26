"use client";
import * as React from "react";
import { HandCoins } from "lucide-react";
import { PAYMENT_MODE_LABEL, rupees, type DueStatus, type PaymentMode } from "@erp/contracts";
import { Badge, FeeStatus, cn } from "@erp/ui";

export { rupees };

export const RecoveryIcon = HandCoins;

/** What a student owes, in the design system's fixed words: Paid, Part paid, Due, Overdue. */
export const DUE: Record<DueStatus | "none", { label: string; tone: "success" | "info" | "danger" | "neutral" }> = {
  paid: { label: "Paid", tone: "success" },
  due: { label: "Due", tone: "info" },
  overdue: { label: "Overdue", tone: "danger" },
  none: { label: "No plan", tone: "neutral" },
};

export function DueBadge({ status, paid = 0, className }: { status: DueStatus | "none"; paid?: number; className?: string }) {
  if (status === "none")
    return (
      <Badge tone="neutral" dot className={className}>
        {DUE.none.label}
      </Badge>
    );
  // something paid on a balance not yet late reads "Part paid"; late stays "Overdue" whatever was paid
  return <FeeStatus state={status === "due" && paid > 0 ? "part_paid" : status} className={className} />;
}

export const modeLabel = (m: PaymentMode) => PAYMENT_MODE_LABEL[m];

/** Rupees in the table's own figures: tabular, right-aligned, a dash for nothing. */
export function Money({ value, className, dash = false }: { value: number; className?: string; dash?: boolean }) {
  return <span className={cn("tabular-nums", className)}>{dash && !value ? "–" : rupees(value)}</span>;
}

/** "₹12.4 L", "₹3.2 Cr", "₹85,000": short enough for a big number on a card. */
export function shortRupees(n: number) {
  const a = Math.abs(n);
  if (a >= 10_000_000) return `₹${trim(n / 10_000_000)} Cr`;
  if (a >= 100_000) return `₹${trim(n / 100_000)} L`;
  return rupees(n);
}
const trim = (v: number) => (Math.round(v * 10) / 10).toString();

/** Whole rupees typed into a box: digits only, "" stays empty. */
export function parseRupees(v: string): number | null {
  const s = v.replace(/[₹,\s]/g, "");
  if (!s) return null;
  return /^\d+$/.test(s) ? Number(s) : NaN;
}

/** A number box for rupees with the ₹ sign inside. */
export function RupeeInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <div className={cn("relative", className)}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">₹</span>
      <input
        inputMode="numeric"
        autoComplete="off"
        {...props}
        className="flex h-10 w-full min-w-0 rounded-lg border border-input bg-card py-2 pl-7 pr-3 text-right text-sm tabular-nums shadow-[0_1px_2px_rgb(16_24_40/0.04)] outline-none transition-[color,box-shadow,border-color] placeholder:text-muted-foreground/60 focus-visible:border-primary-ink focus-visible:ring-4 focus-visible:ring-primary-ink/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-danger/15"
      />
    </div>
  );
}

/** "Today" in India, for date boxes. */
export function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
