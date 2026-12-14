"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { inputClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

/** Filters the rows below it (each carries data-search) as you type — instant on a phone, no round trip. */
export function RosterSearch({ children }: { children: React.ReactNode }) {
  const t = useT();
  const [q, setQ] = React.useState("");
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const needle = q.trim().toLowerCase();
    ref.current?.querySelectorAll<HTMLElement>("[data-search]").forEach((el) => {
      el.hidden = !!needle && !el.dataset.search!.includes(needle);
    });
  }, [q]);
  return (
    <div>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.teacher.cls.searchClass} className={cn(inputClass, "h-11 rounded-xl pl-9")} aria-label={t.teacher.cls.searchClass} />
      </div>
      <div ref={ref}>{children}</div>
    </div>
  );
}
