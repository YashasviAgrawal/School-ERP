/** Shapes export rows for the export list (a server-side helper; the list itself is a client component). */
export type ExportItem = {
  id: string;
  status: "pending" | "running" | "ready" | "failed" | "expired";
  requestedByName: string;
  surface: "admin" | "platform";
  reason: string | null;
  createdAt: string;
  expiresAt: string | null;
  sizeBytes: number | null;
  downloads: number;
  error: string | null;
  tables: number | null;
  rows: number | null;
  files: number | null;
};

/** Plain data for the list (dates as strings). */
export function exportItems(rows: { id: string; status: ExportItem["status"]; requestedByName: string; surface: ExportItem["surface"]; reason: string | null; createdAt: Date; expiresAt: Date | null; sizeBytes: number | null; downloads: number; error: string | null; counts: { tables: Record<string, number>; files: number } | null }[]): ExportItem[] {
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    requestedByName: r.requestedByName,
    surface: r.surface,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt?.toISOString() ?? null,
    sizeBytes: r.sizeBytes,
    downloads: r.downloads,
    error: r.error,
    tables: r.counts ? Object.keys(r.counts.tables).length : null,
    rows: r.counts ? Object.values(r.counts.tables).reduce((a, b) => a + b, 0) : null,
    files: r.counts?.files ?? null,
  }));
}
