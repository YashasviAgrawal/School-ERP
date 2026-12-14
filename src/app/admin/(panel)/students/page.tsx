import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, SearchX, UserPlus, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { contactVisibility, listStudents, sectionOptions, studentCounts, type StudentFilters } from "@/server/core/people/students";
import { getSettings } from "@/server/core/settings";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { ClassFilter, StudentTable } from "@/components/people/student-table";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Students" };

type Search = { q?: string; status?: string; class?: string; section?: string; page?: string };

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.view")) return <NoAccess what="students" />;
  const scope = ctx.perms.sections("students.view");
  const status = (["active", "left", "alumni", "unplaced"] as const).find((s) => s === sp.status) ?? "active";
  const filters: StudentFilters = { q: sp.q, status, classId: sp.class, sectionId: sp.section, page: Number(sp.page) || 1, pageSize: 25 };
  const sessionId = ctx.session?.id ?? null;

  const data = await withAdmin(async (tx) => {
    const [list, counts, sections, settings] = await Promise.all([
      listStudents(tx, ctx.school.id, sessionId, scope, filters),
      studentCounts(tx, ctx.school.id, sessionId, scope),
      sessionId ? sectionOptions(tx, ctx.school.id, sessionId) : [],
      getSettings(tx, ctx.school.id),
    ]);
    return { list, counts, sections, settings };
  });
  const canContact = contactVisibility(ctx.perms, data.settings["privacy.hideGuardianContactsFromTeachers"]);
  const sections = scope === "all" ? data.sections : data.sections.filter((s) => scope.includes(s.id));
  const canManage = ctx.perms.has("students.manage") && !ctx.readOnly;
  const canImport = ctx.perms.has("students.import") && canManage;
  const rows = data.list.rows.map((r) => ({
    id: r.id,
    name: r.name,
    admissionNo: r.admissionNo,
    photo: r.photo,
    status: r.status,
    classLabel: r.classLabel,
    rollNumber: r.rollNumber,
    guardian: r.guardian ? { name: r.guardian.name, relation: r.guardian.relation, mobile: canContact(r.sectionId) ? r.guardian.mobile : null } : null,
    guardianCount: r.guardianCount,
    appActive: r.appActive,
  }));

  const params = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: sp.q, status: sp.status, class: sp.class, section: sp.section, page: sp.page, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return p.size ? `?${p}` : "";
  };
  const base = `/admin/students${params({})}`;
  const exportHref = `/admin/students/export${params({ page: undefined })}`;
  const pages = Math.max(1, Math.ceil(data.list.total / data.list.pageSize));
  const page = data.list.page;
  const totalStudents = data.counts.active + data.counts.left + data.counts.alumni;
  const filtered = !!(sp.q || sp.class || sp.section);

  const tabs = [
    { key: "active", label: "Active", n: data.counts.active },
    ...(scope === "all" && data.counts.unplaced ? [{ key: "unplaced", label: "Not in a class", n: data.counts.unplaced }] : []),
    { key: "left", label: "Left", n: data.counts.left },
    { key: "alumni", label: "Alumni", n: data.counts.alumni },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={ctx.session ? `Students · ${ctx.session.name}` : "Students"}
        title="Students"
        description={scope === "all" ? "Everyone on the school register. Search by name, admission no. or a parent's mobile." : "Students of the sections you teach."}
        actions={
          <>
            {totalStudents > 0 && (
              <Button variant="outline" asChild>
                <a href={exportHref}>
                  <Download /> Export
                </a>
              </Button>
            )}
            {canImport && (
              <Button variant="outline" asChild>
                <Link href="/admin/students/import">
                  <FileSpreadsheet /> Import
                </Link>
              </Button>
            )}
            {canManage && (
              <Button asChild>
                <Link href="/admin/students/new">
                  <UserPlus /> Admit student
                </Link>
              </Button>
            )}
          </>
        }
      />

      {totalStudents === 0 && scope === "all" ? (
        <div className="rounded-2xl border bg-card shadow-soft">
          <EmptyState
            icon={Users}
            title="No students yet"
            description="The quickest start is the Excel template: fill one row per student with the parents' mobile numbers, and every parent gets their login at once."
            action={
              canManage && (
                <div className="flex flex-wrap justify-center gap-2">
                  {canImport && (
                    <Button asChild>
                      <Link href="/admin/students/import">
                        <FileSpreadsheet /> Import from Excel
                      </Link>
                    </Button>
                  )}
                  <Button variant="outline" asChild>
                    <Link href="/admin/students/new">
                      <UserPlus /> Admit one student
                    </Link>
                  </Button>
                </div>
              )
            }
          />
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <nav className="flex flex-wrap gap-1.5" aria-label="Student status">
              {tabs.map((t) => (
                <Link
                  key={t.key}
                  href={`/admin/students${params({ status: t.key === "active" ? undefined : t.key, page: undefined })}`}
                  scroll={false}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition hover:bg-muted",
                    status === t.key && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
                    t.key === "unplaced" && status !== t.key && "border-warning/40 text-[color-mix(in_oklch,var(--warning)_75%,black)]",
                  )}
                >
                  {t.label} <span className="tabular-nums text-xs opacity-70">{t.n}</span>
                </Link>
              ))}
            </nav>
            <div className="flex flex-col gap-2 sm:flex-row">
              {sections.length > 0 && <ClassFilter sections={sections} classId={sp.class ?? ""} sectionId={sp.section ?? ""} base={base} />}
              <UrlSearch placeholder="Name, adm. no. or mobile" />
            </div>
          </div>

          {rows.length ? (
            <StudentTable rows={rows} sections={sections} canManage={canManage} exportHref={exportHref} today={todayISO(ctx.school.timeZone)} />
          ) : (
            <div className="rounded-2xl border bg-card shadow-soft">
              <EmptyState
                compact
                icon={SearchX}
                title={filtered ? "No students match" : status === "unplaced" ? "Everyone is in a class" : `No ${status === "active" ? "active" : status} students`}
                description={filtered ? "Try another name, or clear the class filter." : undefined}
                action={
                  filtered && (
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/admin/students${params({ q: undefined, class: undefined, section: undefined, page: undefined })}`}>Clear filters</Link>
                    </Button>
                  )
                }
              />
            </div>
          )}

          {data.list.total > 0 && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
              <p className="tabular-nums">
                {(page - 1) * data.list.pageSize + 1}–{Math.min(page * data.list.pageSize, data.list.total)} of {data.list.total}
              </p>
              {pages > 1 && (
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon-sm" asChild disabled={page <= 1} aria-disabled={page <= 1}>
                    <Link href={`/admin/students${params({ page: String(Math.max(1, page - 1)) })}`} aria-label="Previous page" className={cn(page <= 1 && "pointer-events-none opacity-50")}>
                      <ChevronLeft />
                    </Link>
                  </Button>
                  <span className="px-2 tabular-nums">
                    Page {page} of {pages}
                  </span>
                  <Button variant="outline" size="icon-sm" asChild>
                    <Link href={`/admin/students${params({ page: String(Math.min(pages, page + 1)) })}`} aria-label="Next page" className={cn(page >= pages && "pointer-events-none opacity-50")}>
                      <ChevronRight />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
