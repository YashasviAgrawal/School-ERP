"use client";
import * as React from "react";
import Link from "next/link";
import { Ban, ExternalLink, FileBadge, Loader2, MoreHorizontal, RotateCcw, TriangleAlert } from "lucide-react";
import { CERTIFICATE_LABEL, CancelCertificate, type CertificateKind, type CertificateLink, type CertificatePage, type CertificateView } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Textarea,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ConfirmDialog } from "../confirm";
import { ErrorState, ListSkeleton } from "../page-state";

export const KIND_TONE: Record<CertificateKind, string> = {
  bonafide: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  transfer: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  character: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
};

/** Open a certificate's PDF in a new tab (the tab opens first, so it isn't taken for a pop-up). */
export async function openCertificate(c: Pick<CertificateView, "id">) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await api.get<CertificateLink>(`/certificates/${c.id}/url`);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

/**
 * Issued certificates, newest first: the whole school's or one student's.
 * A PDF is made by the worker a moment after issuing; the list checks back
 * every two seconds while any is still being made.
 */
export function CertificateList({
  studentId,
  kind,
  q,
  refreshKey,
  showStudent = !studentId,
  onCount,
}: {
  studentId?: string;
  kind?: CertificateKind;
  q?: string;
  refreshKey?: number;
  showStudent?: boolean;
  /** how many certificates the list has (once loaded), for the page's Excel button */
  onCount?: (n: number) => void;
}) {
  const query = { studentId, kind, q: q || undefined };
  const first = useApi<CertificatePage>("/certificates", query);
  const [more, setMore] = React.useState<CertificateView[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [cancelling, setCancelling] = React.useState<CertificateView | null>(null);
  const [reason, setReason] = React.useState("");
  const reload = first.reload;

  // a new filter or a new certificate starts again from the first page
  const key = `${studentId}|${kind}|${q}|${refreshKey}`;
  const [lastKey, setLastKey] = React.useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setMore([]);
    setNext(null);
  }
  React.useEffect(() => {
    if (refreshKey) reload();
  }, [refreshKey, reload]);

  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(first.data?.items ?? []), ...more].filter((c) => !seen.has(c.id) && seen.add(c.id));
  }, [first.data, more]);
  const cursor = more.length ? next : (first.data?.nextCursor ?? null);
  const making = items.some((c) => c.status === "queued");
  React.useEffect(() => {
    if (first.data) onCount?.(items.length);
  }, [first.data, items.length, onCount]);

  React.useEffect(() => {
    if (!making) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [making, reload]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<CertificatePage>("/certificates", { query: { ...query, cursor } });
      setMore((m) => [...m, ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const retry = async (c: CertificateView) => {
    try {
      await api.post(`/certificates/${c.id}/retry`);
      toast.success("Making the PDF again");
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (first.error) return <ErrorState error={first.error} onRetry={reload} />;
  if (!first.data) return <ListSkeleton className="p-4" rows={4} />;

  return (
    <Card className="overflow-hidden">
      {items.length === 0 ? (
        <EmptyState
          compact
          icon={FileBadge}
          title={q || kind ? "No certificates match" : "No certificates yet"}
          description={
            q || kind ? "Try another name or number." : "Bonafide, transfer and character certificates appear here once issued, each with its own number."
          }
        />
      ) : (
        <ul className="divide-y">
          {items.map((c) => {
            const cancelled = Boolean(c.cancelledAt);
            return (
              <li key={c.id} className={cn("flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center", cancelled && "bg-muted/30")}>
                <div
                  className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl text-xs font-bold", KIND_TONE[c.kind], cancelled && "opacity-50")}
                >
                  {c.number.split("/")[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("font-mono text-sm font-semibold", cancelled && "text-muted-foreground line-through")}>{c.number}</span>
                    <span className="text-sm text-muted-foreground">{CERTIFICATE_LABEL[c.kind]}</span>
                    {cancelled && <Badge tone="danger">Cancelled</Badge>}
                  </div>
                  <div className="mt-0.5 truncate text-sm">
                    {showStudent && (
                      <>
                        <Link href={`/students/${c.studentId}`} className="font-medium hover:underline">
                          {c.studentName}
                        </Link>
                        <span className="text-muted-foreground">
                          {" "}
                          · {[c.classLabel, c.admissionNo].filter(Boolean).join(" · ")}
                          {c.purpose ? " · " : ""}
                        </span>
                      </>
                    )}
                    {c.purpose && <span className="text-muted-foreground">{c.purpose}</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    Issued {formatDate(c.issuedAt)}
                    {c.issuedBy ? ` by ${c.issuedBy}` : ""}
                    {cancelled && c.cancelReason ? ` · Cancelled: ${c.cancelReason}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 sm:justify-end">
                  {c.status === "queued" ? (
                    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> Making the PDF
                    </span>
                  ) : c.status === "failed" ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 text-sm text-danger">
                        <TriangleAlert className="size-4" /> The PDF didn&apos;t make it
                      </span>
                      <Button variant="outline" size="sm" onClick={() => void retry(c)}>
                        <RotateCcw /> Try again
                      </Button>
                    </>
                  ) : (
                    <Button variant={cancelled ? "ghost" : "outline"} size="sm" onClick={() => void openCertificate(c)}>
                      <ExternalLink /> Open PDF
                    </Button>
                  )}
                  {!cancelled && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`More for ${c.number}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        {c.status === "ready" && (
                          <DropdownMenuItem onSelect={() => void openCertificate(c)}>
                            <ExternalLink /> Open PDF
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          tone="danger"
                          onSelect={() => {
                            setReason("");
                            setCancelling(c);
                          }}
                        >
                          <Ban /> Cancel certificate
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {cursor && (
        <div className="flex justify-center border-t p-3">
          <Button variant="outline" size="sm" onClick={() => void loadMore()} loading={loadingMore}>
            Show more
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelling)}
        onOpenChange={(v) => !v && setCancelling(null)}
        title={`Cancel ${cancelling?.number ?? ""}?`}
        description="The number stays used and the PDF is stamped CANCELLED, so a printed copy can be checked against it. Issue a new one if it was a mistake."
        confirmLabel="Cancel certificate"
        disabled={!CancelCertificate.safeParse({ reason }).success}
        onConfirm={async () => {
          if (!cancelling) return;
          await api.post(`/certificates/${cancelling.id}/cancel`, { reason });
          toast.success(`${cancelling.number} cancelled`);
          reload();
        }}
      >
        <Field label="Why" required>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={200}
            className="min-h-0"
            placeholder="e.g. Wrong date of birth on the certificate"
            aria-label="Why it's cancelled"
          />
        </Field>
        {cancelling?.kind === "transfer" && (
          <p className="text-xs text-muted-foreground">The student stays marked as left. Admit them again from their profile if they&apos;re staying.</p>
        )}
      </ConfirmDialog>
    </Card>
  );
}
