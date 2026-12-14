"use client";

import * as React from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Row selection for bulk actions on a list. The selection belongs to the rows on screen:
 * a new page or filter starts empty.
 */
export function useSelection<T extends { id: string }>(rows: T[], selectable: (r: T) => boolean = () => true) {
  const [sel, setSel] = React.useState<{ rows: T[]; ids: Set<string> }>({
    rows,
    ids: new Set(),
  });
  const selected = sel.rows === rows ? sel.ids : new Set<string>();
  const set = (next: Set<string> | ((s: Set<string>) => Set<string>)) =>
    setSel((s) => ({
      rows,
      ids: typeof next === "function" ? next(s.rows === rows ? s.ids : new Set()) : next,
    }));
  const pickable = rows.filter(selectable);
  const all = pickable.length > 0 && pickable.every((r) => selected.has(r.id));
  return {
    selected,
    ids: [...selected],
    picked: rows.filter((r) => selected.has(r.id)),
    all,
    some: selected.size > 0 && !all,
    any: pickable.length > 0,
    toggle: (id: string) =>
      set((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    toggleAll: () => set(all ? new Set() : new Set(pickable.map((r) => r.id))),
    clear: () => set(new Set()),
  };
}

/** `href` plus the picked ids, for an export of only the selected rows. */
export function withIds(href: string, ids: string[]) {
  return ids.length ? `${href}${href.includes("?") ? "&" : "?"}ids=${ids.join(",")}` : href;
}

/** Floating toolbar that rises from the bottom while rows are selected. */
export function BulkBar({ count, onClear, children, noun }: { count: number; onClear: () => void; children: React.ReactNode; noun?: [string, string] }) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[calc(100%-2rem)] max-w-xl items-center gap-2 rounded-2xl border bg-popover/95 p-2 pl-4 shadow-lifted backdrop-blur-xl transition-all lg:left-64",
        count ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
      )}
      role="toolbar"
      aria-label="Bulk actions"
      aria-hidden={!count}
      data-testid="bulk-bar"
    >
      <p className="flex-1 text-sm font-medium tabular-nums">
        {count} {noun ? (count === 1 ? noun[0] : noun[1]) : "selected"}
      </p>
      {children}
      <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={onClear}>
        <X />
      </Button>
    </div>
  );
}

/** The Export button of a list page: the current filters, as Excel. */
export function ExportButton({ href, label = "Export" }: { href: string; label?: string }) {
  return (
    <Button variant="outline" asChild>
      <a href={href} download data-testid="export-excel">
        <Download /> {label}
      </a>
    </Button>
  );
}

/** Export of the picked rows, for inside a BulkBar. */
export function ExportPicked({ href, ids }: { href: string; ids: string[] }) {
  return (
    <Button size="sm" variant="outline" asChild>
      <a href={withIds(href, ids)} download>
        <Download /> Export
      </a>
    </Button>
  );
}
