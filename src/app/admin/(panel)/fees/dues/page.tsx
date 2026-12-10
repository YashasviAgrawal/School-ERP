import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { classFilters, duesList, type DuesView } from "@/server/modules/fees/view";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { ExportButton } from "@/components/common/bulk";
import { NavSelect } from "@/components/common/nav-select";
import { DuesTable } from "@/components/fees/dues-table";
import { todayISO } from "@/lib/dates";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Dues" };

const VIEWS: { key: DuesView; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "due", label: "Anything due" },
  { key: "all", label: "Everyone" },
];

export default async function DuesPage({ searchParams }: { searchParams: Promise<{ view?: string; class?: string; section?: string; q?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return <NoAccess what="fee dues" />;
  if (!ctx.session) return <EmptyState icon={ClipboardCheck} title="No session yet" />;
  const view = VIEWS.find((v) => v.key === sp.view)?.key ?? "due";
  const classId = isUuid(sp.class) ? sp.class : undefined;
  const sectionId = isUuid(sp.section) ? sp.section : undefined;
  const q = sp.q?.trim().slice(0, 60) || undefined;
  const today = todayISO(ctx.school.timeZone);
  const { rows, filters } = await withAdmin(async (tx) => ({
    rows: await duesList(tx, ctx.school.id, ctx.session!.id, { view, classId, sectionId, q }, today),
    filters: await classFilters(tx, ctx.school.id, ctx.session!.id),
  }));
  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ view: view === "due" ? undefined : view, class: classId, section: sectionId, q, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/admin/fees/dues${p.size ? `?${p}` : ""}`;
  };
  const exportHref = href({}).replace("/admin/fees/dues", "/admin/fees/dues/export");
  const opt = (h: string, label: string) => ({ value: h, label, href: h });
  const current = sectionId ? href({ section: sectionId, class: undefined }) : classId ? href({ class: classId, section: undefined }) : href({ class: undefined, section: undefined });

  return (
    <div>
      <PageHeader eyebrow={`Fees · ${ctx.session.name}`} title="Dues" description="Who still owes what. Tick students to remind their parents in the app, or export the list." actions={<ExportButton href={exportHref} />} />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <nav className="inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
            {VIEWS.map((v) => (
              <Link key={v.key} href={href({ view: v.key === "due" ? undefined : v.key })} className={cn("inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium transition hover:text-foreground", view === v.key && "bg-card text-foreground shadow-soft")}>
                {v.label}
              </Link>
            ))}
          </nav>
          <NavSelect
            label="Class"
            className="w-48"
            value={current}
            groups={[
              { label: "", options: [opt(href({ class: undefined, section: undefined }), "All classes")] },
              ...filters.map((c) => ({
                label: c.className,
                options: [opt(href({ class: c.classId, section: undefined }), `All of ${c.className}`), ...c.sections.map((s) => opt(href({ section: s.id, class: undefined }), s.name))],
              })),
            ]}
          />
        </div>
        <UrlSearch placeholder="Search by name or admission no." />
      </div>
      {rows.length ? (
        <DuesTable rows={rows} sessionId={ctx.session.id} canRemind={ctx.perms.has("fees.collect")} exportHref={exportHref} />
      ) : (
        <EmptyState icon={ClipboardCheck} title={view === "overdue" ? "Nobody is overdue" : view === "due" ? "Nothing is due" : "No students"} description={view === "all" ? "Students enrolled this session show here once their class has fees." : "Students with dues show here, the most overdue first."} />
      )}
    </div>
  );
}
