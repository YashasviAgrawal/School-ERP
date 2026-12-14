import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** Small coloured role tag. */
export function RolePill({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", className)}
      style={{ borderColor: `color-mix(in oklch, ${color} 30%, transparent)`, background: `color-mix(in oklch, ${color} 9%, transparent)`, color: `color-mix(in oklch, ${color} 80%, var(--foreground))` }}
    >
      <span className="size-1.5 rounded-full" style={{ background: color }} />
      {name}
    </span>
  );
}

/** Rounded tile tinted with the role colour. */
export function RoleTile({ color, size = 40, className }: { color: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-xl", className)}
      style={{ width: size, height: size, background: `color-mix(in oklch, ${color} 14%, transparent)`, color }}
    >
      <ShieldCheck style={{ width: size * 0.48, height: size * 0.48 }} />
    </span>
  );
}
