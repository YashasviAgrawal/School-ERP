import Link from "next/link";
import { Award, CalendarClock, CheckCircle2, ClipboardCheck, PenLine, Plus } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { teacherSheets, testChoices } from "@/server/modules/assessments/results";
import { MobileEmpty, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { SheetRow } from "@/components/marks/sheet-row";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "Marks" };

const RECENT = 8;

export default async function TeacherMarks({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const showAll = (await searchParams).all === "1";
  const ctx = await getTeacherContext();
  const session = ctx.session;
  if (!ctx.perms.moduleEnabled("marks") || !session)
    return (
      <div>
        <MobilePageTitle title="Marks" />
        <EmptyState icon={Award} title="Not used by the school" description={`${ctx.school.name} doesn't keep marks in the app.`} />
      </div>
    );
  const today = todayISO(ctx.school.timeZone);
  const [data, choices] = await withTeacher((tx) =>
    Promise.all([teacherSheets(tx, ctx.school.id, session.id, ctx.perms, today), ctx.perms.moduleEnabled("tests") ? testChoices(tx, ctx.school.id, session.id, ctx.perms) : Promise.resolve([])]),
  );
  const nothing = !data.toEnter.length && !data.toCheck.length && !data.upcoming.length && !data.done.length;
  const done = showAll ? data.done : data.done.slice(0, RECENT);

  return (
    <div>
      <MobilePageTitle
        title="Marks"
        subtitle="Class tests and exam papers"
        action={
          choices.length > 0 ? (
            <Button asChild size="sm">
              <Link href="/teacher/marks/new">
                <Plus /> New test
              </Link>
            </Button>
          ) : undefined
        }
      />

      {nothing ? (
        <EmptyState
          icon={PenLine}
          title="No tests or papers yet"
          description={choices.length ? "Add a class test, or wait for the school to publish an exam date sheet. Each one appears here when it's time to enter marks." : "Exam papers for your subjects appear here once the school publishes a date sheet."}
          action={
            choices.length ? (
              <Button asChild>
                <Link href="/teacher/marks/new">
                  <Plus /> Add a class test
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {data.toCheck.length > 0 && (
            <>
              <SectionTitle>
                <span className="inline-flex items-center gap-1.5">
                  <ClipboardCheck className="size-3.5" /> To check · {data.toCheck.length}
                </span>
              </SectionTitle>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
                {data.toCheck.map((r) => (
                  <SheetRow key={r.id} row={r} today={today} hint="check" />
                ))}
              </div>
            </>
          )}

          <SectionTitle>
            <span className="inline-flex items-center gap-1.5">
              <PenLine className="size-3.5" /> To enter · {data.toEnter.length}
            </span>
          </SectionTitle>
          {data.toEnter.length ? (
            <div className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
              {data.toEnter.map((r) => (
                <SheetRow key={r.id} row={r} today={today} />
              ))}
            </div>
          ) : (
            <MobileEmpty>All marks are in. Nice work.</MobileEmpty>
          )}

          {data.upcoming.length > 0 && (
            <>
              <SectionTitle>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="size-3.5" /> Coming up
                </span>
              </SectionTitle>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
                {data.upcoming.map((r) => (
                  <SheetRow key={r.id} row={r} today={today} />
                ))}
              </div>
            </>
          )}

          {data.done.length > 0 && (
            <>
              <SectionTitle>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5" /> Submitted · {data.done.length}
                </span>
              </SectionTitle>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
                {done.map((r) => (
                  <SheetRow key={r.id} row={r} today={today} />
                ))}
              </div>
              {data.done.length > RECENT && (
                <Link
                  href={showAll ? "/teacher/marks" : "/teacher/marks?all=1"}
                  scroll={false}
                  className="mt-2 flex h-11 items-center justify-center rounded-xl text-sm font-medium text-primary transition active:bg-primary/10"
                >
                  {showAll ? "Show recent only" : `Show all ${data.done.length}`}
                </Link>
              )}
            </>
          )}
          <p className="mt-4 px-1 text-xs text-muted-foreground">
            {data.publishedBy === "teacher" ? "You publish your class test results yourself" : "The office publishes class test results"}
            {data.verifyStep ? ", after they're checked" : ""}. Exam results are published by the office for the whole class.
          </p>
        </>
      )}
    </div>
  );
}
