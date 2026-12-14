import Link from "next/link";
import { ArrowLeft, CalendarRange, FileText } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { structureOverview } from "@/server/core/academics/structure";
import { sectionReportCards, sectionsWithResults } from "@/server/modules/assessments/results";
import { EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NavSelect } from "@/components/common/nav-select";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Report cards" };

export default async function ReportCardsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("marks")) return <ModuleOff name="Marks" />;
  const scope = ctx.perms.has("marks.publish") ? "all" : ctx.perms.sections("reportcards.view");
  if (scope !== "all" && !scope.length) return <NoAccess what="report cards" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const [structure, withResults] = await withAdmin((tx) => Promise.all([structureOverview(tx, ctx.school.id, session.id), sectionsWithResults(tx, ctx.school.id, session.id)]));
  const groups = structure
    .map((c) => ({
      label: c.name,
      options: c.sections.filter((s) => scope === "all" || scope.includes(s.id)).map((s) => ({ value: s.id, label: `Class ${c.shortName}-${s.name}`, href: `/admin/marks/reportcards?section=${s.id}` })),
    }))
    .filter((g) => g.options.length);
  const allowed = groups.flatMap((g) => g.options.map((o) => o.value));
  // Open on the first class that has results, not an empty nursery class.
  const sectionId = isUuid(sp.section) && allowed.includes(sp.section) ? sp.section : (allowed.find((id) => withResults.has(id)) ?? allowed[0]);
  const data = sectionId ? await withAdmin((tx) => sectionReportCards(tx, ctx.school.id, sectionId)) : null;

  return (
    <div>
      <Link href="/admin/marks" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Marks & results
      </Link>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Report cards"
        description="A report card is ready once an exam's results are published for the class. Each one includes the earlier exams of the session."
        actions={sectionId && <NavSelect value={sectionId} label="Class" className="w-48" groups={groups} />}
      />
      {!data ? (
        <EmptyState icon={FileText} title="No classes" description="There are no classes this session yet." />
      ) : !data.exams.length ? (
        <EmptyState icon={FileText} title={`No results out for ${data.label} yet`} description="Report cards appear here once an exam's results are published for this class." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH className="w-14">Roll</TH>
              <TH>Student</TH>
              {data.exams.map((e) => (
                <TH key={e.id} className="text-right">
                  As of {e.name}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {data.students.map((s) => (
              <TR key={s.id}>
                <TD className="tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</TD>
                <TD>
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.admissionNo}</p>
                </TD>
                {data.exams.map((e) => (
                  <TD key={e.id} className="text-right">
                    <a
                      href={`/admin/marks/reportcard?student=${s.id}&exam=${e.id}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-primary transition hover:bg-primary/10"
                    >
                      <FileText className="size-4" /> PDF
                    </a>
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}
