import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** ₹ in Indian grouping, the same on server and client. */
export function inr(n: number) {
  const sign = n < 0 ? "-" : "";
  return `${sign}₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.abs(Math.round(n)))}`;
}

export function Money({ value, className, muted }: { value: number; className?: string; muted?: boolean }) {
  return <span className={cn("tabular-nums", muted && value === 0 && "text-muted-foreground/60", className)}>{inr(value)}</span>;
}

export const DUE_STATUS = {
  paid: { label: "Paid", tone: "success" },
  due: { label: "Due", tone: "warning" },
  overdue: { label: "Overdue", tone: "danger" },
  none: { label: "No fees set", tone: "neutral" },
} as const;

export function DueBadge({ status }: { status: keyof typeof DUE_STATUS }) {
  const s = DUE_STATUS[status];
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}

export const MODE_LABEL: Record<string, string> = { cash: "Cash", cheque: "Cheque", upi: "UPI", card: "Card", bank: "Bank transfer", online: "Online" };

export const APPLIES_SHORT: Record<string, string> = { all: "Every student", new_admissions: "New admissions", opted: "Added per student" };
