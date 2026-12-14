"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";

/** From and to dates kept in the URL, with one-tap ranges. */
export function DateRange({ from, to, today, quick }: { from: string; to: string; today: string; quick: { label: string; from: string; to: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, start] = React.useTransition();
  const go = (next: { from: string; to: string }) => {
    const p = new URLSearchParams(params);
    p.set("from", next.from);
    p.set("to", next.to);
    start(() => router.replace(`${pathname}?${p}`, { scroll: false }));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input type="date" value={from} max={to} onChange={(e) => e.target.value && go({ from: e.target.value, to })} className="h-9 w-[150px]" aria-label="From" />
      <span className="text-sm text-muted-foreground">to</span>
      <Input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && go({ from, to: e.target.value })} className="h-9 w-[150px]" aria-label="To" />
      <div className="flex flex-wrap gap-1.5">
        {quick.map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => go(q)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${q.from === from && q.to === to ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted"}`}
          >
            {q.label}
          </button>
        ))}
      </div>
    </div>
  );
}
