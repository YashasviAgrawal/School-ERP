"use client";
import * as React from "react";
import { Check, CircleAlert, CircleCheck, Copy, Info } from "lucide-react";
import { SCHOOL_STATUS_LABEL, type PlatformRoleKey, type SchoolStatus } from "@erp/contracts";
import { Button, cn, toast } from "@erp/ui";

const NOTE_TONES = {
  danger: { box: "border-danger/20 bg-danger-soft text-danger", Icon: CircleAlert },
  info: { box: "border-info/20 bg-info-soft text-info", Icon: Info },
  success: { box: "border-success/20 bg-success-soft text-success", Icon: CircleCheck },
  warning: { box: "border-warning/30 bg-warning-soft text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning", Icon: CircleAlert },
} as const;

/** A short message in a tinted box: an error under a form, a hint above a list. */
export function Note({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: keyof typeof NOTE_TONES;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const { box, Icon } = NOTE_TONES[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm", box, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-0.5">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className={cn(title && "opacity-90")}>{children}</div>}
      </div>
    </div>
  );
}

const STATUS_STYLE: Record<SchoolStatus, string> = {
  trial: "bg-info-soft text-info",
  active: "bg-success-soft text-success",
  suspended: "bg-warning-soft text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning",
  archived: "bg-muted text-muted-foreground",
};

/** A school's status as a small pill: Trial, Live, Suspended, Archived. */
export function StatusBadge({ status, className }: { status: SchoolStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[status], className)}>
      <span className="size-1.5 rounded-full bg-current" />
      {SCHOOL_STATUS_LABEL[status]}
    </span>
  );
}

export const ROLE_LABEL: Record<PlatformRoleKey, string> = { super_admin: "Super admin", onboarding: "Onboarding", support: "Support" };
const ROLE_STYLE: Record<PlatformRoleKey, string> = {
  super_admin: "bg-primary/10 text-primary",
  onboarding: "bg-info-soft text-info",
  support: "bg-success-soft text-success",
};

export function PlatformRoleBadge({ role }: { role: PlatformRoleKey }) {
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", ROLE_STYLE[role])}>{ROLE_LABEL[role]}</span>;
}

/** Copies text and says so; for temporary passwords and sign-in details. */
export function CopyButton({
  text,
  label = "Copy",
  size = "sm",
  variant = "outline",
  className,
}: {
  text: string;
  label?: string;
  size?: "sm" | "md";
  variant?: "outline" | "ghost" | "default";
  className?: string;
}) {
  const [done, setDone] = React.useState(false);
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          },
          () => toast.error("Couldn't copy. Select the text and copy it instead."),
        );
      }}
    >
      {done ? <Check /> : <Copy />} {done ? "Copied" : label}
    </Button>
  );
}

/** Brand colours offered first; any #rrggbb can still be typed. */
export const BRAND_COLORS = ["#4338ca", "#1d4ed8", "#0369a1", "#0f766e", "#15803d", "#a16207", "#c2410c", "#b91c1c", "#be185d", "#7e22ce", "#334155"] as const;

export function ColorChoice({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Brand colour">
      {BRAND_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value.toLowerCase() === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn("size-8 rounded-full ring-offset-2 ring-offset-card transition hover:scale-110", value.toLowerCase() === c && "ring-2")}
          style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }}
        />
      ))}
      <label className="ml-1 inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-xs text-muted-foreground hover:bg-muted">
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#4338ca"}
          onChange={(e) => onChange(e.target.value)}
          className="size-4 cursor-pointer rounded-full border-0 bg-transparent p-0"
          aria-label="Pick any colour"
        />
        {value.toUpperCase()}
      </label>
    </div>
  );
}

/** One label/value line in a details card. */
export function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
      <dt className="w-40 shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

export function formatBytes(n: number | null | undefined) {
  if (n === null || n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const number = (n: number) => new Intl.NumberFormat("en-IN").format(n);
