import Link from "next/link";
import { CalendarRange, DoorOpen, Layers, UserPlus, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { structureOverview } from "@/server/core/academics/structure";
import { assignmentBoard } from "@/server/core/academics/assignments";
import { STANDARD_CLASSES, WINGS } from "@/server/core/academics/common";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { AcademicsTabs } from "@/components/academics/academics-tabs";
import { AddSectionsButton, AddStandardClassesButton, ClassMenu, NewClassButton, SectionMenu } from "@/components/academics/class-controls";
import { TeacherPicker } from "@/components/academics/teacher-picker";
import { cn } from "@/lib/utils";

export const metadata = { title: "Classes & sections" };

export default async function ClassesPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("academics.manage")) return <NoAccess what="classes & sections" />;
  const session = ctx.session;
  if (!session)
    return (
      <div>
        <PageHeader eyebrow="Academics" title="Classes & sections" />
        <EmptyState
          icon={CalendarRange}
          title="Create a session first"
          description="Sections belong to an academic session, e.g. 2026-27."
          action={
            <Button asChild>
              <Link href="/admin/academics/sessions">Go to sessions</Link>
            </Button>
          }
        />
      </div>
    );

  const [overview, board] = await withAdmin((tx) => Promise.all([structureOverview(tx, ctx.school.id, session.id), assignmentBoard(tx, ctx.school.id, session.id)]));
  const editable = !ctx.readOnly;
  const canAssign = editable && ctx.perms.has("assignments.manage");
  const staffOptions = board.teachers.map((t) => ({ staffId: t.staffId, name: t.name, designation: t.designation, photoUrl: t.photoUrl, classTeacherOf: t.classTeacherOf, subjects: t.subjects }));
  const sections = overview.flatMap((c) => c.sections);
  const noTeacher = sections.filter((s) => !s.classTeacher).length;
  const standard = STANDARD_CLASSES.map((c) => ({ name: c.name, wing: c.wing }));
  const groups = [...WINGS.map((w) => ({ key: w.key as string, label: w.label })), { key: "none", label: "Other classes" }]
    .map((g) => ({ ...g, classes: overview.filter((c) => (c.wing ?? "none") === g.key) }))
    .filter((g) => g.classes.length);

  return (
    <div>
      <PageHeader
        eyebrow={`Academics · ${session.name}`}
        title="Classes & sections"
        description="Classes stay the same every year. Sections, rooms and class teachers are set for each session."
        actions={
          editable && overview.length > 0 ? (
            <>
              <NewClassButton />
              <AddStandardClassesButton standard={standard} existing={overview.map((c) => c.name)} label="Add classes" />
            </>
          ) : null
        }
      />
      <AcademicsTabs active="classes" can={(k) => ctx.perms.has(k)} />

      {!overview.length ? (
        <EmptyState
          icon={Layers}
          title="Add your classes"
          description="Start with the standard list from Nursery to Class 12 and keep only the ones you run. Custom names work too."
          action={
            editable ? (
              <div className="flex flex-wrap justify-center gap-2">
                <AddStandardClassesButton standard={standard} existing={[]} size="lg" label="Choose classes" />
                <NewClassButton />
              </div>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Classes" value={overview.length} icon={Layers} tone="primary" />
            <StatCard label="Sections" value={sections.length} icon={DoorOpen} tone="info" hint={`in ${session.name}`} />
            <StatCard label="Students placed" value={sections.reduce((a, s) => a + s.students, 0).toLocaleString("en-IN")} icon={Users} tone="success" />
            <StatCard label="Need a class teacher" value={noTeacher} icon={UserPlus} tone={noTeacher ? "warning" : "success"} hint={noTeacher ? "Tap a section to assign" : "Every section is covered"} />
          </div>

          <div className="grid gap-8">
            {groups.map((g) => (
              <section key={g.key}>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {g.label} <span className="ml-1 font-normal normal-case tracking-normal">· {g.classes.length} class{g.classes.length === 1 ? "" : "es"}</span>
                </h2>
                <div className="grid gap-3">
                  {g.classes.map((c) => {
                    const i = overview.indexOf(c);
                    return (
                      <article key={c.id} className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-soft md:flex-row md:items-start">
                        <div className="flex items-start gap-3 md:w-52 md:shrink-0">
                          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">{c.shortName}</div>
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-semibold">{c.name}</h3>
                            <p className="text-xs text-muted-foreground">
                              {c.students} student{c.students === 1 ? "" : "s"}
                            </p>
                            <Link
                              href={`/admin/academics/subjects?class=${c.id}`}
                              className={cn("text-xs text-muted-foreground hover:text-primary hover:underline", !c.subjects && "font-medium text-[color-mix(in_oklch,var(--warning)_75%,black)]")}
                            >
                              {c.subjects ? `${c.subjects} subjects` : "Add subjects"}
                            </Link>
                          </div>
                          {editable && <ClassMenu cls={{ id: c.id, name: c.name, shortName: c.shortName, wing: c.wing }} first={i === 0} last={i === overview.length - 1} />}
                        </div>

                        <div className="flex flex-1 flex-wrap gap-2.5">
                          {c.sections.map((s) => {
                            const label = `${c.shortName}-${s.name}`;
                            const pct = s.capacity ? Math.min(100, (s.students / s.capacity) * 100) : 0;
                            return (
                              <div key={s.id} className="group w-[184px] rounded-xl border bg-background p-3 transition hover:border-primary/30">
                                <div className="flex items-start justify-between">
                                  <div>
                                    <p className="text-lg font-semibold leading-none tracking-tight">{label}</p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">{s.room ? `Room ${s.room}` : "No room set"}</p>
                                  </div>
                                  {editable && <SectionMenu section={s} label={label} />}
                                </div>
                                <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
                                  <Users className="size-3.5" />
                                  <span className="tabular-nums">
                                    {s.students}
                                    {s.capacity ? ` / ${s.capacity}` : ""}
                                  </span>
                                  {s.capacity ? (
                                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                                      <span className={cn("block h-full rounded-full", pct >= 100 ? "bg-danger" : pct > 85 ? "bg-warning" : "bg-primary/60")} style={{ width: `${pct}%` }} />
                                    </span>
                                  ) : null}
                                </div>
                                <TeacherPicker staff={staffOptions} sectionId={s.id} subjectId={null} value={s.classTeacher?.staffId ?? null} what={`Class teacher of ${label}`} disabled={!canAssign}>
                                  {s.classTeacher ? (
                                    <button className={cn("mt-2.5 flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs transition", canAssign && "hover:bg-muted", s.classTeacher.draft && "border border-dashed border-info/50")}>
                                      <Avatar name={s.classTeacher.name} src={s.classTeacher.photoUrl} size={22} />
                                      <span className="min-w-0 flex-1 truncate font-medium">{s.classTeacher.name}</span>
                                      {s.classTeacher.draft && <span className="text-[10px] font-medium text-info">draft</span>}
                                    </button>
                                  ) : (
                                    <button
                                      disabled={!canAssign}
                                      className="mt-2.5 flex w-full items-center gap-1.5 rounded-lg border border-dashed border-warning/60 bg-warning-soft/50 px-2 py-1.5 text-xs font-medium text-[color-mix(in_oklch,var(--warning)_75%,black)] transition hover:bg-warning-soft"
                                    >
                                      <UserPlus className="size-3.5" /> {canAssign ? "Assign class teacher" : "No class teacher"}
                                    </button>
                                  )}
                                </TeacherPicker>
                              </div>
                            );
                          })}
                          {editable && <AddSectionsButton sessionId={session.id} classId={c.id} className={c.name} existing={c.sections.map((s) => s.name)} />}
                          {!editable && !c.sections.length && <p className="self-center text-sm text-muted-foreground">No sections in {session.name}.</p>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
