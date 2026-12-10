import Link from "next/link";
import { ArrowRight, CalendarRange, Grid3x3 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listStructures } from "@/server/modules/fees/setup";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NavSelect } from "@/components/common/nav-select";
import { inr } from "@/components/fees/bits";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Fee structures" };

export default async function StructuresPage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.manage")) return <NoAccess what="fee structures" />;
  const session = ctx.sessions.find((s) => s.id === sp.session) ?? ctx.session;
  if (!session) return <EmptyState icon={Grid3x3} title="No session yet" description="Create the academic session first, then set up its fees." />;
  const rows = await withAdmin((tx) => listStructures(tx, ctx.school.id, session.id));
  const q = session.id === ctx.session?.id ? "" : `?session=${session.id}`;
  const published = rows.filter((r) => r.structure?.status === "published").length;
  const drafts = rows.filter((r) => r.structure?.status === "draft").length;

  return (
    <div>
      <PageHeader
        eyebrow={`Fees · ${session.name}`}
        title="Fee structures"
        description="Each class's instalments, due dates and amounts. Parents see a class's fees once you publish it."
        actions={
          ctx.sessions.length > 1 ? (
            <NavSelect
              label="Session"
              className="w-40"
              value={session.id}
              groups={[{ label: "", options: ctx.sessions.map((s) => ({ value: s.id, label: s.name, href: s.id === ctx.session?.id ? "/admin/fees/structures" : `/admin/fees/structures?session=${s.id}` })) }]}
            />
          ) : undefined
        }
      />
      {rows.length ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {published} published · {drafts} in draft · {rows.length - published - drafts} not started
          </p>
          <Card className="overflow-hidden">
            <Table data-testid="structures">
              <THead>
                <TR>
                  <TH>Class</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Instalments</TH>
                  <TH className="text-right">Year (returning student)</TH>
                  <TH className="text-right">Students</TH>
                  <TH className="w-10" />
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.classId} className="group">
                    <TD className="font-medium">
                      <Link href={`/admin/fees/structures/${r.classId}${q}`} className="hover:text-primary">
                        {r.className}
                      </Link>
                    </TD>
                    <TD>
                      {r.structure?.status === "published" ? (
                        <Badge tone="success">Published {r.structure.publishedAt ? fmtDate(r.structure.publishedAt, "short") : ""}</Badge>
                      ) : r.structure ? (
                        <Badge tone="warning">Draft</Badge>
                      ) : (
                        <span className="text-sm text-muted-foreground">Not started</span>
                      )}
                    </TD>
                    <TD className="text-right tabular-nums">{r.structure?.instalments || "-"}</TD>
                    <TD className="text-right tabular-nums font-medium">{r.structure?.yearTotal ? inr(r.structure.yearTotal) : "-"}</TD>
                    <TD className="text-right tabular-nums text-muted-foreground">{r.students}</TD>
                    <TD>
                      <Link href={`/admin/fees/structures/${r.classId}${q}`} aria-label={`Open ${r.className}`} className="text-muted-foreground group-hover:text-primary">
                        <ArrowRight className="size-4" />
                      </Link>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarRange className="size-3.5" /> Build one class, then copy it to the others from inside the class and change only what differs.
          </p>
        </>
      ) : (
        <EmptyState icon={Grid3x3} title="No classes yet" description="Add classes under Academics first; each gets its own fee structure." />
      )}
    </div>
  );
}
