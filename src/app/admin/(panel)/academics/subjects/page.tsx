import Link from "next/link";
import { BookOpen, CalendarRange, Layers, UserPlus } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listClasses, listSubjects, presetsFor } from "@/server/core/academics/structure";
import { assignmentBoard } from "@/server/core/academics/assignments";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { AcademicsTabs } from "@/components/academics/academics-tabs";
import { AddSubjectsButton, CopySubjectsButton, SubjectMenu } from "@/components/academics/subject-controls";
import { cn } from "@/lib/utils";

export const metadata = { title: "Subjects" };

export default async function SubjectsPage({ searchParams }: { searchParams: Promise<{ class?: string }> }) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("academics.manage")) return <NoAccess what="subjects" />;
  const session = ctx.session;
  const { class: classParam } = await searchParams;
  const header = <PageHeader eyebrow={session ? `Academics · ${session.name}` : "Academics"} title="Subjects" description="What each class studies this session. Colours carry through to timetables, the diary and report cards." />;
  if (!session)
    return (
      <div>
        {header}
        <EmptyState icon={CalendarRange} title="Create a session first" description="Subjects are set for each academic session." action={<Button asChild><Link href="/admin/academics/sessions">Go to sessions</Link></Button>} />
      </div>
    );

  const [classList, subjectList, board] = await withAdmin((tx) => Promise.all([listClasses(tx, ctx.school.id), listSubjects(tx, ctx.school.id, session.id), assignmentBoard(tx, ctx.school.id, session.id)]));
  if (!classList.length)
    return (
      <div>
        {header}
        <AcademicsTabs active="subjects" can={(k) => ctx.perms.has(k)} />
        <EmptyState icon={Layers} title="Add classes first" description="Subjects are added to a class." action={<Button asChild><Link href="/admin/academics/classes">Go to classes</Link></Button>} />
      </div>
    );

  const editable = !ctx.readOnly;
  const counts = new Map<string, number>();
  for (const s of subjectList) counts.set(s.classId, (counts.get(s.classId) ?? 0) + 1);
  const selected = classList.find((c) => c.id === classParam) ?? classList.find((c) => !counts.get(c.id)) ?? classList[0];
  const mine = subjectList.filter((s) => s.classId === selected.id);
  const boardClass = board.board.find((b) => b.id === selected.id);
  const classesLite = classList.map((c) => ({ id: c.id, name: c.name, subjects: counts.get(c.id) ?? 0, wing: c.wing }));
  const withoutSubjects = classesLite.filter((c) => !c.subjects).length;

  return (
    <div>
      {header}
      <AcademicsTabs active="subjects" can={(k) => ctx.perms.has(k)} />

      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        <nav aria-label="Classes" className="h-fit rounded-2xl border bg-card p-2 shadow-soft lg:sticky lg:top-20">
          <p className="px-2 pb-2 pt-1 text-xs text-muted-foreground">{withoutSubjects ? `${withoutSubjects} class${withoutSubjects === 1 ? "" : "es"} without subjects` : "Every class has subjects"}</p>
          <ul className="flex gap-1 overflow-x-auto scrollbar-none lg:grid">
            {classesLite.map((c) => (
              <li key={c.id} className="shrink-0">
                <Link
                  href={`/admin/academics/subjects?class=${c.id}`}
                  className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition hover:bg-muted", c.id === selected.id && "bg-primary/10 font-semibold text-primary hover:bg-primary/10")}
                >
                  <span className="flex-1 truncate">{c.name}</span>
                  <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", c.subjects ? "bg-muted text-muted-foreground" : "bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,black)]")}>{c.subjects}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">{selected.name}</h2>
              <p className="text-sm text-muted-foreground">
                {mine.length} subject{mine.length === 1 ? "" : "s"} · {boardClass?.sections.length ?? 0} section{boardClass?.sections.length === 1 ? "" : "s"} in {session.name}
              </p>
            </div>
            {editable && (
              <div className="flex flex-wrap gap-2">
                <CopySubjectsButton sessionId={session.id} fromClass={{ id: selected.id, name: selected.name, subjects: mine.length }} classes={classesLite} />
                <AddSubjectsButton sessionId={session.id} classId={selected.id} className={selected.name} presets={presetsFor(selected.wing)} existing={mine.map((s) => s.name)} />
              </div>
            )}
          </div>

          {!mine.length ? (
            <EmptyState icon={BookOpen} title={`No subjects for ${selected.name} yet`} description="Pick from common subjects in one go, or copy them from a class that already has them." compact />
          ) : (
            <ul className="grid gap-2.5">
              {mine.map((s) => {
                const sections = boardClass?.sections ?? [];
                const covered = sections.filter((sec) => sec.subjects[s.id]).length;
                return (
                  <li key={s.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-soft sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white" style={{ background: s.color }}>
                        {(s.code || s.name).slice(0, 3).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-semibold">{s.name}</p>
                          {s.isOptional && <Badge tone="info">Optional</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground">{s.code ? `Code ${s.code}` : "No code"}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                      {sections.map((sec) => {
                        const t = sec.subjects[s.id];
                        return (
                          <span
                            key={sec.id}
                            className={cn(
                              "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs",
                              t ? "bg-background" : "border-dashed border-warning/60 bg-warning-soft/40 text-[color-mix(in_oklch,var(--warning)_75%,black)]",
                            )}
                            title={t ? `${t.name} teaches ${s.name} in ${sec.label}` : `No ${s.name} teacher in ${sec.label}`}
                          >
                            <b className="font-semibold">{sec.label}</b>
                            {t ? <span className="max-w-28 truncate text-muted-foreground">{t.name}</span> : <UserPlus className="size-3" />}
                          </span>
                        );
                      })}
                      {sections.length > 0 && covered < sections.length && ctx.perms.has("assignments.manage") && (
                        <Link href={`/admin/academics/assignments#class-${selected.id}`} className="ml-1 text-xs font-medium text-primary hover:underline">
                          Assign
                        </Link>
                      )}
                    </div>
                    {editable && <SubjectMenu subject={{ id: s.id, name: s.name, code: s.code, color: s.color, isOptional: s.isOptional }} />}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
