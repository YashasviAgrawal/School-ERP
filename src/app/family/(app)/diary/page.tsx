import Link from "next/link";
import { ChevronLeft, ChevronRight, NotebookPen, PartyPopper } from "lucide-react";
import { asOfDay, getFamilyContext, withChild, yearPicker } from "@/server/context/family";
import { YearChip } from "@/components/family/years";
import { diaryDays, dueOn, lastDiaryDay, sectionDiary } from "@/server/modules/diary/service";
import { getSetting } from "@/server/core/settings";
import { dayInfo } from "@/server/core/calendar";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { EntryCard } from "@/components/diary/entry-card";
import { SeenButton } from "@/components/diary/seen-button";
import { addDays, isISODate, todayISO } from "@/lib/dates";
import { isoDay } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Diary" };

export default async function FamilyDiary({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const { child, t } = await getFamilyContext();
  if (!child.modules.includes("diary"))
    return (
      <div>
        <MobilePageTitle title={t.diary.title} />
        <EmptyState icon={NotebookPen} title={t.common.notUsed} description={t.diary.notSent(child.school.name)} />
      </div>
    );
  if (!child.sectionId)
    return (
      <div>
        <MobilePageTitle title={t.diary.title} />
        <EmptyState icon={NotebookPen} title={t.common.notInClassYet} description={t.common.notPlaced(child.firstName)} />
      </div>
    );
  const today = todayISO();
  const sectionId = child.sectionId;
  // this year: from its first day to a fortnight ahead; a past year: its own days only
  const first = child.year?.startDate ?? "";
  const last = child.pastYear ? asOfDay(child) : addDays(today, 14);
  // this year opens on today; a past year on its last day with anything in the diary
  const opening = child.pastYear ? ((await withChild(child.id, (tx) => lastDiaryDay(tx, child.schoolId, sectionId, first, last))) ?? last) : today;
  const date = isISODate(sp.date) && sp.date <= last && sp.date >= first ? sp.date : opening;
  const monday = addDays(date, 1 - isoDay(date));
  const week = Array.from({ length: 6 }, (_, i) => addDays(monday, i));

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
  const label = date === today ? t.common.today : date === addDays(today, -1) ? t.common.yesterday : date === addDays(today, 1) ? t.common.tomorrow : t.date(date, "weekday");
  const homework = data.entries.filter((e) => e.type === "homework").length;
  const unseen = data.entries.filter((e) => !e.seenByMe).map((e) => e.id);

  return (
    <div className="space-y-4">
      <MobilePageTitle
        help={{ app: "family", topic: "diary" }}
        title={t.diary.title}
        subtitle={`${child.firstName} · ${t.common.classLabel(child.classLabel ?? "")}`}
        action={<YearChip {...yearPicker(child)} />}
      />

      <div className="rounded-3xl border bg-card p-3 shadow-soft">
        <div className="mb-2 flex items-center justify-between px-1">
          {addDays(monday, -1) >= first ? (
            <Link href={`/family/diary?date=${addDays(monday, -7)}`} replace aria-label={t.common.previousWeek} className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
              <ChevronLeft className="size-4" />
            </Link>
          ) : (
            <span className="size-8" />
          )}
          <p className="text-sm font-semibold">
            {t.date(week[0], "dayMonth")} – {t.date(week[5], "dayMonth")}
          </p>
          {addDays(monday, 7) <= last ? (
            <Link href={`/family/diary?date=${addDays(monday, 7)}`} replace aria-label={t.common.nextWeek} className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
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
            if (d < first || d > last)
              return (
                <span key={d} aria-hidden className="flex flex-col items-center rounded-2xl py-2 text-muted-foreground/35">
                  <span className="text-[11px] font-medium">{t.days.short[isoDay(d)]}</span>
                  <span className="text-lg font-semibold leading-tight tabular-nums">{Number(d.slice(8))}</span>
                  <span className="mt-0.5 size-1.5" />
                </span>
              );
            return (
              <Link
                key={d}
                href={`/family/diary?date=${d}`}
                replace
                scroll={false}
                aria-current={on ? "date" : undefined}
                aria-label={`${t.date(d, "weekday")}${n ? `, ${t.diary.entries(n)}` : ""}`}
                className={cn(
                  "flex flex-col items-center rounded-2xl py-2 transition active:scale-95",
                  on ? "bg-primary text-primary-foreground shadow-soft" : d === today ? "bg-primary/10 text-primary" : "",
                )}
              >
                <span className={cn("text-[11px] font-medium", on ? "opacity-90" : "text-muted-foreground")}>{t.days.short[isoDay(d)]}</span>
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
            {homework ? t.diary.homework(homework) : t.diary.updates(data.entries.length)}
          </span>
        )}
      </div>

      {data.info.kind === "holiday" && (
        <div className="flex items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
          <PartyPopper className="size-5 shrink-0" /> {t.diary.noSchool(data.info.title ?? t.common.holiday)}
        </div>
      )}

      {data.entries.length ? (
        <div className="space-y-2.5">
          {data.entries.map((e) => (
            <EntryCard key={e.id} e={e} today={today} t={t} />
          ))}
        </div>
      ) : (
        data.info.kind !== "holiday" && (
          <EmptyState
            icon={NotebookPen}
            compact
            title={date > today ? t.diary.nothingYet : t.diary.nothing}
            description={date === today ? t.diary.nothingHint : undefined}
          />
        )
      )}

      {data.due.length > 0 && (
        <section className="space-y-2.5">
          <SectionTitle>{date === today ? t.diary.dueToday : t.diary.dueOn(t.date(date, "dayMonth"))}</SectionTitle>
          {data.due.map((e) => (
            <EntryCard key={e.id} e={e} today={today} className="border-warning/30" t={t} />
          ))}
        </section>
      )}

      {data.seenOn && !child.readOnly && data.entries.length > 0 && <SeenButton key={date} studentId={child.id} entryIds={unseen} allSeen={!unseen.length} name={child.firstName} />}
    </div>
  );
}
