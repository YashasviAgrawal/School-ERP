import Link from "next/link";
import { History } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { listAudit } from "@/server/core/platform/console";
import { schools } from "@/server/core/platform/schema";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { AuditList } from "@/components/common/audit-list";
import { cn } from "@/lib/utils";

export const metadata = { title: "Audit log" };

export default async function PlatformAuditPage({ searchParams }: { searchParams: Promise<{ q?: string; school?: string; before?: string }> }) {
  const { q = "", school = "", before } = await searchParams;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.audit.view")) return <NoAccess what="the audit log" back="/platform" />;
  const { list, page } = await withSystem(
    async (tx) => ({
      list: await tx.select({ id: schools.id, name: schools.shortName, full: schools.name }).from(schools).orderBy(schools.name),
      page: await listAudit(tx, { q, schoolId: school || undefined, before }),
    }),
    ctx.user.id,
  );
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ ...(q && { q }), ...(school && { school }), ...(before && { before }) });
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/platform/audit${p.size ? `?${p}` : ""}`;
  };
  return (
    <div>
      <PageHeader title="Audit log" description="Who changed what, when — across every school and the platform itself." />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <UrlSearch placeholder="Search action, summary or person" />
        <div className="flex flex-wrap gap-1.5">
          <Link href={link({ school: undefined, before: undefined })} className={cn("rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted", !school && "border-primary/40 bg-primary/10 text-primary")}>
            All
          </Link>
          {list.map((s) => (
            <Link key={s.id} href={link({ school: s.id, before: undefined })} className={cn("rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted", school === s.id && "border-primary/40 bg-primary/10 text-primary")}>
              {s.name ?? s.full}
            </Link>
          ))}
        </div>
      </div>
      {page.rows.length ? (
        <>
          <AuditList rows={page.rows.map(({ log, schoolName }) => ({ ...log, schoolName }))} showSchool />
          <div className="mt-4 flex justify-end gap-2">
            {before && (
              <Button asChild variant="outline" size="sm">
                <Link href={link({ before: undefined })}>Newest</Link>
              </Button>
            )}
            {page.next && (
              <Button asChild variant="outline" size="sm">
                <Link href={link({ before: page.next })}>Older →</Link>
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-2xl border bg-card">
          <EmptyState icon={History} title="Nothing found" description="Try another search or school." />
        </div>
      )}
    </div>
  );
}
