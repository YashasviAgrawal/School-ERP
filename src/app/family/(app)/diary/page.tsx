import Link from "next/link";
import { ChevronLeft, ChevronRight, NotebookPen, PartyPopper } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { diaryDays, dueOn, sectionDiary } from "@/server/modules/diary/service";
import { getSetting } from "@/server/core/settings";
import { dayInfo } from "@/server/core/calendar";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { EntryCard } from "@/components/diary/entry-card";
import { SeenButton } from "@/components/diary/seen-button";
import { addDays, fmtDate, isISODate, todayISO } from "@/lib/dates";
import { DAY_SHORT, isoDay } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Diary" };

export default async function FamilyDiary({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const { child } = await getFamilyContext();
  if (!child.modules.includes("diary"))
    return (
      <div>
        <MobilePageTitle title="Diary" />
        <EmptyState icon={NotebookPen} title="Not used by the school" description={`${child.school.name} doesn't send the class diary through the app.`} />
      </div>
    );
  if (!child.sectionId)
    return (
      <div>
        <MobilePageTitle title="Diary" />
        <EmptyState icon={NotebookPen} title="Not in a class yet" description={`${child.firstName} isn't placed in a class for this session.`} />
      </div>
    );
  const today = todayISO();
  const date = isISODate(sp.date) && sp.date <= addDays(today, 14) ? sp.date : today;
  const monday = addDays(date, 1 - isoDay(date));
  const week = Array.from({ length: 6 }, (_, i) => addDays(monday, i));
  const sectionId = child.sectionId;

  const data = await withChild(child.id, async (tx) => {
    const [entries, due, counts, seenOn, info] = await Promise.all([
      sectionDiary(tx, child.schoolId, sectionId, date, child.id),
      dueOn(tx, child.schoolId, sectionId, date, child.id),
      diaryDays(tx, child.schoolId, sectionId, week[0], week[5]),
      getSetting(tx, child.schoolId, "diary.seenAcknowledgement"),
      dayInfo(tx, child.schoolId, date, sectionId),
    ]);
    return { entries, due, counts, seenOn, info };
  });
  const label = date === today ? "Today" : date === addDays(today, -1) ? "Yesterday" : date === addDays(today, 1) ? "Tomorrow" : fmtDate(date, "weekday");
  const homework = data.entries.filter((e) => e.type === "homework").length;
  const unseen = data.entries.filter((e) => !e.seenByMe).map((e) => e.id);

  return (
    <div className="space-y-4">
      <MobilePageTitle title="Diary" subtitle={`${child.firstName} · Class ${child.classLabel}`} />

      <div className="rounded-3xl border bg-card p-3 shadow-soft">
        <div className="mb-2 flex items-center justify-between px-1">
          <Link href={`/family/diary?date=${addDays(monday, -7)}`} replace aria-label="Previous week" className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
            <ChevronLeft className="size-4" />
          </Link>
          <p className="text-sm font-semibold">
            {fmtDate(week[0], "dayMonth")} – {fmtDate(week[5], "dayMonth")}
          </p>
          {addDays(monday, 7) <= addDays(today, 14) ? (
            <Link href={`/family/diary?date=${addDays(monday, 7)}`} replace aria-label="Next week" className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
              <ChevronRight className="size-4" />
            </Link>
          ) : (
            <span className="size-8" />
          )}
        </div>
        <div className="grid grid-cols-6 gap-1">
          {week.map((d) => {
            const n = data.counts.get(d) ?? 0;
            const on = d === date;
            return (
              <Link
                key={d}
                href={`/family/diary?date=${d}`}
                replace
                scroll={false}
                aria-current={on ? "date" : undefined}
                aria-label={`${fmtDate(d, "weekday")}${n ? `, ${n} entries` : ""}`}
                className={cn(
                  "flex flex-col items-center rounded-2xl py-2 transition active:scale-95",
                  on ? "bg-primary text-primary-foreground shadow-soft" : d === today ? "bg-primary/10 text-primary" : "",
                )}
              >
                <span className={cn("text-[11px] font-medium", on ? "opacity-90" : "text-muted-foreground")}>{DAY_SHORT[isoDay(d)]}</span>
                <span className="text-lg font-semibold leading-tight tabular-nums">{Number(d.slice(8))}</span>
                <span className={cn("mt-0.5 size-1.5 rounded-full", n ? (on ? "bg-primary-foreground" : "bg-primary") : "bg-transparent")} />
              </Link>
            );
          })}
        </div>
      </div>

      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-lg font-semibold">{label}</h2>
        {data.entries.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {homework ? `${homework} homework` : `${data.entries.length} update${data.entries.length > 1 ? "s" : ""}`}
          </span>
        )}
      </div>

      {data.info.kind === "holiday" && (
        <div className="flex items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
          <PartyPopper className="size-5 shrink-0" /> {data.info.title ?? "Holiday"} — no school.
        </div>
      )}

      {data.entries.length ? (
        <div className="space-y-2.5">
          {data.entries.map((e) => (
            <EntryCard key={e.id} e={e} today={today} />
          ))}
        </div>
      ) : (
        data.info.kind !== "holiday" && (
          <EmptyState
            icon={NotebookPen}
            compact
            title={date > today ? "Nothing posted for this day yet" : "Nothing in the diary"}
            description={date === today ? "Teachers post homework and notes through the day. You'll get one summary in the evening." : undefined}
          />
        )
      )}

      {data.due.length > 0 && (
        <section className="space-y-2.5">
          <SectionTitle>{date === today ? "Due today" : `Due on ${fmtDate(date, "dayMonth")}`}</SectionTitle>
          {data.due.map((e) => (
            <EntryCard key={e.id} e={e} today={today} className="border-warning/30" />
          ))}
        </section>
      )}

      {data.seenOn && !child.readOnly && data.entries.length > 0 && <SeenButton key={date} studentId={child.id} entryIds={unseen} allSeen={!unseen.length} name={child.firstName} />}
    </div>
  );
}
