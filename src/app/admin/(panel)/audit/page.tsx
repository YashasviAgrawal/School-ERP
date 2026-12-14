import Link from "next/link";
import { and, desc, eq, ilike, lt, or } from "drizzle-orm";
import { History } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { auditLogs } from "@/server/core/audit/schema";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { ExportButton } from "@/components/common/bulk";
import { UrlSearch } from "@/components/common/url-search";
import { AuditList } from "@/components/common/audit-list";

export const metadata = { title: "Audit log" };

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ q?: string; before?: string }> }) {
  const { q = "", before } = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("audit.view")) return <NoAccess what="the audit log" />;
  const limit = 50;
  const rows = await withAdmin((tx) =>
    tx
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.schoolId, ctx.school.id),
          q ? or(ilike(auditLogs.action, `%${q}%`), ilike(auditLogs.summary, `%${q}%`), ilike(auditLogs.actorName, `%${q}%`)) : undefined,
          before ? lt(auditLogs.createdAt, new Date(before)) : undefined,
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit + 1),
  );
  const page = rows.slice(0, limit);
  const next = rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null;
  const link = (b?: string) => {
    const p = new URLSearchParams({ ...(q && { q }), ...(b && { before: b }) });
    return `/admin/audit${p.size ? `?${p}` : ""}`;
  };
  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="Audit log"
        description="Every sensitive change at your school — including when VPS support looked at your data, and why."
        actions={<ExportButton href={`/admin/audit/export${q ? `?q=${encodeURIComponent(q)}` : ""}`} />}
      />
      <div className="mb-4">
        <UrlSearch placeholder="Search action, summary or person" />
      </div>
      {page.length ? (
        <>
          <AuditList rows={page} />
          <div className="mt-4 flex justify-end gap-2">
            {before && (
              <Button asChild variant="outline" size="sm">
                <Link href={link()}>Newest</Link>
              </Button>
            )}
            {next && (
              <Button asChild variant="outline" size="sm">
                <Link href={link(next)}>Older →</Link>
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-2xl border bg-card">
          <EmptyState icon={History} title="Nothing found" description={q ? "Try another search." : "Changes will appear here."} />
        </div>
      )}
    </div>
  );
}
