"use client";
import * as React from "react";
import { Download, FileArchive, Loader2 } from "lucide-react";
import { EXPORT_KEEP_DAYS, type PlatformSchoolDetail, type SchoolExportLink, type SchoolExportStatus, type SchoolExportView } from "@erp/contracts";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note, formatBytes } from "../bits";
import { ErrorState, ListSkeleton, RequireRole } from "../page-state";
import type { VisitReasonApi } from "./visit-data";

const STATUS: Record<SchoolExportStatus, { label: string; cls: string }> = {
  queued: { label: "Waiting", cls: "bg-muted text-muted-foreground" },
  running: { label: "Being made", cls: "bg-info-soft text-info" },
  ready: { label: "Ready", cls: "bg-success-soft text-success" },
  failed: { label: "Failed", cls: "bg-danger-soft text-danger" },
  expired: { label: "Deleted", cls: "bg-muted text-muted-foreground" },
};

export function SchoolExports({ school, visit }: { school: PlatformSchoolDetail; visit: VisitReasonApi }) {
  return (
    <RequireRole roles={["super_admin"]}>
      <Exports school={school} visit={visit} />
    </RequireRole>
  );
}

function Exports({ school, visit }: { school: PlatformSchoolDetail; visit: VisitReasonApi }) {
  const { data, error, reload } = useApi<SchoolExportView[]>(`/platform/schools/${school.id}/exports`);
  const [busy, setBusy] = React.useState<string | null>(null);
  const working = data?.some((e) => e.status === "queued" || e.status === "running");

  // while one is being made, look again every few seconds
  React.useEffect(() => {
    if (!working) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [working, reload]);

  const start = async () => {
    setBusy("new");
    try {
      const r = await visit.withReason((headers) => api.post<SchoolExportView>(`/platform/schools/${school.id}/exports`, {}, { headers }));
      if (r) {
        toast.success("The export is being made. It shows here when ready.");
        reload();
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const download = async (e: SchoolExportView) => {
    setBusy(e.id);
    try {
      const link = await visit.withReason((headers) => api.get<SchoolExportLink>(`/platform/schools/${school.id}/exports/${e.id}/download`, { headers }));
      if (link) window.location.assign(link.url);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle>Export the school&apos;s data</CardTitle>
          <CardDescription className="mt-1 max-w-2xl">
            For a school that leaves or asks for a copy: one ZIP with a spreadsheet for each kind of record, everyone in the school with their role, and its
            files. Passwords and sign-in codes are never included. Each export is kept for {EXPORT_KEEP_DAYS} days.
          </CardDescription>
        </div>
        <Button onClick={() => void start()} loading={busy === "new"} disabled={working}>
          <FileArchive /> Export data
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <Note tone="warning">Asking for and downloading an export are both written to the school&apos;s visits log with your reason.</Note>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <ListSkeleton rows={2} />
        ) : data.length === 0 ? (
          <EmptyState icon={FileArchive} title="No exports yet" compact />
        ) : (
          <ul className="divide-y rounded-xl border">
            {data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 p-3.5">
                <div className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  {e.status === "queued" || e.status === "running" ? <Loader2 className="size-4 animate-spin" /> : <FileArchive className="size-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {formatDate(e.createdAt)}
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS[e.status].cls)}>{STATUS[e.status].label}</span>
                    {e.size !== null && <span className="text-xs font-normal text-muted-foreground">{formatBytes(e.size)}</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {e.requestedBy ?? "Someone"}: {e.reason}
                    {e.status === "ready" && e.expiresAt && ` · deleted ${formatDate(e.expiresAt)}`}
                    {e.status === "failed" && e.error && ` · ${e.error}`}
                    {(e.status === "queued" || e.status === "running") && ` · asked ${timeAgo(e.createdAt).toLowerCase()}`}
                  </div>
                </div>
                {e.status === "ready" && (
                  <Button size="sm" variant="outline" loading={busy === e.id} onClick={() => void download(e)}>
                    <Download /> Download
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
