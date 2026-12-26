"use client";
import * as React from "react";
import { Eye } from "lucide-react";
import { VISIT_REASONS, VisitReason } from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Textarea, cn } from "@erp/ui";
import { isApiError, reasonHeader } from "@/lib/api";

const KEY = (schoolId: string) => `erp.console.reason.${schoolId}`;

function readReason(schoolId: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(KEY(schoolId));
  } catch {
    return null;
  }
}

/**
 * Opening a school's own data from the console needs a reason, which the
 * school sees in its visits log (Lock 1). The reason is asked once and kept
 * for this school while the tab is open; "Change" asks again.
 */
export function useVisitReason(schoolId: string) {
  const [reason, setReason] = React.useState<string | null>(() => readReason(schoolId));
  const [asking, setAsking] = React.useState<{ resolve: (r: string | null) => void } | null>(null);

  const remember = React.useCallback(
    (r: string | null) => {
      setReason(r);
      try {
        if (r) window.sessionStorage.setItem(KEY(schoolId), r);
        else window.sessionStorage.removeItem(KEY(schoolId));
      } catch {
        // private mode: keep it in memory only
      }
    },
    [schoolId],
  );

  const ask = React.useCallback(() => new Promise<string | null>((resolve) => setAsking({ resolve })), []);

  /** Run a call that opens the school's data, with the reason header; asks first when there's no reason yet. */
  const withReason = React.useCallback(
    async <T,>(fn: (headers: Record<string, string>) => Promise<T>): Promise<T | null> => {
      const r = reason ?? (await ask());
      if (!r) return null;
      try {
        return await fn(reasonHeader(r));
      } catch (e) {
        if (isApiError(e, "REASON_REQUIRED")) remember(null);
        throw e;
      }
    },
    [reason, ask, remember],
  );

  const dialog = (
    <ReasonDialog
      open={Boolean(asking)}
      initial={reason ?? ""}
      onDone={(r) => {
        if (r) remember(r);
        asking?.resolve(r);
        setAsking(null);
      }}
    />
  );

  return { reason, withReason, ask, forget: () => remember(null), change: async () => Boolean(await ask()), dialog };
}

function ReasonDialog({ open, initial, onDone }: { open: boolean; initial: string; onDone: (r: string | null) => void }) {
  const [text, setText] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [lastOpen, setLastOpen] = React.useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setText(initial);
      setError(null);
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = VisitReason.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Say why, in a few words.");
    onDone(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onDone(null)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <div className="mb-1 flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
              <Eye className="size-5" />
            </div>
            <DialogTitle>Why are you opening this school?</DialogTitle>
            <DialogDescription>The school&apos;s admins see this reason, with your name and the time, in their visits log.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {VISIT_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setText(r);
                  setError(null);
                }}
                className={cn("rounded-full border px-3 py-1.5 text-xs transition hover:bg-muted", text === r && "border-primary-ink bg-primary-soft text-primary-soft-foreground")}
              >
                {r}
              </button>
            ))}
          </div>
          <Field label="Reason" error={error}>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder="For example: the principal asked why a teacher can't see fees"
              autoFocus
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onDone(null)}>
              Cancel
            </Button>
            <Button type="submit">Continue</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Opened for: <reason> · Change", above anything that shows a school's own data. */
export function ReasonBar({ reason, onChange }: { reason: string; onChange: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed bg-muted/40 px-3.5 py-2.5 text-sm">
      <Eye className="size-4 text-muted-foreground" />
      <span className="text-muted-foreground">Opened for:</span>
      <span className="min-w-0 flex-1 truncate font-medium">{reason}</span>
      <button type="button" onClick={onChange} className="text-xs font-medium text-primary-ink hover:underline">
        Change reason
      </button>
    </div>
  );
}
