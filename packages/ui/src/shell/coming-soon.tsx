import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "../components/badge";
import { cn } from "../lib/utils";

export type RoadmapItem = { title: string; description: string; icon: LucideIcon; module: number; href?: string };

/** A page whose feature lands in a later module: says what it will do and when. */
export function ComingSoon({ item, className }: { item: RoadmapItem; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-2xl border bg-card p-8 shadow-soft sm:p-12", className)}>
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(60%_60%_at_50%_0%,black,transparent)]" />
      <div className="relative mx-auto flex max-w-lg flex-col items-center text-center">
        <div className="brand-gradient mb-5 flex size-14 items-center justify-center rounded-2xl shadow-lifted">
          <item.icon className="size-6" />
        </div>
        <Badge tone="info" className="mb-3">
          Arrives in Module {item.module}
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight">{item.title}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{item.description}</p>
      </div>
    </div>
  );
}

/** The features still to come, as a calm grid of cards. */
export function RoadmapGrid({ items, renderLink }: { items: RoadmapItem[]; renderLink?: (item: RoadmapItem, children: React.ReactNode) => React.ReactNode }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const body = (
          <div className="group flex h-full items-start gap-3 rounded-xl border bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-primary-ink/30 hover:shadow-lifted">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
              <item.icon className="size-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="truncate font-medium">{item.title}</div>
                <span className="shrink-0 text-[11px] font-medium text-muted-foreground">M{item.module}</span>
              </div>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{item.description}</p>
            </div>
          </div>
        );
        return <li key={item.title}>{renderLink && item.href ? renderLink(item, body) : body}</li>;
      })}
    </ul>
  );
}
