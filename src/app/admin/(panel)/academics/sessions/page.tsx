import Link from "next/link";
import { ArrowRight, CalendarRange, Lock, Repeat, Sparkles } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { sessionsOverview, suggestSession } from "@/server/core/academics/sessions";
import { PageHeader, EmptyState } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { AcademicsTabs } from "@/components/academics/academics-tabs";
import { NewSessionButton, SessionActions, ViewSessionButton, type SessionLite } from "@/components/academics/session-controls";
import { fmtDate, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Academic sessions" };

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const STATUS = {
  current: { label: "Current", tone: "success" as const },
  upcoming: { label: "Upcoming", tone: "info" as const },
  closed: { label: "Closed", tone: "neutral" as const },
};

export default async function SessionsPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("academics.manage")) return <NoAccess what="academic sessions" />;
  const list = await withAdmin((tx) => sessionsOverview(tx, ctx.school.id));
  const today = todayISO(ctx.school.timeZone);
  const current = list.find((s) => s.status === "current") ?? null;
  const hasUpcoming = list.some((s) => s.status === "upcoming");
  const latest = list[0] ?? null;
  const suggestion = suggestSession(latest);
  const canRollover = ctx.perms.has("session.rollover");
  const lite = (s: (typeof list)[number]): SessionLite => ({ id: s.id, name: s.name, startDate: s.startDate, endDate: s.endDate, status: s.status, students: s.students, drafts: s.drafts });

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Academic sessions"
        description="A session is one school year. Everything session-wise — sections, subjects, attendance, marks — belongs to one."
        actions={!hasUpcoming && <NewSessionButton suggestion={suggestion} first={!list.length} />}
      />
      <AcademicsTabs active="sessions" can={(k) => ctx.perms.has(k)} />

      {!list.length ? (
        <EmptyState
          icon={CalendarRange}
          title="No session yet"
          description={`Create ${suggestion.name} (${fmtDate(suggestion.startDate)} – ${fmtDate(suggestion.endDate)}) to start adding classes and students.`}
          action={<NewSessionButton suggestion={suggestion} first />}
        />
      ) : (
        <>
          <div className="mb-6 grid gap-3 md:grid-cols-3">
            {[
              { icon: Sparkles, title: "One current session", text: "Daily work — attendance, homework, timetable — always happens in the current session." },
              { icon: Repeat, title: "Upcoming is for planning", text: "Prepare next year's sections and promotions while this year carries on." },
              { icon: Lock, title: "Closed is read-only", text: "Past years stay readable from the session picker. Corrections need special permission." },
            ].map((t) => (
              <div key={t.title} className="flex gap-3 rounded-2xl border bg-card/60 p-4">
                <t.icon className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-semibold">{t.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t.text}</p>
                </div>
              </div>
            ))}
          </div>

          <ol className="relative grid gap-4 before:absolute before:bottom-6 before:left-[27px] before:top-6 before:w-px before:bg-border sm:before:left-[31px]">
            {list.map((s) => {
              const total = days(s.startDate, s.endDate) + 1;
              const elapsed = Math.min(total, Math.max(0, days(s.startDate, today) + 1));
              const startsIn = days(today, s.startDate);
              const [y1, y2] = s.name.split("-");
              return (
                <li key={s.id} className="relative flex gap-4">
                  <div
                    className={cn(
                      "z-10 flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl border text-center leading-none shadow-soft sm:size-16",
                      s.status === "current" ? "border-primary bg-primary text-primary-foreground" : s.status === "upcoming" ? "border-info/40 bg-info-soft text-info" : "bg-card text-muted-foreground",
                    )}
                  >
                    <span className="text-[15px] font-semibold tabular-nums sm:text-base">{y1}</span>
                    {y2 && <span className="mt-0.5 text-[11px] opacity-80">–{y2}</span>}
                  </div>
                  <article className={cn("flex-1 rounded-2xl border bg-card p-5 shadow-soft", s.status === "current" && "ring-1 ring-primary/30")}>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-semibold tracking-tight">{s.name}</h2>
                          <Badge tone={STATUS[s.status].tone} dot>
                            {STATUS[s.status].label}
                          </Badge>
                          {ctx.session?.id === s.id && s.status !== "current" && <Badge tone="outline">Viewing now</Badge>}
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {fmtDate(s.startDate, "dayMonth")} {s.startDate.slice(0, 4)} → {fmtDate(s.endDate, "dayMonth")} {s.endDate.slice(0, 4)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {s.status !== "current" && ctx.session?.id !== s.id && <ViewSessionButton sessionId={s.id} />}
                        {s.status === "upcoming" && canRollover && (
                          <Button asChild size="sm">
                            <Link href="/admin/academics/rollover">
                              Continue rollover <ArrowRight />
                            </Link>
                          </Button>
                        )}
                        <SessionActions session={lite(s)} canRollover={canRollover} current={current ? lite(current) : null} />
                      </div>
                    </div>

                    {s.status === "current" && startsIn > 0 && (
                      <p className="mt-3 text-sm text-muted-foreground">
                        Made current early — the year starts in {startsIn} day{startsIn === 1 ? "" : "s"}, on {fmtDate(s.startDate, "long")}.
                      </p>
                    )}
                    {s.status === "current" && startsIn <= 0 && (
                      <div className="mt-4">
                        <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
                          <span>
                            Day {elapsed} of {total}
                          </span>
                          <span>{Math.max(0, total - elapsed)} days left</span>
                        </div>
                        <Progress value={(elapsed / total) * 100} />
                      </div>
                    )}
                    {s.status === "upcoming" && (
                      <p className="mt-3 text-sm text-info">{startsIn > 0 ? `Starts in ${startsIn} day${startsIn === 1 ? "" : "s"}` : "Its start date has arrived — make it current when you're ready."}</p>
                    )}

                    <dl className="mt-4 grid grid-cols-3 gap-2 border-t pt-4 text-center sm:grid-cols-[repeat(3,minmax(0,9rem))] sm:text-left">
                      {[
                        ["Sections", s.sections],
                        ["Subjects", s.subjects],
                        ["Students", s.students],
                      ].map(([label, value]) => (
                        <div key={label as string}>
                          <dt className="text-xs text-muted-foreground">{label}</dt>
                          <dd className="text-lg font-semibold tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
