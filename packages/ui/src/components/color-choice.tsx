"use client";
import * as React from "react";
import { cn } from "../lib/utils";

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
