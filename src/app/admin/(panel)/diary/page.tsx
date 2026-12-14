import Link from "next/link";
import { BookOpenCheck, CircleDashed, NotebookPen, School, StickyNote } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { familiesIn, monitorDay } from "@/server/modules/diary/service";
import { dayInfo } from "@/server/core/calendar";
import { DateNav } from "@/components/attendance/date-nav";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { EntryCard } from "@/components/diary/entry-card";
import { RemoveEntry } from "@/components/diary/monitor-remove";
import { fmtDate, isISODate, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Diary monitor" };

export default async function DiaryMonitor({ searchParams }: { searchParams: Promise<{ date?: string; show?: string; section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("diary")) return <ModuleOff name="Diary" />;
  if (!ctx.perms.has("diary.monitor")) return <NoAccess what="the diary monitor" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={NotebookPen} title="No session yet" />;
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const date = isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const data = await withAdmin(async (tx) => {
    const rows = await monitorDay(tx, ctx.school.id, session.id, date);
    const [families, info] = await Promise.all([familiesIn(tx, ctx.school.id, rows.map((r) => r.id), date), dayInfo(tx, ctx.school.id, date, null, session)]);
    return { rows, families, info };
  });
  const posted = data.rows.filter((r) => r.entries.length);
  const quiet = data.rows.filter((r) => !r.entries.length);
  const all = data.rows.flatMap((r) => r.entries);
  const count = (t: "homework" | "classwork" | "note") => all.filter((e) => e.type === t).length;
  const focus = data.rows.find((r) => r.id === sp.section);
  const shown = focus ? [focus] : sp.show === "quiet" ? [] : posted;
  const base = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ date, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/admin/diary?${q}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow={fmtDate(date, "long")}
        title="Diary monitor"
        description="What every class received in the diary, and which classes have nothing yet. Parents get it in one evening digest."
        actions={<DateNav date={date} today={today} href="/admin/diary" />}
      />

      {data.info.kind !== "working" && !all.length ? (
        <EmptyState icon={School} title={data.info.kind === "holiday" ? `No school — ${data.info.title ?? "holiday"}` : "No school on this day"} description="Pick another day to see its diary." />
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Classes with diary" value={`${posted.length} / ${data.rows.length}`} icon={NotebookPen} tone={quiet.length ? "warning" : "success"} />
            <StatCard label="Homework" value={count("homework")} icon={NotebookPen} tone="primary" />
            <StatCard label="Classwork" value={count("classwork")} icon={BookOpenCheck} tone="success" />
            <StatCard label="Notes" value={count("note")} icon={StickyNote} tone="warning" />
          </div>

          <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
            <aside className="space-y-1 self-start rounded-2xl border bg-card p-2 shadow-soft lg:sticky lg:top-20">
              <Link href={base({})} className={cn("flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition hover:bg-muted", !focus && sp.show !== "quiet" && "bg-muted")}>
                All posts <span className="text-muted-foreground">{all.length}</span>
              </Link>
              <Link href={base({ show: "quiet" })} className={cn("flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition hover:bg-muted", sp.show === "quiet" && "bg-muted")}>
                Nothing posted <span className={cn(quiet.length ? "text-warning" : "text-muted-foreground")}>{quiet.length}</span>
              </Link>
              <div className="my-1 border-t" />
              <ul className="max-h-[50vh] overflow-y-auto">
                {data.rows.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={base({ section: r.id })}
                      className={cn("flex items-center justify-between rounded-xl px-3 py-1.5 text-sm transition hover:bg-muted", focus?.id === r.id && "bg-primary/10 font-medium text-primary")}
                    >
                      Class {r.label}
                      {r.entries.length ? (
                        <span className="flex gap-1">
                          {r.counts.homework > 0 && <span className="rounded-md bg-indigo-50 px-1.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{r.counts.homework}</span>}
                          {r.counts.classwork + r.counts.note > 0 && <span className="rounded-md bg-muted px-1.5 text-xs text-muted-foreground">{r.counts.classwork + r.counts.note}</span>}
                        </span>
                      ) : (
                        <CircleDashed className="size-3.5 text-warning" aria-label="Nothing posted" />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>

            <div className="space-y-5">
              {sp.show === "quiet" && !focus ? (
                quiet.length ? (
                  <div className="rounded-2xl border bg-card p-5 shadow-soft">
                    <p className="font-semibold">No diary yet for {quiet.length} class{quiet.length > 1 ? "es" : ""}</p>
                    <p className="mt-1 text-sm text-muted-foreground">Subject teachers usually post after their lesson. You may want to remind them before the evening digest.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {quiet.map((r) => (
                        <span key={r.id} className="rounded-full border border-dashed border-warning/60 bg-warning-soft/50 px-3 py-1 text-sm font-medium">
                          Class {r.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState icon={NotebookPen} title="Every class has something in the diary" />
                )
              ) : shown.every((r) => !r.entries.length) ? (
                <EmptyState icon={NotebookPen} title={focus ? `Nothing in Class ${focus.label}'s diary` : "Nothing posted yet"} description="Entries appear here as teachers post them." />
              ) : (
                shown.map((r) => (
                  <section key={r.id}>
                    <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
                      Class {r.label} <span className="font-normal text-muted-foreground">{r.entries.length} post{r.entries.length === 1 ? "" : "s"}</span>
                    </h2>
                    <div className="grid gap-3 xl:grid-cols-2">
                      {r.entries.map((e) => (
                        <EntryCard
                          key={e.id}
                          e={e}
                          today={today}
                          timeZone={tz}
                          families={data.families.get(r.id) ?? 0}
                          action={<RemoveEntry id={e.id} what={`${e.subject?.name ?? "The class teacher's"} ${e.type} for Class ${r.label}`} />}
                        />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
