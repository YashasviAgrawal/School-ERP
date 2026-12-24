"use client";
import { History, Trash2 } from "lucide-react";
import { Button } from "@erp/ui";
import { formatDateTime } from "@/lib/format";

/**
 * A draft brought back when the form opened: when it was typed, what it
 * couldn't keep (files, marks changed since), and Discard.
 */
export function DraftNote({ savedAt, files = 0, skipped = 0, onDiscard }: { savedAt: string; files?: number; skipped?: number; onDiscard: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-info/20 bg-info-soft px-3.5 py-2.5 text-sm">
      <History className="size-4 shrink-0 text-info" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">What you typed on {formatDateTime(savedAt)} and didn&apos;t save is back.</span>
        {files > 0 && <span className="text-muted-foreground"> Files aren&apos;t kept with it: attach them again.</span>}
        {skipped > 0 && (
          <span className="text-muted-foreground">
            {" "}
            {skipped === 1
              ? "1 mark was changed by someone else since, so it shows theirs."
              : `${skipped} marks were changed by someone else since, so they show theirs.`}
          </span>
        )}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
        <Trash2 className="size-4" /> Discard it
      </Button>
    </div>
  );
}
