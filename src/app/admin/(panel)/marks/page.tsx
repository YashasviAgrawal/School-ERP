import Link from "next/link";
import { AlertTriangle, ArrowRight, Award, CalendarRange, ClipboardCheck, FileText, Scale, Send } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getSettings } from "@/server/core/settings";
import { allTests, examList } from "@/server/modules/assessments/results";
import { publishReadiness } from "@/server/modules/assessments/marks";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { fmtDate, todayISO } from "@/lib/dates";
import { EXAM_BADGE, SHEET_BADGE } from "@/lib/grades";

export const metadata = { title: "Marks & results" };

export default async function MarksHome() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("marks")) return <ModuleOff name="Marks" />;
  if (!ctx.perms.has("marks.publish") && !ctx.perms.has("marks.verify")) return <NoAccess what="marks and results" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarRange} title="No session yet" description="Create an academic session first." />;
  const today = todayISO(ctx.school.timeZone);
  const { tests, exams, settings, readiness } = await withAdmin(async (tx) => {
    const [tests, exams, settings] = await Promise.all([allTests(tx, ctx.school.id, session.id), examList(tx, ctx.school.id, session.id), getSettings(tx, ctx.school.id)]);
    const readiness = await Promise.all(exams.filter((e) => e.status === "scheduled").map((e) => publishReadiness(tx, ctx.school.id, e.id)));
    return { tests, exams, settings, readiness };
  });
  const verifyStep = settings["marks.verifyStep"];
  const officePublishes = settings["marks.testResultsPublishedBy"] === "admin";
  const toCheck = verifyStep ? tests.filter((t) => t.status === "submitted") : [];
  const toPublish = officePublishes ? tests.filter((t) => t.status === (verifyStep ? "verified" : "submitted")) : [];
  const overdue = tests.filter((t) => t.status === "open" && t.date < today);
  const examsReady = readiness.map((r) => ({ exam: r.exam, ready: r.sections.filter((s) => s.ready), waiting: r.sections.filter((s) => !s.ready && !s.published) })).filter((r) => r.ready.length);
  const queue = [...toCheck, ...toPublish].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Marks & results"
        description={`Test results are published by ${officePublishes ? "the office" : "each subject teacher"}${verifyStep ? `, after the ${settings["marks.verifyBy"] === "class_teacher" ? "class teacher" : "exam coordinator"} checks them` : ""}. Exam results are published here, class by class.`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/marks/grading">
                <Scale /> Grading scale
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/marks/reportcards">
                <FileText /> Report cards
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {verifyStep && <StatCard label="Waiting to be checked" value={toCheck.length} icon={ClipboardCheck} tone={toCheck.length ? "warning" : "success"} />}
        <StatCard label="Exam classes ready to publish" value={examsReady.reduce((a, r) => a + r.ready.length, 0)} icon={Send} tone="info" />
        {officePublishes && <StatCard label="Tests ready to publish" value={toPublish.length} icon={Send} tone={toPublish.length ? "info" : "success"} />}
        <StatCard label="Test marks overdue" value={overdue.length} icon={AlertTriangle} tone={overdue.length ? "danger" : "success"} hint="Held, but marks not submitted" />
        <StatCard label="Exams with results out" value={`${exams.filter((e) => e.status === "results_out").length} / ${exams.length}`} icon={Award} tone="success" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section>
          <h2 className="mb-2 text-sm font-semibold">Waiting for you</h2>
          {!examsReady.length && !queue.length ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing to check or publish right now.</div>
          ) : (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-soft">
              {examsReady.map((r) => (
                <li key={r.exam.id}>
                  <Link href={`/admin/exams/${r.exam.id}/marks`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-muted/50">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info">
                      <Send className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{r.exam.name} results</p>
                      <p className="truncate text-xs text-muted-foreground">
                        Ready: {r.ready.map((s) => s.label).join(", ")}
                        {r.waiting.length > 0 && ` · waiting: ${r.waiting.length} more`}
                      </p>
                    </div>
                    <Badge tone="info">Publish</Badge>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {queue.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/marks/${t.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-muted/50">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: t.color }}>
                      <ClipboardCheck className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {t.subject}: {t.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Class {t.sectionLabel} · {fmtDate(t.date, "dayMonth")} · {t.createdBy ?? ""}
                      </p>
                    </div>
                    <Badge tone={SHEET_BADGE[t.status].tone}>{t.status === "submitted" && verifyStep ? "Check" : "Publish"}</Badge>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {overdue.length > 0 && (
            <>
              <h2 className="mb-2 mt-6 text-sm font-semibold">Marks overdue</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-soft">
                {overdue.slice(0, 8).map((t) => (
                  <li key={t.id}>
                    <Link href={`/admin/marks/${t.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition hover:bg-muted/50">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium">Class {t.sectionLabel}</span> · {t.subject}: {t.title}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t.entered}/{t.strength} · {fmtDate(t.date, "dayMonth")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <aside>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Exams</h2>
            {ctx.perms.has("exams.manage") && (
              <Link href="/admin/exams" className="text-xs font-medium text-primary hover:underline">
                All exams
              </Link>
            )}
          </div>
          {!exams.length ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No exams this session yet.</div>
          ) : (
            <ul className="space-y-2">
              {exams.map((e) => {
                const b = EXAM_BADGE[e.status];
                return (
                  <li key={e.id}>
                    <Link href={`/admin/exams/${e.id}/${e.status === "results_out" ? "results" : "marks"}`} className="block rounded-xl border bg-card p-4 shadow-soft transition hover:shadow-lifted">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium">{e.name}</p>
                        <Badge tone={b.tone} dot>
                          {b.label}
                        </Badge>
                      </div>
                      {e.status !== "draft" && (
                        <>
                          <Progress value={e.sheets.total ? (e.sheets.published / e.sheets.total) * 100 : 0} className="mt-3 h-1.5" />
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            {e.sheets.published} of {e.sheets.total} sheets published
                          </p>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
