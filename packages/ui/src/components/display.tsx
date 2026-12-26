import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/utils";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("animate-pulse rounded-lg bg-muted", className)} {...props} />;
}

export function Separator({ className, vertical }: { className?: string; vertical?: boolean }) {
  return <div role="separator" className={cn("shrink-0 bg-border", vertical ? "w-px self-stretch" : "h-px w-full", className)} />;
}

/** Every empty screen says what will appear there and when. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", compact ? "py-8 px-4" : "py-14 px-6", className)}>
      {Icon && (
        <div className="mb-4 flex size-12 items-center justify-center rounded-[14px] bg-primary-soft text-primary-soft-foreground">
          <Icon className="size-5" />
        </div>
      )}
      <p className="font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-2 inline-flex rounded-full bg-primary-soft px-2.5 py-0.5 text-caption text-primary-soft-foreground">{eyebrow}</div>
        )}
        <h1 className="text-h3 text-balance">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground text-pretty">{description}</p>}
      </div>
      {/* one accent action at the top right: the header's primary button turns lime; the rest stay quieter */}
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 [&_[data-variant=default]]:bg-primary [&_[data-variant=default]]:text-primary-foreground [&_[data-variant=default]:hover]:bg-primary-strong">
          {actions}
        </div>
      )}
    </div>
  );
}

const InRow = React.createContext(false);

/** KPI tiles in a row of four (or three) on one white card. One lime tile at most. */
export function StatRow({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <InRow.Provider value>
      <div className={cn("grid grid-cols-2 gap-3 rounded-[20px] bg-card p-3 sm:p-4 lg:grid-cols-4", className)}>{children}</div>
    </InRow.Provider>
  );
}

/**
 * A small tile with one number and its label. Inside a StatRow it is a grey
 * tile on the white card; on its own it is a white tile on the page. `accent`
 * makes it the row's one lime tile.
 */
export function StatCard({
  label,
  value,
  hint,
  accent,
  className,
  children,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** kept for older callers: tiles carry no icons */
  icon?: LucideIcon;
  tone?: "primary" | "success" | "danger" | "warning" | "info";
  accent?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const inRow = React.useContext(InRow);
  return (
    <div
      className={cn(
        "relative min-w-0 overflow-hidden p-4",
        inRow ? "rounded-xl" : "rounded-[20px] sm:p-5",
        accent ? "bg-primary text-primary-foreground" : inRow ? "bg-muted" : "bg-card",
        className,
      )}
    >
      <p className={cn("text-caption", accent ? "text-primary-foreground" : "text-muted-foreground")}>{label}</p>
      <p className="mt-1.5 truncate text-stat tabular-nums">{value}</p>
      {hint && <div className={cn("mt-1.5 text-xs", accent ? "text-primary-foreground/85" : "text-muted-foreground")}>{hint}</div>}
      {children}
    </div>
  );
}

/* Table ------------------------------------------------------------------- */
export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  );
}
export function THead({ className, ...props }: React.ComponentProps<"thead">) {
  // a soft header band, hairline rows
  return <thead className={cn("bg-muted [&_tr]:border-0 [&_tr]:hover:bg-transparent", className)} {...props} />;
}
export function TBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}
export function TR({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-primary-subtle", className)} {...props} />;
}
export function TH({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      className={cn("h-10 whitespace-nowrap px-4 text-left align-middle text-caption text-muted-foreground first:pl-5 last:pr-5", className)}
      {...props}
    />
  );
}
export function TD({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("px-4 py-3.5 align-middle first:pl-5 last:pr-5", className)} {...props} />;
}

/** Fixed status language: green present/approved, red absent/rejected, amber pending/late. */
export const STATUS_TONE = {
  present: "success",
  approved: "success",
  published: "success",
  resolved: "success",
  active: "success",
  current: "success",
  absent: "danger",
  rejected: "danger",
  failed: "danger",
  suspended: "danger",
  late: "warning",
  pending: "warning",
  submitted: "warning",
  in_review: "warning",
  draft: "warning",
  upcoming: "info",
  leave: "info",
  onboarding: "info",
  closed: "neutral",
  left: "neutral",
  inactive: "neutral",
} as const;
