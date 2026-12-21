"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookCopy, Coins, HandCoins, LayoutDashboard, ListChecks, ReceiptText, Settings2, Tags } from "lucide-react";
import { PAYMENT_MODE_LABEL, rupees, type DueStatus, type PaymentMode } from "@erp/contracts";
import { Badge, cn } from "@erp/ui";
import type { Permission } from "@erp/contracts";
import { useSession } from "@/lib/session";

export { rupees };

type Tab = { href: string; label: string; icon: typeof Coins; exact?: boolean; permission: Permission[] };

const FEE_TABS: Tab[] = [
  { href: "/fees", label: "Collect", icon: Coins, exact: true, permission: ["fees.view", "fees.collect"] },
  { href: "/fees/receipts", label: "Receipts", icon: ReceiptText, permission: ["fees.view"] },
  { href: "/fees/plans", label: "Fee plans", icon: BookCopy, permission: ["fees.view", "fees.manage"] },
  { href: "/fees/heads", label: "Heads & concessions", icon: Tags, permission: ["fees.view", "fees.manage"] },
  { href: "/fees/settings", label: "Settings", icon: Settings2, permission: ["fees.manage"] },
];

const RECOVERY_TABS: Tab[] = [
  { href: "/fee-recovery", label: "Overview", icon: LayoutDashboard, exact: true, permission: ["recovery.view"] },
  { href: "/fee-recovery/dues", label: "Dues & defaulters", icon: ListChecks, permission: ["recovery.view", "fees.view"] },
];

function Tabs({ tabs, label }: { tabs: Tab[]; label: string }) {
  const pathname = usePathname();
  const { can } = useSession();
  const shown = tabs.filter((t) => t.permission.some(can));
  if (shown.length < 2) return null;
  return (
    <nav aria-label={label} className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
      {shown.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The fee office's views, one link each, so a view can be bookmarked. */
export function FeesTabs() {
  return <Tabs tabs={FEE_TABS} label="Fees" />;
}

/** The recovery views: the dashboard and the list of who owes what. */
export function RecoveryTabs() {
  return <Tabs tabs={RECOVERY_TABS} label="Fee recovery" />;
}

export const RecoveryIcon = HandCoins;

/** The same colours for what a student owes everywhere: green paid, blue due, red overdue. */
export const DUE: Record<DueStatus | "none", { label: string; tone: "success" | "info" | "danger" | "neutral" }> = {
  paid: { label: "Paid", tone: "success" },
  due: { label: "Due", tone: "info" },
  overdue: { label: "Overdue", tone: "danger" },
  none: { label: "No plan", tone: "neutral" },
};

export function DueBadge({ status, className }: { status: DueStatus | "none"; className?: string }) {
  return (
    <Badge tone={DUE[status].tone} dot className={className}>
      {DUE[status].label}
    </Badge>
  );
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
        className="flex h-10 w-full min-w-0 rounded-lg border border-input bg-card py-2 pl-7 pr-3 text-right text-sm tabular-nums shadow-[0_1px_2px_rgb(16_24_40/0.04)] outline-none transition-[color,box-shadow,border-color] placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-danger/15"
      />
    </div>
  );
}

/** "Today" in India, for date boxes. */
export function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
