"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { BRAND_COLORS } from "@/lib/india";

/** Brand colour: preset swatches plus any custom colour. */
export function ColorPicker({ value, onChange, colors = BRAND_COLORS }: { value: string; onChange: (hex: string) => void; colors?: string[] }) {
  const custom = !colors.includes(value.toLowerCase());
  return (
    <div className="flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={cn("flex size-9 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition hover:scale-110", value.toLowerCase() === c && "ring-2")}
          style={{ background: c, ["--tw-ring-color" as string]: c }}
          aria-label={`Colour ${c}`}
          aria-pressed={value.toLowerCase() === c}
        >
          {value.toLowerCase() === c && <Check className="size-4 text-white" />}
        </button>
      ))}
      <label
        className={cn(
          "relative flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-xs font-medium text-muted-foreground transition hover:bg-muted",
          custom && "border-foreground/40 text-foreground",
        )}
      >
        <span className="size-4 rounded-full border" style={{ background: value }} />
        {custom ? value.toUpperCase() : "Custom"}
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Custom colour" />
      </label>
    </div>
  );
}
