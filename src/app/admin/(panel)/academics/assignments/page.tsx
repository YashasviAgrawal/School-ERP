import Link from "next/link";
import { CalendarRange, GraduationCap, Info, LayoutGrid, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { assignmentBoard } from "@/server/core/academics/assignments";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { AcademicsTabs } from "@/components/academics/academics-tabs";
import { AssignmentCell } from "@/components/academics/teacher-picker";
import { ConfirmDraftsButton } from "@/components/academics/confirm-drafts";
import { cn } from "@/lib/utils";

export const metadata = { title: "Teacher assignments" };

export default async function AssignmentsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("assignments.manage")) return <NoAccess what="teacher assignments" />;
  const { view } = await searchParams;
  const byTeacher = view === "teachers";
  const session = ctx.session;
  const header = (
    <PageHeader
      eyebrow={session ? `Academics · ${session.name}` : "Academics"}
      title="Teacher assignments"
      description="Who is class teacher of each section, and who teaches each subject there. A teacher's app shows exactly these classes."
    />
  );
  if (!session)
    return (
      <div>
        {header}
        <EmptyState icon={CalendarRange} title="Create a session first" description="Assignments are made for each academic session." action={<Button asChild><Link href="/admin/academics/sessions">Go to sessions</Link></Button>} />
      </div>
    );

  const data = await withAdmin((tx) => assignmentBoard(tx, ctx.school.id, session.id));
  const editable = !ctx.readOnly;
  const staffOptions = data.teachers.map((t) => ({ staffId: t.staffId, name: t.name, designation: t.designation, photoUrl: t.photoUrl, classTeacherOf: t.classTeacherOf, subjects: t.subjects }));
  const pct = data.stats.cells ? Math.round((data.stats.filled / data.stats.cells) * 100) : 0;
  const idle = data.teachers.filter((t) => !t.classTeacherOf.length && !t.subjects.length && /teacher/i.test(t.designation));

  return (
    <div>
      {header}
      <AcademicsTabs active="assignments" can={(k) => ctx.perms.has(k)} />

      {!data.board.length ? (
        <EmptyState icon={LayoutGrid} title="No sections yet" description={`Add sections for ${session.name} first — then assign teachers here.`} action={<Button asChild><Link href="/admin/academics/classes">Go to classes</Link></Button>} />
      ) : (
        <>
          <div className="mb-5 grid gap-4 rounded-2xl border bg-card p-5 shadow-soft md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-2xl font-semibold tabular-nums">{pct}%</p>
                <p className="text-sm text-muted-foreground">
                  {data.stats.filled} of {data.stats.cells} slots filled
                  {data.stats.sectionsWithoutClassTeacher > 0 && ` · ${data.stats.sectionsWithoutClassTeacher} section${data.stats.sectionsWithoutClassTeacher === 1 ? "" : "s"} without a class teacher`}
                </p>
              </div>
              <Progress value={pct} className="mt-3" color={pct === 100 ? "var(--success)" : undefined} />
            </div>
            <nav className="inline-flex h-10 items-center gap-1 justify-self-start rounded-xl bg-muted p-1 text-muted-foreground md:justify-self-end">
              {[
                { href: "/admin/academics/assignments", label: "By class", icon: LayoutGrid, on: !byTeacher },
                { href: "/admin/academics/assignments?view=teachers", label: "By teacher", icon: Users, on: byTeacher },
              ].map((t) => (
                <Link key={t.label} href={t.href} className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition hover:text-foreground", t.on && "bg-card text-foreground shadow-soft")}>
                  <t.icon className="size-4" /> {t.label}
                </Link>
              ))}
            </nav>
          </div>

          {data.stats.drafts > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-info/30 bg-info-soft/60 p-4">
              <Info className="size-5 shrink-0 text-info" />
              <p className="flex-1 text-sm">
                <b>{data.stats.drafts} assignments were copied from last year as drafts</b> (dashed). Change any that are different this year, then keep the rest. Drafts also
                become active automatically when {session.name} is made current.
              </p>
              {editable && <ConfirmDraftsButton sessionId={session.id} count={data.stats.drafts} />}
            </div>
          )}

          {!byTeacher ? (
            <div className="grid gap-5">
              {data.board.map((c) => (
                <section key={c.id} id={`class-${c.id}`} className="scroll-mt-24 overflow-hidden rounded-2xl border bg-card shadow-soft">
                  <header className="flex items-center gap-3 border-b px-5 py-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">{c.shortName}</span>
                    <h2 className="font-semibold">{c.name}</h2>
                    <span className="text-sm text-muted-foreground">
                      {c.sections.length} section{c.sections.length === 1 ? "" : "s"} · {c.subjects.length} subjects
                    </span>
                    {!c.subjects.length && (
                      <Link href={`/admin/academics/subjects?class=${c.id}`} className="ml-auto text-sm font-medium text-primary hover:underline">
                        Add subjects
                      </Link>
                    )}
                  </header>
                  <div className="overflow-x-auto">
                    <table className="w-full border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr className="text-left text-xs text-muted-foreground">
                          <th className="sticky left-0 z-10 bg-card px-4 py-2.5 font-medium">Section</th>
                          <th className="px-2 py-2.5 font-medium">
                            <span className="inline-flex items-center gap-1.5">
                              <GraduationCap className="size-3.5" /> Class teacher
                            </span>
                          </th>
                          {c.subjects.map((s) => (
                            <th key={s.id} className="px-2 py-2.5 font-medium">
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <span className="size-2 rounded-full" style={{ background: s.color }} /> {s.name}
                              </span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {c.sections.map((sec) => (
                          <tr key={sec.id} className="[&>td]:border-t">
                            <td className="sticky left-0 z-10 bg-card px-4 py-2 font-semibold">{sec.label}</td>
                            <td className="px-2 py-2">
                              <AssignmentCell staff={staffOptions} sectionId={sec.id} subjectId={null} teacher={sec.classTeacher} what={`Class teacher of ${sec.label}`} editable={editable} />
                            </td>
                            {c.subjects.map((s) => (
                              <td key={s.id} className="px-2 py-2">
                                <AssignmentCell staff={staffOptions} sectionId={sec.id} subjectId={s.id} teacher={sec.subjects[s.id] ?? null} what={`${s.name} · ${sec.label}`} editable={editable} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <>
              {idle.length > 0 && (
                <p className="mb-4 text-sm text-muted-foreground">
                  <b className="text-foreground">{idle.length}</b> teacher{idle.length === 1 ? " has" : "s have"} no classes in {session.name} yet.
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.teachers
                  .slice()
                  .sort((a, b) => b.classTeacherOf.length + b.subjects.length - (a.classTeacherOf.length + a.subjects.length))
                  .map((t) => {
                    const load = t.subjects.length;
                    return (
                      <article key={t.staffId} className="rounded-2xl border bg-card p-5 shadow-soft">
                        <div className="flex items-center gap-3">
                          <Avatar name={t.name} src={t.photoUrl} size={40} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">{t.name}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {t.designation} · {t.employeeNo}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-lg font-semibold tabular-nums leading-none">{load}</p>
                            <p className="text-[11px] text-muted-foreground">subject classes</p>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-1.5">
                          {t.classTeacherOf.map((l) => (
                            <Badge key={l} tone="primary">
                              <GraduationCap /> Class teacher {l}
                            </Badge>
                          ))}
                          {t.subjects.map((s) => (
                            <span key={s.label} className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs">
                              <span className="size-1.5 rounded-full" style={{ background: s.color }} />
                              {s.label}
                            </span>
                          ))}
                          {!t.classTeacherOf.length && !t.subjects.length && <span className="text-sm text-muted-foreground">No classes assigned.</span>}
                        </div>
                      </article>
                    );
                  })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
