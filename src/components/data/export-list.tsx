"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Clock, Download, FileArchive, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { ExportItem } from "./export-items";

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Exports made for one school, newest first; refreshes itself while one is being made. */
export function ExportList({ items, downloadBase, timeZone }: { items: ExportItem[]; downloadBase: string; timeZone: string }) {
  const router = useRouter();
  const busy = items.some((i) => i.status === "pending" || i.status === "running");
  const seen = React.useRef(new Map(items.map((i) => [i.id, i.status])));

  React.useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(t);
  }, [busy, router]);

  // say so when one being watched becomes ready
  React.useEffect(() => {
    for (const i of items) {
      const before = seen.current.get(i.id);
      if ((before === "pending" || before === "running") && i.status === "ready") toast.success("The export is ready", { description: "Download it below." });
      if ((before === "pending" || before === "running") && i.status === "failed") toast.error("The export couldn't be made", { description: i.error ?? undefined });
      seen.current.set(i.id, i.status);
    }
  }, [items]);

  if (!items.length)
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed px-6 py-10 text-center">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <FileArchive className="size-5" />
        </span>
        <p className="mt-3 text-sm font-medium">No exports yet</p>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">An export is ready in a minute or two and can be downloaded for 7 days.</p>
      </div>
    );

  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card" data-testid="export-list">
      {items.map((i) => {
        const making = i.status === "pending" || i.status === "running";
        const Icon = making ? Loader2 : i.status === "ready" ? FileArchive : i.status === "failed" ? AlertTriangle : Clock;
        return (
          <li key={i.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center" data-status={i.status}>
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-xl",
                making && "bg-primary/10 text-primary",
                i.status === "ready" && "bg-success-soft text-success",
                i.status === "failed" && "bg-danger-soft text-danger",
                i.status === "expired" && "bg-muted text-muted-foreground",
              )}
            >
              <Icon className={cn("size-5", making && "animate-spin")} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                Full export · {fmtDateTime(i.createdAt, timeZone)}
                <span className="font-normal text-muted-foreground"> · by {i.surface === "platform" ? `${i.requestedByName} (VPS)` : i.requestedByName}</span>
              </p>
              <p className={cn("mt-0.5 text-xs", i.status === "failed" ? "text-danger" : "text-muted-foreground")}>
                {making && "Being made. This page updates by itself; it usually takes a minute."}
                {i.status === "ready" &&
                  [
                    i.sizeBytes != null ? fmtBytes(i.sizeBytes) : null,
                    i.tables != null ? `${i.tables} tables, ${i.rows?.toLocaleString("en-IN")} rows` : null,
                    i.files != null ? `${i.files} file${i.files === 1 ? "" : "s"}` : null,
                    i.expiresAt ? `available until ${fmtDate(i.expiresAt, "dayMonth")}` : null,
                    i.downloads ? `downloaded ${times(i.downloads)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                {i.status === "expired" && `Expired${i.expiresAt ? ` on ${fmtDate(i.expiresAt, "dayMonth")}` : ""}. Make a new one when you need it.`}
                {i.status === "failed" && `Couldn't be made: ${i.error ?? "unknown error"}. Try again, or contact VPS support.`}
              </p>
              {i.reason && <p className="mt-0.5 truncate text-xs text-muted-foreground">Reason: {i.reason}</p>}
            </div>
            {i.status === "ready" && (
              <Button asChild size="sm" variant="outline" className="shrink-0 self-start sm:self-center">
                <a href={`${downloadBase}${i.id}`} download>
                  <Download /> Download ZIP
                </a>
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
