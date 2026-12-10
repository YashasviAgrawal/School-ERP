import Link from "next/link";
import { NotebookPen, Pencil, Plus } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { familiesIn, myEntries } from "@/server/modules/diary/service";
import { teacherToday } from "@/server/modules/teacher-today";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { EntryCard } from "@/components/diary/entry-card";
import { addDays, todayISO } from "@/lib/dates";
import { clock } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export const metadata = { title: "Diary" };

export default async function TeacherDiary({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const D = t.teacher.dy;
  if (!ctx.perms.moduleEnabled("diary"))
    return (
      <div>
        <MobilePageTitle title={t.diary.title} />
        <EmptyState icon={NotebookPen} title={t.common.notUsed} description={D.notKept(ctx.school.name)} />
      </div>
    );
  const tz = ctx.school.timeZone;
  const today = todayISO(tz);
  const canPost = ctx.teaching.filter((x) => x.isClassTeacher || x.subjects.length);
  const filter = canPost.find((x) => x.sectionId === sp.section)?.sectionId;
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
        classTeacherOf: ctx.teaching.filter((x) => x.isClassTeacher).map((x) => x.sectionId),
      }),
    ]);
    return { list, families, gaps: day.pending.filter((p) => p.type === "diary") };
  });

  const byDate = new Map<string, typeof data.list>();
  for (const e of data.list) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const dayLabel = (d: string) => (d === today ? t.common.today : d === addDays(today, -1) ? t.common.yesterday : d === addDays(today, 1) ? t.common.tomorrow : t.date(d, "weekday"));

  return (
    <div className="space-y-4">
      <MobilePageTitle help={{ app: "teacher", topic: "diary" }}
        title={t.diary.title}
        subtitle={D.subtitle}
        action={
          canPost.length ? (
            <Button asChild size="sm">
              <Link href="/teacher/diary/new">
                <Plus /> {D.new}
              </Link>
            </Button>
          ) : undefined
        }
      />

      {data.gaps.length > 0 && !filter && (
        <section className="rounded-3xl border bg-card p-4 shadow-soft">
          <p className="text-sm font-semibold">{D.stillToPost}</p>
          <p className="text-xs text-muted-foreground">{D.stillToPostHint}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {data.gaps.map((g) =>
              g.type === "diary" ? (
                <Link
                  key={`${g.sectionId}:${g.subjectId}`}
                  href={`/teacher/diary/new?section=${g.sectionId}&subject=${g.subjectId}`}
                  className="flex items-center gap-1.5 rounded-full border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary transition active:scale-95"
                >
                  <Plus className="size-3.5" /> {g.label} · {g.subject}
                  <span className="text-xs font-normal text-muted-foreground">{D.after(clock(g.after))}</span>
                </Link>
              ) : null,
            )}
          </div>
        </section>
      )}

      {canPost.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {[{ sectionId: undefined, label: D.allClasses }, ...canPost.map((x) => ({ sectionId: x.sectionId, label: x.label }))].map((x) => (
            <Link
              key={x.sectionId ?? "all"}
              href={x.sectionId ? `/teacher/diary?section=${x.sectionId}` : "/teacher/diary"}
              replace
              className={cn("shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition", filter === x.sectionId ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
            >
              {x.label}
            </Link>
          ))}
        </div>
      )}

      {!data.list.length ? (
        <EmptyState
          icon={NotebookPen}
          title={D.nothingPosted}
          description={canPost.length ? D.nothingPostedHint : D.notAssigned}
          action={
            canPost.length ? (
              <Button asChild>
                <Link href="/teacher/diary/new">{t.teacher.home.postHomework}</Link>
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
                t={t}
                action={
                  <Link href={`/teacher/diary/${e.id}`} aria-label={D.editEntry} className="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted">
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
