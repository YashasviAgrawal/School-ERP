"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  Clock3,
  DoorOpen,
  GraduationCap,
  MoreHorizontal,
  Pencil,
  Plus,
  Shapes,
  Trash2,
  TrendingUp,
  UserRoundCheck,
  UserRoundX,
  Users,
} from "lucide-react";
import { sectionLabel, type ClassView, type SectionView, type SessionView, type Structure, type TeacherOption } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PageHeader,
  Progress,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { Note } from "../bits";
import { ClassDialog, SectionDialog } from "./class-dialogs";
import { ClassSubjectsSheet } from "./class-subjects-sheet";
import { QuickSetupCard } from "./quick-setup";
import { byRole } from "./by-role";

export function ClassesPage() {
  return (
    <RequirePermission permission={["academics.manage", "assignments.manage"]}>
      <Classes />
    </RequirePermission>
  );
}

type Dialogs =
  | { kind: "class"; cls?: ClassView }
  | { kind: "section"; cls: ClassView; section?: SectionView }
  | { kind: "delete-class"; cls: ClassView }
  | { kind: "delete-section"; cls: ClassView; section: SectionView }
  | null;

function Classes() {
  const { can } = useSession();
  const canEdit = can("academics.manage");
  const canAssign = can("assignments.manage");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // ?year= shows another open year (next year, set up ahead of the year-end); none means this year
  const picked = params.get("year");
  const yearQuery = picked ? { sessionId: picked } : undefined;
  const structure = useApi<Structure>("/academics/structure", yearQuery);
  const teachers = useApi<TeacherOption[]>(canAssign ? "/academics/teachers" : null, yearQuery);
  const years = useApi<SessionView[]>("/academics/sessions");
  const open = (years.data ?? []).filter((y) => y.status !== "closed").sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const current = open.find((y) => y.status === "current");
  const [dialog, setDialog] = React.useState<Dialogs>(null);
  const [subjectsFor, setSubjectsFor] = React.useState<string | null>(null);

  const s = structure.data;
  const upcoming = s?.session.status === "upcoming";
  const reload = () => {
    structure.reload();
    teachers.reload();
    years.reload();
  };
  const showYear = (id: string) => router.replace(id === current?.id ? pathname : `${pathname}?year=${id}`, { scroll: false });

  const sections = s?.classes.flatMap((c) => c.sections) ?? [];
  const students = sections.reduce((n, x) => n + x.students, 0);
  const noTeacher = sections.filter((x) => !x.classTeacher).length;

  const move = async (cls: ClassView, by: -1 | 1) => {
    if (!s) return;
    const ids = s.classes.map((c) => c.id);
    const i = ids.indexOf(cls.id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await api.put("/academics/classes/order", { classIds: ids });
      structure.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const setPeriods = async (cls: ClassView, on: boolean) => {
    try {
      await api.patch(`/academics/classes/${cls.id}`, { periodAttendance: on });
      toast.success(
        on
          ? `${cls.name} now takes attendance every period. Each period's teacher takes the roll in the app.`
          : `${cls.name} takes attendance once a day again. Rolls already taken are kept.`,
      );
      structure.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const setClassTeacher = async (section: SectionView, label: string, membershipId: string | null) => {
    try {
      await api.put(`/academics/sections/${section.id}/class-teacher`, { membershipId });
      const name = teachers.data?.find((t) => t.membershipId === membershipId)?.name;
      toast.success(name ? `${name} is now the class teacher of ${label}` : `${label} has no class teacher now`);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Teachers"
        title="Classes and class teachers"
        description={
          s ? (
            <>
              The <span className="font-medium text-foreground">{s.session.name}</span> school year: classes in order, their sections, rooms and class teachers.
            </>
          ) : (
            "Classes in order, their sections, rooms and class teachers."
          )
        }
        actions={
          <>
            {canEdit && (
              <Button variant="outline" asChild>
                <Link href="/subjects">
                  <BookOpenCheck /> Subjects
                </Link>
              </Button>
            )}
            {canEdit && s && s.classes.length > 0 && (
              <Button onClick={() => setDialog({ kind: "class" })}>
                <Plus /> Add a class
              </Button>
            )}
          </>
        }
      />

      {open.length > 1 && (
        <Tabs value={s?.session.id ?? picked ?? current?.id ?? ""} onValueChange={showYear} className="mb-6">
          <TabsList>
            {open.map((y) => (
              <TabsTrigger key={y.id} value={y.id}>
                {y.name}
                <span className="font-normal text-muted-foreground">{y.status === "current" ? "this year" : "next year"}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {s && upcoming && (
        <Note title={`You are setting up ${s.session.name}`} className="mb-6">
          Changes here don&apos;t touch {current?.name ?? "this year"}. Students move into these sections when the year is closed.{" "}
          {can("session.rollover") && (
            <Link href="/rollover" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
              <TrendingUp className="size-3.5" /> Promote to next year
            </Link>
          )}
        </Note>
      )}

      {structure.error ? (
        <ErrorState error={structure.error} onRetry={structure.reload} />
      ) : !s ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : s.classes.length === 0 ? (
        canEdit ? (
          <QuickSetupCard subjects={s.subjects} sessionId={upcoming ? s.session.id : undefined} onDone={reload} onAddOne={() => setDialog({ kind: "class" })} />
        ) : (
          <Card className="p-10 text-center text-sm text-muted-foreground">No classes are set up for {s.session.name} yet. Your school admin adds them.</Card>
        )
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Classes" value={s.classes.length} icon={Shapes} />
            <StatCard label="Sections" value={sections.length} icon={DoorOpen} tone="info" />
            <StatCard
              label="Students"
              value={students}
              icon={GraduationCap}
              tone="success"
              hint={upcoming ? "They move in at the year-end" : `Studying in ${s.session.name}`}
            />
            <StatCard
              label="Without a class teacher"
              value={noTeacher}
              icon={noTeacher ? UserRoundX : UserRoundCheck}
              tone={noTeacher ? "warning" : "success"}
              hint={noTeacher ? "Pick one in each section below." : "Every section has one."}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {s.classes.map((cls, i) => (
              <ClassCard
                key={cls.id}
                cls={cls}
                first={i === 0}
                last={i === s.classes.length - 1}
                canEdit={canEdit}
                canAssign={canAssign}
                teachers={teachers.data}
                onSubjects={() => setSubjectsFor(cls.id)}
                onRename={() => setDialog({ kind: "class", cls })}
                onDelete={() => setDialog({ kind: "delete-class", cls })}
                onMove={(by) => void move(cls, by)}
                onPeriods={(on) => void setPeriods(cls, on)}
                onAddSection={() => setDialog({ kind: "section", cls })}
                onEditSection={(section) => setDialog({ kind: "section", cls, section })}
                onDeleteSection={(section) => setDialog({ kind: "delete-section", cls, section })}
                onClassTeacher={(section, id) => void setClassTeacher(section, sectionLabel(cls.name, section.name), id)}
              />
            ))}
          </div>
        </>
      )}

      {s && (
        <>
          <ClassDialog
            open={dialog?.kind === "class"}
            onOpenChange={(v) => !v && setDialog(null)}
            cls={dialog?.kind === "class" ? dialog.cls : undefined}
            subjects={s.subjects}
            sessionId={upcoming ? s.session.id : undefined}
            onSaved={reload}
          />
          <SectionDialog
            open={dialog?.kind === "section"}
            onOpenChange={(v) => !v && setDialog(null)}
            cls={dialog?.kind === "section" ? dialog.cls : undefined}
            section={dialog?.kind === "section" ? dialog.section : undefined}
            onSaved={reload}
          />
          <ConfirmDialog
            open={dialog?.kind === "delete-class"}
            onOpenChange={(v) => !v && setDialog(null)}
            title={dialog?.kind === "delete-class" ? `Delete ${dialog.cls.name}?` : ""}
            description={`Its sections, subjects and teacher assignments for ${s.session.name} go too. A class with students can't be deleted: move them first.`}
            confirmLabel="Delete class"
            onConfirm={async () => {
              if (dialog?.kind !== "delete-class") return;
              await api.delete(`/academics/classes/${dialog.cls.id}`);
              toast.success(`${dialog.cls.name} deleted`);
              reload();
            }}
          />
          <ConfirmDialog
            open={dialog?.kind === "delete-section"}
            onOpenChange={(v) => !v && setDialog(null)}
            title={dialog?.kind === "delete-section" ? `Delete section ${sectionLabel(dialog.cls.name, dialog.section.name)}?` : ""}
            description="Its class and subject teachers are taken off too. A section with students can't be deleted: move them first."
            confirmLabel="Delete section"
            onConfirm={async () => {
              if (dialog?.kind !== "delete-section") return;
              await api.delete(`/academics/sections/${dialog.section.id}`);
              toast.success(`Section ${sectionLabel(dialog.cls.name, dialog.section.name)} deleted`);
              reload();
            }}
          />
          <ClassSubjectsSheet
            cls={s.classes.find((c) => c.id === subjectsFor) ?? null}
            onClose={() => setSubjectsFor(null)}
            subjects={s.subjects}
            teachers={teachers.data}
            canEdit={canEdit}
            canAssign={canAssign}
            onChanged={reload}
          />
        </>
      )}
    </div>
  );
}

function ClassCard({
  cls,
  first,
  last,
  canEdit,
  canAssign,
  teachers,
  onSubjects,
  onRename,
  onDelete,
  onMove,
  onPeriods,
  onAddSection,
  onEditSection,
  onDeleteSection,
  onClassTeacher,
}: {
  cls: ClassView;
  first: boolean;
  last: boolean;
  canEdit: boolean;
  canAssign: boolean;
  teachers?: TeacherOption[];
  onSubjects: () => void;
  onRename: () => void;
  onDelete: () => void;
  onMove: (by: -1 | 1) => void;
  onPeriods: (on: boolean) => void;
  onAddSection: () => void;
  onEditSection: (s: SectionView) => void;
  onDeleteSection: (s: SectionView) => void;
  onClassTeacher: (s: SectionView, membershipId: string | null) => void;
}) {
  const students = cls.sections.reduce((n, s) => n + s.students, 0);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-3 border-b bg-muted/30 px-5 py-3.5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-semibold text-primary-ink">
          {cls.name.replace(/^Class\s+/i, "").slice(0, 3)}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-semibold">
            <span className="truncate">{cls.name}</span>
            {cls.periodAttendance && (
              <Badge tone="info" className="shrink-0" title="Attendance is taken every period as well as the morning register">
                Every period
              </Badge>
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            {pluralize(cls.sections.length, "section")} · {pluralize(students, "student")} · {pluralize(cls.subjects.length, "subject")}
          </p>
        </div>
        <Button variant="soft" size="sm" onClick={onSubjects}>
          <BookOpenCheck /> <span className="hidden sm:inline">Subjects &amp; teachers</span>
          <span className="sm:hidden">Subjects</span>
        </Button>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`More for ${cls.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onSelect={onRename}>
                <Pencil /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onAddSection}>
                <Plus /> Add a section
              </DropdownMenuItem>
              <DropdownMenuItem disabled={first} onSelect={() => onMove(-1)}>
                <ArrowUp /> Move up
              </DropdownMenuItem>
              <DropdownMenuItem disabled={last} onSelect={() => onMove(1)}>
                <ArrowDown /> Move down
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onPeriods(!cls.periodAttendance)}>
                <Clock3 /> {cls.periodAttendance ? "Take attendance once a day" : "Take attendance every period"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" onSelect={onDelete}>
                <Trash2 /> Delete class
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <ul className="divide-y">
        {cls.sections.map((section) => {
          const label = sectionLabel(cls.name, section.name);
          const full = section.capacity ? section.students / section.capacity : 0;
          return (
            <li key={section.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3 sm:grid-cols-[auto_9rem_1fr_auto]">
              <div className="flex size-9 items-center justify-center rounded-lg border bg-card text-sm font-semibold">{section.name}</div>
              <div className="min-w-0 text-sm">
                <div className="flex items-center gap-1.5 font-medium tabular-nums">
                  <Users className="size-3.5 text-muted-foreground" />
                  {section.students}
                  {section.capacity ? <span className="font-normal text-muted-foreground">/ {section.capacity}</span> : null}
                </div>
                {section.capacity ? (
                  <Progress
                    value={full * 100}
                    className="mt-1.5 h-1.5 w-24"
                    indicatorClassName={cn(full >= 1 ? "bg-danger" : full >= 0.9 ? "bg-warning" : "bg-success")}
                  />
                ) : (
                  <div className="mt-0.5 text-xs text-muted-foreground">{section.room ? `Room ${section.room}` : "No limit set"}</div>
                )}
              </div>
              <div className="col-span-3 min-w-0 sm:col-span-1">
                {canAssign && teachers ? (
                  <Select
                    value={section.classTeacher?.membershipId ?? ""}
                    onChange={(e) => onClassTeacher(section, e.target.value || null)}
                    aria-label={`Class teacher of ${label}`}
                    className={cn("h-9", !section.classTeacher && "text-muted-foreground")}
                  >
                    <option value="">No class teacher yet</option>
                    {byRole(teachers).map((g) => (
                      <optgroup key={g.role} label={g.role}>
                        {g.list.map((t) => (
                          <option key={t.membershipId} value={t.membershipId}>
                            {t.name}
                            {t.classTeacherOf.length && t.membershipId !== section.classTeacher?.membershipId
                              ? ` (class teacher of ${t.classTeacherOf.join(", ")})`
                              : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                ) : section.classTeacher ? (
                  <span className="text-sm">
                    <span className="text-muted-foreground">Class teacher:</span> {section.classTeacher.name}
                  </span>
                ) : (
                  <Badge tone="warning">No class teacher yet</Badge>
                )}
              </div>
              <div className="col-start-3 row-start-1 sm:col-start-4">
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`More for section ${label}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onSelect={() => onEditSection(section)}>
                        <Pencil /> Edit section
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/students?sectionId=${section.id}`}>
                          <GraduationCap /> See students
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem tone="danger" onSelect={() => onDeleteSection(section)}>
                        <Trash2 /> Delete section
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <button
          type="button"
          onClick={onAddSection}
          className="flex w-full items-center justify-center gap-1.5 border-t py-2.5 text-[13px] font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
        >
          <Plus className="size-3.5" /> Add a section
        </button>
      )}
    </Card>
  );
}
