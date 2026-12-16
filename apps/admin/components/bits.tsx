import * as React from "react";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { cn } from "@erp/ui";

/** A role's name on its own colour, the same everywhere a role appears. */
export function RoleBadge({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      className={cn("inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2 py-0.5 text-xs font-medium", className)}
      style={{ backgroundColor: `color-mix(in oklch, ${color} 12%, transparent)`, color: `color-mix(in oklch, ${color} 85%, var(--foreground))` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

const NOTE_TONES = {
  danger: { box: "border-danger/20 bg-danger-soft text-danger", Icon: CircleAlert },
  info: { box: "border-info/20 bg-info-soft text-info", Icon: Info },
  success: { box: "border-success/20 bg-success-soft text-success", Icon: CircleCheck },
  warning: { box: "border-warning/30 bg-warning-soft text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning", Icon: CircleAlert },
} as const;

/** A short message in a tinted box: an error under a form, a hint above a list. */
export function Note({ tone = "info", title, children, className }: { tone?: keyof typeof NOTE_TONES; title?: React.ReactNode; children?: React.ReactNode; className?: string }) {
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

/** A labelled colour swatch picker for roles. */
export function ColorPicker({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: readonly string[] }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn("size-7 rounded-full ring-offset-2 ring-offset-card transition hover:scale-110", value === c && "ring-2")}
          style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }}
        />
      ))}
    </div>
  );
}
