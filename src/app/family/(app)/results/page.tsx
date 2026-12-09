import Link from "next/link";
import {
  Award,
  CalendarClock,
  ChevronRight,
  FileText,
  NotebookText,
} from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { studentResults } from "@/server/modules/assessments/results";
import {
  MobileEmpty,
  MobilePageTitle,
  SectionTitle,
} from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { ScoreRing } from "@/components/marks/score-ring";
import { fmtDate, todayISO } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { clock12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Results" };

export default async function FamilyResults() {
  const { child } = await getFamilyContext();
  if (!child.modules.includes("marks"))
    return (
      <div>
        <MobilePageTitle title="Results" />
        <EmptyState
          icon={Award}
          title="Not used by the school"
          description={`${child.school.name} doesn't share marks through the app.`}
        />
      </div>
    );
  const sessionId = child.sessionId;
  const data = sessionId
    ? await withChild(child.id, (tx) =>
        studentResults(tx, child.schoolId, child.id, sessionId, todayISO()),
      )
    : null;
  if (!data)
    return (
      <div>
        <MobilePageTitle title="Results" />
        <EmptyState
          icon={Award}
          title="Not in a class yet"
          description={`${child.firstName} isn't placed in a class for this session.`}
        />
      </div>
    );
  const latest = data.exams[0];
  const today = todayISO();
  const soon = data.upcoming.filter((s) => s.kind === "test").slice(0, 6);

  return (
    <div className="space-y-1">
      <MobilePageTitle
        title="Results"
        subtitle={`${child.firstName} · Class ${data.section.label}`}
      />

      {latest && (
        <Link
          href={`/family/results/exam/${latest.id}`}
          className="brand-gradient relative flex items-center gap-4 overflow-hidden rounded-3xl p-5 shadow-lifted transition active:scale-[0.99]"
        >
          <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10 blur-2xl" />
          <ScoreRing percent={latest.percent} grade={latest.grade} />
          <div className="min-w-0 flex-1">
            <p className="text-sm opacity-85">Latest exam</p>
            <p className="text-xl font-semibold tracking-tight">
              {latest.name}
            </p>
            <p className="mt-0.5 text-sm opacity-85">
              {fmtMarks(latest.got)} of {fmtMarks(latest.max)} marks
            </p>
            <p className="mt-2 inline-flex items-center gap-1 text-sm font-medium">
              See every subject <ChevronRight className="size-4" />
            </p>
          </div>
        </Link>
      )}

      {data.dateSheets.map((e) => {
        const left = e.papers.filter((p) => p.date >= today);
        if (!left.length) return null;
        return (
          <section key={e.id}>
            <SectionTitle>{e.name} date sheet</SectionTitle>
            <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
              {e.papers.map((p) => {
                const past = p.date < today;
                return (
                  <div
                    key={p.id}
                    className={cn(
                      "flex gap-3 border-b px-3 py-3 last:border-0",
                      past && "opacity-55",
                    )}
                  >
                    <span
                      className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl text-white"
                      style={{ background: p.color }}
                    >
                      <span className="text-[10px] font-medium uppercase leading-none opacity-85">
                        {fmtDate(p.date, "short").split(" ")[1]}
                      </span>
                      <span className="text-base font-semibold leading-tight">
                        {Number(p.date.slice(8))}
                      </span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-[15px] font-medium">
                        {p.subject}
                        {p.date === today && (
                          <Badge tone="primary">Today</Badge>
                        )}
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        {fmtDate(p.date, "weekday")}
                        {p.startTime
                          ? ` · ${clock12(p.startTime)}–${clock12(p.endTime!)}`
                          : ""}{" "}
                        · {fmtMarks(p.max)} marks
                      </p>
                      {p.syllabus && (
                        <p className="mt-1 text-[13px] leading-snug text-foreground/80">
                          {p.syllabus}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {soon.length > 0 && (
        <section>
          <SectionTitle>Tests coming up</SectionTitle>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            {soon.map((s) => (
              <div
                key={s.id}
                className="flex gap-3 border-b px-3 py-3 last:border-0"
              >
                <span
                  className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ background: s.color }}
                >
                  <CalendarClock className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium">
                    {s.subject} · {s.title}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {s.date === today ? "Today" : fmtDate(s.date, "weekday")} ·
                    out of {fmtMarks(s.max)}
                  </p>
                  {s.syllabus && (
                    <p className="mt-1 text-[13px] leading-snug text-foreground/80">
                      {s.syllabus}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle>Class tests</SectionTitle>
        {data.tests.length ? (
          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            {data.tests.map((t) => {
              const avgPct =
                t.classAverage != null
                  ? Math.min(100, (t.classAverage / t.max) * 100)
                  : null;
              return (
                <div key={t.id} className="border-b px-3 py-3 last:border-0">
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-1.5 size-2.5 shrink-0 rounded-full"
                      style={{ background: t.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium">
                        {t.subject} · {t.title}
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        {fmtDate(t.date, "dayMonth")}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-semibold leading-tight tabular-nums">
                        {t.flag === "AB" ? (
                          <span className="text-danger">Absent</span>
                        ) : t.flag === "EX" ? (
                          <span className="text-info">Exempt</span>
                        ) : (
                          `${fmtMarks(t.value)}/${fmtMarks(t.max)}`
                        )}
                      </p>
                      {t.grade && (
                        <p className="text-xs font-medium text-muted-foreground">
                          Grade {t.grade}
                        </p>
                      )}
                    </div>
                  </div>
                  {t.percent != null && (
                    <div className="mt-2 pl-5">
                      <div className="relative h-1.5 rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${Math.min(100, t.percent)}%` }}
                        />
                        {avgPct != null && (
                          <div
                            className="absolute -top-1 h-3.5 w-0.5 rounded bg-foreground/60"
                            style={{ left: `${avgPct}%` }}
                            title="Class average"
                          />
                        )}
                      </div>
                      {t.classAverage != null && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Class average {fmtMarks(t.classAverage)}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <MobileEmpty>
            No test results yet. They appear here when the teacher publishes
            them.
          </MobileEmpty>
        )}
      </section>

      {data.exams.length > 0 && (
        <section>
          <SectionTitle>Exams and report cards</SectionTitle>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
            {data.exams.map((e) => (
              <div
                key={e.id}
                className="flex items-center gap-3 border-b px-3 py-3 last:border-0"
              >
                <Link
                  href={`/family/results/exam/${e.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <NotebookText className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">
                      {e.name}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                      {e.percent != null ? `${e.percent}%` : "–"}
                      {e.grade ? ` · Grade ${e.grade}` : ""}
                    </span>
                  </span>
                </Link>
                <a
                  href={`/family/results/reportcard?exam=${e.id}`}
                  target="_blank"
                  rel="noopener"
                  className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold text-primary transition active:scale-95"
                >
                  <FileText className="size-3.5" /> Report card
                </a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
