"use client";
import * as React from "react";
import Link from "next/link";
import { Ban, FileDown, Loader2, RotateCcw } from "lucide-react";
import { ApiError } from "@erp/api-client";
import { CancelReceiptBody, PAYMENT_MODE_LABEL, rupees, rupeesInWords, type FeeReceiptView } from "@erp/contracts";
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Skeleton, Textarea, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState } from "../page-state";
import { longDay } from "../attendance/shared";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Open a receipt's PDF in a new tab. The worker makes it a moment after the
 * money is taken, so this waits a little for a new one. The tab is opened
 * first, while the click still counts, so a popup blocker lets it through.
 */
export async function openReceiptPdf(id: string) {
  const tab = window.open("", "_blank");
  for (let tries = 0; tries < 12; tries++) {
    try {
      const { url } = await api.get<{ url: string }>(`/fees/receipts/${id}/pdf`);
      if (tab) tab.location.href = url;
      else window.location.href = url;
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "RECEIPT_NOT_READY") {
        await sleep(1000);
        continue;
      }
      tab?.close();
      toast.error(errorMessage(e));
      return false;
    }
  }
  tab?.close();
  toast.error("The receipt is still being made. Try again in a minute.");
  return false;
}

/** One receipt: what it paid for, its PDF, and cancelling it with a reason. */
export function ReceiptDialog({ id, onOpenChange, onChanged }: { id: string | null; onOpenChange: (open: boolean) => void; onChanged?: () => void }) {
  return (
    <Dialog open={Boolean(id)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">{id && <ReceiptBody id={id} onChanged={onChanged} />}</DialogContent>
    </Dialog>
  );
}

function ReceiptBody({ id, onChanged }: { id: string; onChanged?: () => void }) {
  const { can } = useSession();
  const { data: r, error, reload, setData } = useApi<FeeReceiptView>(`/fees/receipts/${id}`);
  const [cancelling, setCancelling] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [reasonError, setReasonError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"cancel" | "remake" | "pdf" | null>(null);

  // a new PDF is on its way (a new receipt, or one stamped cancelled): look again until it is ready
  const queued = r?.fileStatus === "queued";
  React.useEffect(() => {
    if (!queued) return;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [queued, reload, r]);

  if (error && !r) return <ErrorState error={error} onRetry={reload} />;
  if (!r)
    return (
      <div className="space-y-3" aria-busy="true">
        <DialogTitle className="sr-only">Receipt</DialogTitle>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24" />
        <Skeleton className="h-32" />
      </div>
    );

  const cancel = async () => {
    const c = check(CancelReceiptBody, { reason });
    if (!c.ok) return setReasonError(c.errors.reason ?? "Say why the receipt is cancelled.");
    setBusy("cancel");
    try {
      setData(await api.post<FeeReceiptView>(`/fees/receipts/${id}/cancel`, { reason }));
      setCancelling(false);
      toast.success(`Receipt ${r.number} cancelled`);
      onChanged?.();
    } catch (e) {
      setReasonError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const remake = async () => {
    setBusy("remake");
    try {
      setData(await api.post<FeeReceiptView>(`/fees/receipts/${id}/remake`));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const pdf = async () => {
    setBusy("pdf");
    await openReceiptPdf(id);
    setBusy(null);
  };

  const cancelled = r.status === "cancelled";
  const byInstalment = new Map<string, { head: string; amount: number }[]>();
  for (const l of r.lines) byInstalment.set(l.instalment, [...(byInstalment.get(l.instalment) ?? []), { head: l.head, amount: l.amount }]);

  return (
    <div className="space-y-5">
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="font-mono text-lg">{r.number}</DialogTitle>
          <Badge tone={cancelled ? "danger" : "success"} dot>
            {cancelled ? "Cancelled" : "Paid"}
          </Badge>
          {r.source === "online" && <Badge tone="info">Paid in the app</Badge>}
        </div>
        <DialogDescription>
          {r.session} · {longDay(r.paidOn)}
        </DialogDescription>
      </DialogHeader>

      <div className={cancelled ? "opacity-60" : undefined}>
        <p className={`text-3xl font-semibold tracking-tight tabular-nums ${cancelled ? "line-through" : ""}`}>{rupees(r.amount)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{rupeesInWords(r.amount)}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Student</dt>
          <dd className="font-medium">
            <Link href={`/fees/students/${r.student.id}`} className="hover:underline">
              {r.student.name}
            </Link>{" "}
            <span className="font-normal text-muted-foreground">
              · {r.student.admissionNo}
              {r.student.section ? ` · ${r.student.section}` : ""}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Paid by</dt>
          <dd>
            {PAYMENT_MODE_LABEL[r.mode]}
            {r.reference && <span className="block truncate font-mono text-xs text-muted-foreground">{r.reference}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{r.source === "online" ? "Paid by" : "Collected by"}</dt>
          <dd>{r.collectedByName}</dd>
        </div>
      </dl>

      <div className="overflow-hidden rounded-xl border">
        {[...byInstalment.entries()].map(([inst, lines]) => (
          <div key={inst} className="border-b px-3.5 py-2.5 last:border-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{inst}</p>
            {lines.map((l, i) => (
              <div key={i} className="mt-1 flex justify-between text-sm">
                <span>{l.head}</span>
                <span className="tabular-nums">{rupees(l.amount)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {r.note && <p className="rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm text-muted-foreground">{r.note}</p>}

      {cancelled && (
        <Note
          tone="danger"
          title={`Cancelled${r.cancelledAt ? ` ${formatDateTime(r.cancelledAt)}` : ""}${r.cancelledByName ? ` by ${r.cancelledByName}` : ""}`}
        >
          {r.cancelReason}
        </Note>
      )}

      {cancelling ? (
        <div className="space-y-3 rounded-xl border border-danger/30 bg-danger-soft/40 p-3.5">
          <Field label="Why is it cancelled?" error={reasonError} hint="The receipt keeps its number and shows as cancelled. The family owes the amount again.">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={2} className="min-h-16" autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelling(false)} disabled={busy === "cancel"}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => void cancel()} loading={busy === "cancel"}>
              Cancel receipt
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div>
            {r.canCancel && !cancelled && can("fees.cancel") && (
              <Button
                variant="ghost"
                className="text-danger hover:bg-danger-soft"
                onClick={() => {
                  setCancelling(true);
                  setReason("");
                  setReasonError(null);
                }}
              >
                <Ban /> Cancel receipt
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {r.fileStatus === "failed" && (can("fees.collect") || can("fees.cancel")) && (
              <Button variant="outline" onClick={() => void remake()} loading={busy === "remake"}>
                <RotateCcw /> Make the PDF again
              </Button>
            )}
            {r.fileStatus === "queued" ? (
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Making the PDF
              </span>
            ) : r.fileStatus === "ready" ? (
              <Button onClick={() => void pdf()} loading={busy === "pdf"}>
                <FileDown /> {cancelled ? "Open PDF" : "Print receipt"}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
