import Link from "next/link";
import { CalendarRange, ClipboardList, PenLine, Send } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { allTests, testChoices } from "@/server/modules/assessments/results";
import { getSettings } from "@/server/core/settings";
import { structureOverview } from "@/server/core/academics/structure";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExportButton } from "@/components/common/bulk";
import { NavSelect } from "@/components/common/nav-select";
import { NewTestButton, TestMenu } from "@/components/marks/test-form";
import { fmtDate, todayISO } from "@/lib/dates";
import { SHEET_BADGE, fmtMarks } from "@/lib/grades";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Class tests" };

export default async function TestsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("tests")) return <ModuleOff name="Class tests" />;
  if (!ctx.perms.has("tests.create") && !ctx.perms.has("marks.publish")) return <NoAccess what="class tests" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const sectionId = isUuid(sp.section) ? sp.section : undefined;
  const today = todayISO(ctx.school.timeZone);
  const [tests, choices, settings, structure] = await withAdmin((tx) =>
    Promise.all([
      allTests(tx, ctx.school.id, session.id, { sectionId }),
      testChoices(tx, ctx.school.id, session.id, ctx.perms),
      getSettings(tx, ctx.school.id),
      structureOverview(tx, ctx.school.id, session.id),
    ]),
  );
  const all = tests;
  const toPublish = all.filter((t) => t.status === (settings["marks.verifyStep"] ? "verified" : "submitted")).length;
  const notIn = all.filter((t) => t.status === "open" && t.date <= today).length;

  const groups = structure
    .filter((c) => c.sections.length)
    .map((c) => ({ label: c.name, options: c.sections.map((s) => ({ value: s.id, label: `Class ${c.shortName}-${s.name}`, href: `/admin/tests?section=${s.id}` })) }));

  return (
    <div>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Class tests"
        description={`Unit and class tests set by teachers. Results are published by ${settings["marks.testResultsPublishedBy"] === "teacher" ? "the subject teacher" : "the office"}${settings["marks.verifyStep"] ? " after they're checked" : ""}.`}
        actions={
          <>
            <ExportButton href={`/admin/tests/export${sectionId ? `?section=${sectionId}` : ""}`} />
            {ctx.perms.has("tests.create") && <NewTestButton choices={choices} today={today} />}
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Tests this session" value={all.length} icon={ClipboardList} />
        <StatCard label="Marks not in yet" value={notIn} icon={PenLine} tone={notIn ? "warning" : "success"} hint="Held, but not submitted" />
        <StatCard label="Ready to publish" value={toPublish} icon={Send} tone={toPublish ? "info" : "success"} />
      </div>

      <div className="mb-3 flex items-center gap-2">
        <NavSelect
          value={sectionId ?? "all"}
          label="Class"
          className="w-48"
          groups={[{ label: "", options: [{ value: "all", label: "All classes", href: "/admin/tests" }] }, ...groups]}
        />
      </div>

      {!all.length ? (
        <EmptyState icon={ClipboardList} title="No tests yet" description="Tests teachers add from their app show up here, with their marks." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Date</TH>
              <TH>Class</TH>
              <TH>Test</TH>
              <TH className="text-right">Out of</TH>
              <TH className="text-right">Marks in</TH>
              <TH>Status</TH>
              <TH>Set by</TH>
              <TH />
            </TR>
          </THead>
          <TBody>
            {all.map((t) => {
              const b = t.date > today && t.status === "open" ? { tone: "info" as const, label: "Upcoming" } : SHEET_BADGE[t.status];
              return (
                <TR key={t.id}>
                  <TD className="whitespace-nowrap tabular-nums">{fmtDate(t.date, "dayMonth")}</TD>
                  <TD className="font-medium">{t.sectionLabel}</TD>
                  <TD>
                    <Link href={`/admin/marks/${t.id}`} className="group flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                      <span>
                        <span className="font-medium group-hover:text-primary group-hover:underline">{t.title}</span>
                        <span className="block text-xs text-muted-foreground">{t.subject}</span>
                      </span>
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{fmtMarks(t.maxMarks)}</TD>
                  <TD className="text-right tabular-nums">
                    {t.entered}
                    <span className="text-muted-foreground">/{t.strength}</span>
                  </TD>
                  <TD>
                    <Badge tone={b.tone}>{b.label}</Badge>
                  </TD>
                  <TD className="text-sm text-muted-foreground">{t.createdBy ?? "–"}</TD>
                  <TD className="text-right">
                    {t.status !== "published" && ctx.perms.has("tests.create") && (
                      <TestMenu
                        surface="admin"
                        today={today}
                        choices={choices}
                        test={{ id: t.id, sectionId: t.sectionId, subjectId: t.subjectId, title: t.title, date: t.date, maxMarks: t.maxMarks, passingMarks: t.passingMarks, syllabus: t.syllabus, sectionLabel: t.sectionLabel, subject: t.subject, color: t.color }}
                      />
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
