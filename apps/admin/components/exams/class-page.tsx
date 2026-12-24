"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, CalendarRange, ChevronLeft, ClipboardCheck, FileQuestion, Pencil, Plus, Trophy, UserRoundCog, type LucideIcon } from "lucide-react";
import type { BlueprintSummary, ExamClassesView, ExamDetail, SectionTimetable, TeacherOption } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Select, Skeleton, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { indiaDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { DayView, Grid } from "../timetable/sections-page";
import { ClassResultsPanel } from "./class-results";
import { currentOf, examStatus } from "./classes-page";
import { DateSheetEditor } from "./datesheet-editor";
import { DateSheet, SheetsGrid } from "./exam-page";
import { NewExamDialog } from "./exams-page";
import { dayMonth } from "./shared";

// One class, everything about its exams in one place (docs/simple-panel.md):
// pick the exam, then results (and publishing), the exam timetable, who has
// entered marks, question papers, the class's week and its class teachers.

type Part = "results" | "datesheet" | "marks" | "papers" | "timetable" | "teacher";

export function ClassExamPage({ classId }: { classId: string }) {
  return (
    <RequirePermission permission={["exams.manage", "marks.publish", "marks.verify"]}>
      <ClassExams classId={classId} />
    </RequirePermission>
  );
}

function ClassExams({ classId }: { classId: string }) {
  const { can } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const overview = useApi<ExamClassesView>("/exams/classes");
  const k = overview.data?.classes.find((x) => x.id === classId);
  const today = overview.data?.today ?? indiaDay(new Date());

  // the exam and the part shown, kept in the address too; the ref holds the latest at once
  const [sel, setSel] = React.useState(() => ({ exam: params.get("exam") ?? "", part: (params.get("part") as Part | null) ?? "results" }));
  const latest = React.useRef(sel);
  const go = (next: Partial<typeof sel>) => {
    const merged = { ...latest.current, ...next };
    latest.current = merged;
    setSel(merged);
    const p = new URLSearchParams();
    if (merged.exam) p.set("exam", merged.exam);
    if (merged.part !== "results") p.set("part", merged.part);
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const exam = k ? (k.exams.find((e) => e.id === sel.exam) ?? currentOf(k.exams, today) ?? k.exams[0] ?? null) : null;
  const detail = useApi<ExamDetail>(exam ? `/exams/${exam.id}` : null);
  const kc = detail.data?.id === exam?.id ? detail.data?.classes.find((x) => x.id === classId) : undefined;
  const [editing, setEditing] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const refresh = () => {
    detail.reload();
    overview.reload();
  };

  const back = (
    <Link href="/exams" className="inline-flex items-center gap-1 hover:underline">
      <ChevronLeft className="size-3.5" /> Exams
    </Link>
  );

  if (overview.error && !overview.data) return <ErrorState error={overview.error} onRetry={overview.reload} />;
  if (!overview.data)
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-24" />
        <Skeleton className="mb-6 h-9 w-48" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-28 rounded-3xl" />
          ))}
        </div>
      </div>
    );
  if (!k)
    return (
      <div>
        <PageHeader eyebrow={back} title="Class not found" />
        <Card>
          <EmptyState
            icon={CalendarDays}
            title="This class isn't in this year's list"
            description="It may be from another year, or not one of the sections you teach."
          />
        </Card>
      </div>
    );

  const status = exam ? examStatus(exam, today) : null;
  const papersMade = can("papers.manage");
  const parts: { v: Part; label: string; icon: LucideIcon; line: string; show: boolean }[] = [
    {
      v: "results",
      label: "Results",
      icon: Trophy,
      line: !exam ? "No exam yet" : exam.released ? "Out to families" : status!.label,
      show: true,
    },
    {
      v: "datesheet",
      label: "Exam timetable",
      icon: CalendarRange,
      line: exam?.papers ? (exam.from === exam.to ? dayMonth(exam.from!) : `${dayMonth(exam.from!)} – ${dayMonth(exam.to!)}`) : "Not made yet",
      show: true,
    },
    {
      v: "marks",
      label: "Marks",
      icon: ClipboardCheck,
      line: exam?.counts.total ? `${exam.counts.checked + exam.counts.published} of ${exam.counts.total} checked` : "No mark sheets yet",
      show: true,
    },
    { v: "papers", label: "Question papers", icon: FileQuestion, line: "Make and print papers", show: papersMade },
    {
      v: "timetable",
      label: "Class timetable",
      icon: CalendarDays,
      line: "Period by period",
      show: can("timetable.view") || can("timetable.manage"),
    },
    {
      v: "teacher",
      label: "Class teacher",
      icon: UserRoundCog,
      line: k.sections.every((s) => s.classTeacher) ? k.sections.map((s) => s.classTeacher!.name.split(" ")[0]).join(", ") : "Not all sections have one",
      show: true,
    },
  ];
  const shown = parts.filter((p) => p.show);
  const part = shown.find((p) => p.v === sel.part)?.v ?? "results";
  const needsExam = part === "results" || part === "datesheet" || part === "marks";

  return (
    <div>
      <PageHeader
        eyebrow={back}
        title={k.name}
        description={`${k.students ? pluralize(k.students, "student") : "No students yet"} · ${k.sections.map((s) => s.label).join(", ")}`}
        actions={
          overview.data.canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Create an exam
            </Button>
          )
        }
      />

      {k.exams.length > 0 && (
        <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Exam">
          {k.exams.map((e) => {
            const st = examStatus(e, today);
            const on = e.id === exam?.id;
            return (
              <button
                key={e.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => go({ exam: e.id })}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card hover:bg-muted",
                )}
              >
                {e.name}
                <span
                  className={cn(
                    "size-2 rounded-full",
                    st.tone === "success"
                      ? "bg-success"
                      : st.tone === "warning"
                        ? "bg-warning"
                        : st.tone === "info"
                          ? "bg-info"
                          : st.tone === "primary"
                            ? "bg-primary-ink"
                            : "bg-muted-foreground/40",
                  )}
                  aria-label={st.label}
                />
              </button>
            );
          })}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6" role="tablist" aria-label="Show">
        {shown.map((p) => {
          const on = p.v === part;
          return (
            <button
              key={p.v}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => go({ part: p.v })}
              className={cn(
                "flex min-w-0 flex-col items-start gap-3 rounded-3xl p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "bg-primary text-primary-foreground shadow-lifted" : "border border-border/70 bg-card shadow-soft hover:shadow-lifted",
              )}
            >
              <span className={cn("grid size-9 place-items-center rounded-full", on ? "bg-white/55" : "bg-muted")}>
                <p.icon className="size-[18px]" />
              </span>
              <span className="w-full min-w-0">
                <span className="block text-sm font-semibold">{p.label}</span>
                <span className={cn("block truncate text-xs", on ? "text-primary-foreground/80" : "text-muted-foreground")}>{p.line}</span>
              </span>
            </button>
          );
        })}
      </div>

      {needsExam && !exam ? (
        <Card>
          <EmptyState
            icon={CalendarRange}
            title="No exam this year yet"
            description={
              overview.data.canManage ? "Create the exam first; then make this class's exam timetable." : "Exams show here once the school sets them up."
            }
            action={
              overview.data.canManage && (
                <Button onClick={() => setAdding(true)}>
                  <Plus className="size-4" /> Create an exam
                </Button>
              )
            }
          />
        </Card>
      ) : needsExam ? (
        detail.error && !detail.data ? (
          <ErrorState error={detail.error} onRetry={detail.reload} />
        ) : !kc || !detail.data ? (
          <Skeleton className="h-72 rounded-3xl" />
        ) : part === "results" ? (
          kc.papers.length === 0 ? (
            <Card>
              <EmptyState
                icon={Trophy}
                title={`${exam!.name} has no timetable for ${k.name} yet`}
                description="Results show once the papers are set and teachers enter marks."
                action={
                  detail.data.canManage && (
                    <Button onClick={() => go({ part: "datesheet" })}>
                      <CalendarRange className="size-4" /> Make the exam timetable
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <ClassResultsPanel exam={detail.data} klass={kc} onChanged={refresh} />
          )
        ) : part === "datesheet" ? (
          <div className="space-y-3">
            {detail.data.canManage && kc.papers.length > 0 && (
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil className="size-4" /> Change the timetable
                </Button>
              </div>
            )}
            <DateSheet k={kc} canManage={detail.data.canManage} onEdit={() => setEditing(true)} />
            <p className="text-xs text-muted-foreground">
              Families get the exam timetable when it is sent from{" "}
              <Link href={`/exams/${exam!.id}`} className="font-medium text-primary-ink hover:underline">
                {exam!.name}
              </Link>
              &apos;s own page, for every class at once.
            </p>
          </div>
        ) : (
          <SheetsGrid k={kc} today={today} onEdit={detail.data.canManage ? () => setEditing(true) : undefined} />
        )
      ) : part === "papers" ? (
        <QuestionPapers classId={k.id} className={k.name} />
      ) : part === "timetable" ? (
        <ClassTimetable sections={k.sections} />
      ) : (
        <ClassTeachers sections={k.sections} onChanged={overview.reload} />
      )}

      {kc && detail.data && (
        <DateSheetEditor
          open={editing}
          onOpenChange={setEditing}
          exam={detail.data}
          klass={kc}
          onSaved={(d) => {
            detail.setData(d);
            overview.reload();
          }}
        />
      )}
      <NewExamDialog
        open={adding}
        onOpenChange={setAdding}
        onSaved={(e) => {
          overview.reload();
          go({ exam: e.id, part: "datesheet" });
        }}
      />
    </div>
  );
}

/** The class's paper blueprints (the paper engine's recipes), with the papers made from each, and a way to make one. */
function QuestionPapers({ classId, className }: { classId: string; className: string }) {
  const { data, error, reload } = useApi<BlueprintSummary[]>("/papers/blueprints", { classId });
  const make = `/papers?class=${classId}&tab=blueprints`;
  return (
    <Card className="rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Question papers for {className}</h2>
          <p className="text-sm text-muted-foreground">A blueprint says how many questions of each kind; the paper is drawn from the question bank.</p>
        </div>
        <Button asChild>
          <Link href={make}>
            <Plus className="size-4" /> Make a question paper
          </Link>
        </Button>
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-4 h-24" />
      ) : data.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">No papers for {className} yet.</p>
      ) : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {data.map((b) => (
            <li key={b.id}>
              <Link href={`/papers/blueprints/${b.id}`} className="block rounded-2xl bg-muted/60 px-4 py-3 transition hover:bg-muted">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{b.name}</span>
                  {b.ready ? <Badge tone="success">Ready</Badge> : <Badge tone="warning">Needs questions</Badge>}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {b.subject.name} · {b.totalMarks} marks · {b.minutes} min · {pluralize(b.papers, "paper")} made
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** A section's week, read-only here; the timetable page changes it. */
function ClassTimetable({ sections }: { sections: ExamClassesView["classes"][number]["sections"] }) {
  const { can } = useSession();
  const [picked, setPicked] = React.useState(sections[0]?.id ?? "");
  const tt = useApi<SectionTimetable>(picked ? `/timetable/sections/${picked}` : null);
  const data = tt.data?.section.id === picked ? tt.data : null;
  const none = () => undefined;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Section">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === picked}
              onClick={() => setPicked(s.id)}
              className={cn(
                "rounded-full border px-4 py-1.5 text-sm font-semibold transition",
                s.id === picked ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card hover:bg-muted",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {can("timetable.manage") && picked && (
          <Button asChild variant="outline">
            <Link href={`/timetable?section=${picked}`}>
              <Pencil className="size-4" /> Change the timetable
            </Link>
          </Button>
        )}
      </div>
      {tt.error && !tt.data ? (
        <ErrorState error={tt.error} onRetry={tt.reload} />
      ) : !data ? (
        <Skeleton className="h-72 rounded-3xl" />
      ) : !data.schedule ? (
        <Note tone="info" title="No bell timings for this class yet">
          Set the periods under Settings &gt; Bell timings first; then the timetable can be filled in.
        </Note>
      ) : (
        <>
          <Grid data={data} manage={false} onEdit={none} />
          <DayView data={data} manage={false} onEdit={none} />
        </>
      )}
    </div>
  );
}

/** Each section's class teacher, changed here. A teacher away for a day is covered under Cover for an absent teacher. */
function ClassTeachers({ sections, onChanged }: { sections: ExamClassesView["classes"][number]["sections"]; onChanged: () => void }) {
  const { can } = useSession();
  const canAssign = can("assignments.manage");
  const teachers = useApi<TeacherOption[]>(canAssign ? "/academics/teachers" : null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const change = async (sectionId: string, label: string, membershipId: string | null) => {
    setBusy(sectionId);
    try {
      await api.put(`/academics/sections/${sectionId}/class-teacher`, { membershipId });
      const name = teachers.data?.find((t) => t.membershipId === membershipId)?.name;
      toast.success(name ? `${name} is now the class teacher of ${label}` : `${label} has no class teacher now`);
      onChanged();
      teachers.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="rounded-3xl p-5 sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">Class teachers</h2>
      <p className="text-sm text-muted-foreground">The class teacher marks the register and checks the class&apos;s marks.</p>
      <ul className="mt-4 space-y-2">
        {sections.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-2xl bg-muted/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-sm font-semibold shadow-soft">{s.label}</span>
              <span>
                <span className="block text-sm font-semibold">{s.classTeacher?.name ?? "No class teacher yet"}</span>
                <span className="block text-xs text-muted-foreground">Class teacher of {s.label}</span>
              </span>
            </span>
            {canAssign && teachers.data && (
              <Select
                value={s.classTeacher?.membershipId ?? ""}
                disabled={busy === s.id}
                onChange={(e) => change(s.id, s.label, e.target.value || null)}
                aria-label={`Class teacher of ${s.label}`}
                className="h-10 bg-card sm:w-72"
              >
                <option value="">No class teacher</option>
                {teachers.data.map((t) => (
                  <option key={t.membershipId} value={t.membershipId}>
                    {t.name}
                    {t.classTeacherOf.length && t.membershipId !== s.classTeacher?.membershipId ? ` (class teacher of ${t.classTeacherOf.join(", ")})` : ""}
                  </option>
                ))}
              </Select>
            )}
          </li>
        ))}
      </ul>
      {can("timetable.substitute") && (
        <p className="mt-4 text-sm text-muted-foreground">
          Class teacher away for a day?{" "}
          <Link href="/cover" className="font-medium text-primary-ink hover:underline">
            Cover for an absent teacher
          </Link>{" "}
          gives their register and periods to someone else for that day only.
        </p>
      )}
    </Card>
  );
}
