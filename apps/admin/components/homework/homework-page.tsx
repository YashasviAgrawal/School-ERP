"use client";
import * as React from "react";
import { BookMarked, NotebookPen, Paperclip } from "lucide-react";
import type { HomeworkList, HomeworkView } from "@erp/contracts";
import { Badge, Card, EmptyState, PageHeader, Select, cn, pluralize } from "@erp/ui";
import { indiaDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { addDays, relativeDay } from "../attendance/shared";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { SubjectDot } from "../syllabus/shared";
import { dueLabel } from "./shared";
import { HomeworkTabs } from "./tabs";

export function HomeworkPage() {
  return (
    <RequirePermission permission={["homework.monitor", "homework.post"]}>
      <Homework />
    </RequirePermission>
  );
}

const RANGES = [
  { v: "14", label: "The last two weeks" },
  { v: "30", label: "The last month" },
  { v: "90", label: "The last three months" },
];

function Homework() {
  const today = indiaDay(new Date());
  const [range, setRange] = React.useState("14");
  const [section, setSection] = React.useState("");
  const { data, error, loading, reload } = useApi<HomeworkList>("/homework", { from: addDays(today, -Number(range)) });

  const { sections, shown, days } = React.useMemo(() => {
    const items = data?.items ?? [];
    const all = new Map<string, string>();
    for (const h of items) all.set(h.section.id, h.section.label);
    const shown = items.filter((h) => !section || h.section.id === section);
    const byDay = new Map<string, HomeworkView[]>();
    for (const h of shown) byDay.set(h.setOn, [...(byDay.get(h.setOn) ?? []), h]);
    return {
      sections: [...all.entries()].sort((a, b) => a[1].localeCompare(b[1], "en", { numeric: true })),
      shown,
      days: [...byDay.entries()],
    };
  }, [data, section]);
  const dueSoon = shown.filter((h) => h.dueOn && h.dueOn >= today && h.dueOn <= addDays(today, 1)).length;

  return (
    <div>
      <PageHeader
        eyebrow="Daily"
        title="Homework & daily log"
        description="Homework set by teachers from the app, with a lesson or on its own. Parents and students see it the day it is set."
      />
      <HomeworkTabs />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-56">
          <Select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Set in">
            {RANGES.map((r) => (
              <option key={r.v} value={r.v}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full sm:w-44">
          <Select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Section">
            <option value="">All sections</option>
            {sections.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {data && (
          <p className="text-sm text-muted-foreground">
            {pluralize(shown.length, "piece")} of homework{dueSoon ? `, ${dueSoon} due today or tomorrow` : ""}
          </p>
        )}
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState icon={NotebookPen} title="No homework set" description="Homework shows here as teachers set it from the app." />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          {days.map(([day, list]) => (
            <section key={day} aria-label={relativeDay(day, today)}>
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Set {relativeDay(day, today).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())} · {list.length}
              </h2>
              <Card className="divide-y overflow-hidden">
                {list.map((h) => (
                  <Item key={h.id} h={h} today={today} />
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Item({ h, today }: { h: HomeworkView; today: string }) {
  const soon = h.dueOn !== null && h.dueOn >= today && h.dueOn <= addDays(today, 1);
  return (
    <div className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
      <div className="flex shrink-0 items-center gap-2 sm:w-40">
        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums">{h.section.label}</span>
        {h.subject && (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <SubjectDot name={h.subject.name} className="size-2" />
            <span className="truncate">{h.subject.name}</span>
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{h.title}</div>
        {h.details && <p className="mt-0.5 text-sm text-muted-foreground">{h.details}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{h.setBy}</span>
          {h.fromLog && (
            <span className="inline-flex items-center gap-1">
              <BookMarked className="size-3" /> With the lesson
            </span>
          )}
          {h.files.map((f) => (
            <a
              key={f.id}
              href={f.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-48 items-center gap-1 truncate text-primary hover:underline"
            >
              <Paperclip className="size-3 shrink-0" />
              <span className="truncate">{f.name ?? "Attachment"}</span>
            </a>
          ))}
        </div>
      </div>
      {h.dueOn && (
        <Badge tone={soon ? "warning" : h.dueOn < today ? "neutral" : "info"} className="self-start">
          {dueLabel(h.dueOn, today).replace(/^\w/, (c) => c.toUpperCase())}
        </Badge>
      )}
    </div>
  );
}
