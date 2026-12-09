import Link from "next/link";
import { NotebookPen, Pencil, Plus } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { familiesIn, myEntries } from "@/server/modules/diary/service";
import { teacherToday } from "@/server/modules/teacher-today";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { EntryCard } from "@/components/diary/entry-card";
import { addDays, fmtDate, todayISO } from "@/lib/dates";
import { clock } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Diary" };

export default async function TeacherDiary({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("diary"))
    return (
      <div>
        <MobilePageTitle title="Diary" />
        <EmptyState icon={NotebookPen} title="Not used by the school" description={`${ctx.school.name} doesn't keep the class diary in the app.`} />
      </div>
    );
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const canPost = ctx.teaching.filter((t) => t.isClassTeacher || t.subjects.length);
  const filter = canPost.find((t) => t.sectionId === sp.section)?.sectionId;
  const data = await withTeacher(async (tx) => {
    const list = await myEntries(tx, ctx.school.id, ctx.user.id, { from: addDays(today, -21), sectionId: filter });
    const [families, day] = await Promise.all([
      familiesIn(tx, ctx.school.id, [...new Set(list.map((e) => e.sectionId))], today),
      teacherToday(tx, {
        schoolId: ctx.school.id,
        timeZone: tz,
        session: ctx.session,
        staffId: ctx.staff?.id ?? null,
        perms: ctx.perms,
        classTeacherOf: ctx.teaching.filter((t) => t.isClassTeacher).map((t) => t.sectionId),
      }),
    ]);
    return { list, families, gaps: day.pending.filter((p) => p.type === "diary") };
  });

  const byDate = new Map<string, typeof data.list>();
  for (const e of data.list) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const dayLabel = (d: string) => (d === today ? "Today" : d === addDays(today, -1) ? "Yesterday" : d === addDays(today, 1) ? "Tomorrow" : fmtDate(d, "weekday"));

  return (
    <div className="space-y-4">
      <MobilePageTitle
        title="Diary"
        subtitle="Homework, classwork and notes for parents"
        action={
          canPost.length ? (
            <Button asChild size="sm">
              <Link href="/teacher/diary/new">
                <Plus /> New
              </Link>
            </Button>
          ) : undefined
        }
      />

      {data.gaps.length > 0 && !filter && (
        <section className="rounded-3xl border bg-card p-4 shadow-soft">
          <p className="text-sm font-semibold">Still to post today</p>
          <p className="text-xs text-muted-foreground">Your lessons today with nothing in the diary yet.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {data.gaps.map((g) =>
              g.type === "diary" ? (
                <Link
                  key={`${g.sectionId}:${g.subjectId}`}
                  href={`/teacher/diary/new?section=${g.sectionId}&subject=${g.subjectId}`}
                  className="flex items-center gap-1.5 rounded-full border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary transition active:scale-95"
                >
                  <Plus className="size-3.5" /> {g.label} · {g.subject}
                  <span className="text-xs font-normal text-muted-foreground">after {clock(g.after)}</span>
                </Link>
              ) : null,
            )}
          </div>
        </section>
      )}

      {canPost.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {[{ sectionId: undefined, label: "All classes" }, ...canPost.map((t) => ({ sectionId: t.sectionId, label: t.label }))].map((t) => (
            <Link
              key={t.sectionId ?? "all"}
              href={t.sectionId ? `/teacher/diary?section=${t.sectionId}` : "/teacher/diary"}
              replace
              className={cn("shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition", filter === t.sectionId ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
            >
              {t.label}
            </Link>
          ))}
        </div>
      )}

      {!data.list.length ? (
        <EmptyState
          icon={NotebookPen}
          title="Nothing posted yet"
          description={canPost.length ? "Post today's homework or a note for parents. They get one digest every evening." : "You aren't assigned to a class or subject yet."}
          action={
            canPost.length ? (
              <Button asChild>
                <Link href="/teacher/diary/new">Post homework</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        [...byDate.entries()].map(([date, list]) => (
          <section key={date} className="space-y-2.5">
            <SectionTitle>{dayLabel(date)}</SectionTitle>
            {list.map((e) => (
              <EntryCard
                key={e.id}
                e={e}
                today={today}
                timeZone={tz}
                show="class"
                families={data.families.get(e.sectionId) ?? 0}
                action={
                  <Link href={`/teacher/diary/${e.id}`} aria-label="Edit entry" className="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
                    <Pencil className="size-4" />
                  </Link>
                }
              />
            ))}
          </section>
        ))
      )}
    </div>
  );
}
