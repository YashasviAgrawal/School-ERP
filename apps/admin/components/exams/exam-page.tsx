"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Clock,
  FileText,
  Hourglass,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
  Trophy,
  Undo2,
} from "lucide-react";
import type { ExamClass, ExamDetail, PaperView, SheetCell } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api } from "@/lib/api";
import { formatDate, indiaDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { ClassResultsPanel } from "./class-results";
import { DateSheetEditor } from "./datesheet-editor";
import { NewExamDialog } from "./exams-page";
import { ReportCardsPanel } from "./report-cards-panel";
import { SHEET, SheetBar, SheetLegend, clock, dayMonth, examDates, lasts, marks, stageOf, weekday, weightLine } from "./shared";

export function ExamPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={["exams.manage", "marks.publish", "marks.verify"]}>
      <Exam id={id} />
    </RequirePermission>
  );
}

type Tab = "datesheet" | "sheets" | "results" | "cards";

function Exam({ id }: { id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can } = useSession();
  const { data, error, loading, reload, setData } = useApi<ExamDetail>(`/exams/${id}`);
  const [editing, setEditing] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const today = indiaDay(new Date());

  // the class and tab shown, kept in the address too; the ref holds the latest at once, so two quick clicks don't undo each other
  const [sel, setSel] = React.useState(() => ({ class: params.get("class") ?? "", tab: params.get("tab") ?? "" }));
  const latest = React.useRef(sel);
  const go = (next: { class?: string; tab?: Tab }) => {
    const merged = { ...latest.current, ...next };
    latest.current = merged;
    setSel(merged);
    const p = new URLSearchParams();
    if (merged.class) p.set("class", merged.class);
    if (merged.tab && merged.tab !== "datesheet") p.set("tab", merged.tab);
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const back = (
    <Link href="/exams/all" className="inline-flex items-center gap-1 hover:underline">
      <ChevronLeft className="size-3.5" /> All exams
    </Link>
  );

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div>
        <Skeleton className="mb-2 h-4 w-32" />
        <Skeleton className="mb-6 h-8 w-64" />
        <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[118px]" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );

  const e = data;
  const withPapers = e.classes.filter((k) => k.papers.length > 0);
  const chosen = e.classes.find((k) => k.id === sel.class) ?? withPapers[0] ?? e.classes[0];
  const tabs: { v: Tab; label: string }[] = [
    { v: "datesheet", label: "Date sheet" },
    { v: "sheets", label: "Mark sheets" },
    { v: "results", label: "Results" },
    ...(can("reportcards.view") || can("reportcards.publish") ? [{ v: "cards" as const, label: "Report cards" }] : []),
  ];
  const tab = tabs.find((t) => t.v === sel.tab)?.v ?? "datesheet";

  // open sheets whose paper has been written: the ones holding things up
  const paperDay = new Map(e.classes.flatMap((k) => k.papers.map((p) => [p.id, p.date] as const)));
  const late = e.classes
    .flatMap((k) => k.sections.flatMap((s) => Object.entries(s.sheets)))
    .filter(([pid, c]) => c.status === "open" && (paperDay.get(pid) ?? "") <= today).length;
  const stage = stageOf({ ...e, classes: withPapers.length }, today);
  const dates = examDates(e.from, e.to);

  const send = async () => {
    const r = await api.post<{ sent: number; classes: number }>(`/exams/${e.id}/datesheet/send`, {});
    toast.success(`Date sheet sent to ${pluralize(r.sent, "family", "families")} in ${pluralize(r.classes, "class", "classes")}`);
    reload();
  };

  return (
    <div>
      <PageHeader
        eyebrow={back}
        title={e.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" /> {dates ?? "No papers yet"}
            </span>
            <span>{weightLine(e.weight)}</span>
            <Badge tone={stage.tone} dot>
              {stage.label}
            </Badge>
          </span>
        }
        actions={
          e.canManage && (
            <>
              <Button variant={e.datesheetSentAt && !e.datesheetChanged ? "outline" : "default"} onClick={() => setSending(true)} disabled={!e.papers}>
                <Send className="size-4" /> {e.datesheetSentAt ? "Send date sheet again" : "Send date sheet"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setRenaming(true)}>
                    <Pencil /> Change name or weight
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setRemoving(true)} className="text-danger focus:text-danger">
                    <Trash2 /> Remove the exam
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )
        }
      />

      {e.canManage && e.datesheetChanged && (
        <Note tone="warning" className="mb-6" title="Papers changed since the date sheet went out">
          Families got it on {formatDate(e.datesheetSentAt!)}. Send it again so they have the latest dates; the changed papers are marked below.
        </Note>
      )}

      <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard
            label="Checked"
            value={
              <span>
                {e.counts.checked + e.counts.published}
                <span className="text-lg font-medium text-muted-foreground"> / {e.counts.total}</span>
              </span>
            }
            icon={CircleCheck}
            tone="success"
            hint="Mark sheets ready for results, or out"
          />
          <StatCard label="Waiting for a check" value={e.counts.submitted} icon={ClipboardCheck} tone="warning" hint="Submitted by the subject teacher" />
          <StatCard
            label="Not submitted"
            value={e.counts.open}
            icon={late ? CircleAlert : Hourglass}
            tone={late ? "danger" : "info"}
            hint={late ? `${late} of them for papers already written` : "Papers not written yet"}
          />
          <StatCard
            label="Results out"
            value={
              <span>
                {e.released}
                <span className="text-lg font-medium text-muted-foreground"> / {withPapers.length}</span>
              </span>
            }
            icon={Trophy}
            tone="primary"
            hint={withPapers.length ? "Classes whose families can see results" : "No class has papers yet"}
          />
        </div>

        {e.classes.length === 0 ? (
          <Card>
            <EmptyState
              icon={CalendarPlus}
              title="No classes to show"
              description={e.canManage ? "Set up classes and their subjects first, under Teachers > Classes and class teachers." : "Your sections show here."}
            />
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
            <ClassPicker classes={e.classes} chosen={chosen!} onChoose={(k) => go({ class: k })} />

            <div className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">{chosen!.name}</h2>
                  <p className="text-sm text-muted-foreground">
                    {pluralize(chosen!.papers.length, "paper")} · {chosen!.sections.map((s) => s.label).join(", ")}
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Show">
                  {tabs.map((t) => (
                    <button
                      key={t.v}
                      type="button"
                      role="tab"
                      aria-selected={tab === t.v}
                      onClick={() => go({ tab: t.v })}
                      className={cn(
                        "rounded-md px-3 py-1 text-[13px] font-medium transition",
                        tab === t.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {tab === "datesheet" ? (
                <DateSheet k={chosen!} canManage={e.canManage} onEdit={() => setEditing(true)} />
              ) : tab === "sheets" ? (
                <SheetsGrid k={chosen!} today={today} onEdit={e.canManage ? () => setEditing(true) : undefined} />
              ) : tab === "results" ? (
                <ClassResultsPanel exam={e} klass={chosen!} onChanged={reload} />
              ) : (
                <ReportCardsPanel exam={e} klass={chosen!} />
              )}
            </div>
          </div>
        )}
      </div>

      {chosen && (
        <DateSheetEditor
          open={editing}
          onOpenChange={setEditing}
          exam={e}
          klass={chosen}
          onSaved={(d) => {
            setData(d);
            go({ class: chosen.id, tab: "datesheet" });
          }}
        />
      )}
      <NewExamDialog open={renaming} onOpenChange={setRenaming} exam={e} onSaved={() => reload()} />
      <ConfirmDialog
        open={sending}
        onOpenChange={setSending}
        tone="default"
        title={e.datesheetSentAt ? `Send ${e.name}'s date sheet again?` : `Send ${e.name}'s date sheet?`}
        description={
          <>
            Parents of {pluralize(withPapers.length, "class", "classes")} ({withPapers.map((k) => k.name).join(", ")}) get it in the app
            {e.datesheetSentAt ? ", marked as changed" : ""}. Students see it under Exams.
          </>
        }
        confirmLabel="Send"
        onConfirm={send}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${e.name}?`}
        description="Its date sheets and empty mark sheets go too. An exam with marks entered can't be removed."
        confirmLabel="Remove exam"
        onConfirm={async () => {
          await api.delete(`/exams/${e.id}`);
          toast.success(`${e.name} removed`);
          router.push("/exams");
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------- classes */

function classLine(k: ExamClass) {
  if (!k.papers.length) return { text: "No date sheet", tone: "text-muted-foreground" };
  if (k.released) return { text: "Results out", tone: "text-success" };
  if (!k.counts.total) return { text: "No students yet", tone: "text-muted-foreground" };
  const done = k.counts.checked + k.counts.published;
  if (k.counts.total && done === k.counts.total) return { text: "Ready to publish", tone: "text-info" };
  return { text: `${done} of ${k.counts.total} checked`, tone: "text-muted-foreground" };
}

function ClassPicker({ classes, chosen, onChoose }: { classes: ExamClass[]; chosen: ExamClass; onChoose: (id: string) => void }) {
  return (
    <>
      <div className="lg:hidden">
        <Select value={chosen.id} onChange={(ev) => onChoose(ev.target.value)} aria-label="Class">
          {classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name} · {classLine(k).text}
            </option>
          ))}
        </Select>
      </div>
      <nav aria-label="Classes" className="hidden lg:block">
        <Card className="overflow-hidden p-1.5">
          <ul className="space-y-0.5">
            {classes.map((k) => {
              const line = classLine(k);
              const on = k.id === chosen.id;
              return (
                <li key={k.id}>
                  <button
                    type="button"
                    onClick={() => onChoose(k.id)}
                    aria-current={on ? "true" : undefined}
                    className={cn(
                      "w-full rounded-lg px-3 text-left transition",
                      k.papers.length ? "py-2" : "py-1.5",
                      on ? "bg-primary/10" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("text-sm font-medium", on && "text-primary-ink", !k.papers.length && !on && "text-muted-foreground")}>{k.name}</span>
                      {k.released ? (
                        <CircleCheck className="size-3.5 text-success" aria-hidden />
                      ) : !k.papers.length ? (
                        <span className="text-[11px] text-muted-foreground">No date sheet</span>
                      ) : null}
                    </span>
                    {k.papers.length > 0 && <span className={cn("block text-xs", line.tone)}>{line.text}</span>}
                    {k.papers.length > 0 && !k.released && k.counts.total > 0 && <SheetBar counts={k.counts} className="mt-1.5 h-1" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      </nav>
    </>
  );
}

/* ----------------------------------------------------------- date sheet */

export function DateSheet({ k, canManage, onEdit }: { k: ExamClass; canManage: boolean; onEdit: () => void }) {
  if (!k.papers.length)
    return (
      <Card>
        <EmptyState
          icon={CalendarPlus}
          title={`No date sheet for ${k.name} yet`}
          description={
            k.subjects.length
              ? `${k.name} has ${pluralize(k.subjects.length, "subject")}. Pick the ones with a paper, then fill in the days in one go.`
              : `${k.name} has no subjects yet. Add them under Subjects first.`
          }
          action={
            canManage &&
            k.subjects.length > 0 && (
              <Button onClick={onEdit}>
                <CalendarPlus className="size-4" /> Make the date sheet
              </Button>
            )
          }
        />
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Day</th>
              <th className="px-4 py-2.5 font-medium">Subject</th>
              <th className="px-4 py-2.5 font-medium">Time</th>
              <th className="px-4 py-2.5 text-right font-medium">Marks</th>
              <th className="px-4 py-2.5 font-medium">Covers</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {k.papers.map((p) => (
              <PaperLine key={p.id} p={p} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-3">
        <p className="text-xs text-muted-foreground">
          {k.released
            ? "Results are out, so each paper's marks are fixed."
            : k.subjects.length > k.papers.length
              ? `No paper in ${k.subjects
                  .filter((x) => !k.papers.some((p) => p.subject.id === x.id))
                  .map((x) => x.name)
                  .join(", ")}`
              : "Every subject has a paper"}
        </p>
        {canManage && (
          <Button size="sm" variant="outline" onClick={onEdit}>
            <Pencil className="size-3.5" /> Edit date sheet
          </Button>
        )}
      </div>
    </Card>
  );
}

function PaperLine({ p }: { p: PaperView }) {
  const time = p.startsAt ? `${clock(p.startsAt)}${p.endsAt ? ` – ${clock(p.endsAt)}` : ""}` : "Time not set";
  const long = lasts(p.startsAt, p.endsAt);
  return (
    <tr className="align-top">
      <td className="whitespace-nowrap px-4 py-3">
        <span className="block font-medium tabular-nums">{dayMonth(p.date)}</span>
        <span className="text-xs text-muted-foreground">{weekday(p.date)}</span>
      </td>
      <td className="px-4 py-3">
        <span className="font-medium">{p.subject.name}</span>
        {p.changed && (
          <Badge tone="warning" className="ml-2">
            Changed
          </Badge>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <span className={cn("inline-flex items-center gap-1.5", !p.startsAt && "text-muted-foreground")}>
          <Clock className="size-3.5 text-muted-foreground" /> {time}
        </span>
        {long && <span className="block pl-5 text-xs text-muted-foreground">{long}</span>}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
        <span className="font-medium">{marks(p.maxMarks)}</span>
        <span className="block text-xs text-muted-foreground">{p.passMarks != null ? `pass ${marks(p.passMarks)}` : "no pass mark"}</span>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{p.syllabus ?? "–"}</td>
    </tr>
  );
}

/* ---------------------------------------------------------- mark sheets */

export function SheetsGrid({ k, today, onEdit }: { k: ExamClass; today: string; onEdit?: () => void }) {
  if (!k.papers.length)
    return (
      <Card>
        <EmptyState
          icon={FileText}
          title="No mark sheets yet"
          description={`Each section of ${k.name} gets a mark sheet for every paper once the date sheet is made.`}
          action={
            onEdit && (
              <Button variant="outline" onClick={onEdit}>
                <CalendarPlus className="size-4" /> Make the date sheet
              </Button>
            )
          }
        />
      </Card>
    );
  return (
    <div className="space-y-3">
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="sticky left-0 z-10 bg-muted/40 px-4 py-2.5 text-left font-medium backdrop-blur">Section</th>
                {k.papers.map((p) => (
                  <th key={p.id} className="min-w-[7.5rem] px-2 py-2.5 text-left font-medium">
                    <span className="block text-foreground">{p.subject.name}</span>
                    <span className="font-normal">{dayMonth(p.date)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {k.sections.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-2.5 text-left align-top font-medium">
                    {s.label}
                    {s.classTeacher && <span className="block text-xs font-normal text-muted-foreground">{s.classTeacher}</span>}
                  </th>
                  {k.papers.map((p) => {
                    const cell = s.sheets[p.id];
                    return (
                      <td key={p.id} className="px-2 py-2.5 align-top">
                        {cell ? <Cell cell={cell} written={p.date <= today} subject={p.subject.name} /> : <span className="text-muted-foreground">–</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <SheetLegend counts={k.counts} />
    </div>
  );
}

function Cell({ cell, written, subject }: { cell: SheetCell; written: boolean; subject: string }) {
  const sentBack = cell.status === "open" && cell.returnNote;
  const label = sentBack
    ? "Sent back"
    : cell.status === "open"
      ? written
        ? cell.entered
          ? `${cell.entered} of ${cell.strength}`
          : "Not started"
        : "Not written"
      : SHEET[cell.status].short;
  const tip = [
    `${subject}: ${sentBack ? `sent back, "${cell.returnNote}"` : SHEET[cell.status].label.toLowerCase()}`,
    cell.status === "open" ? `${cell.entered} of ${cell.strength} marks in` : null,
    cell.teacher ? `Teacher: ${cell.teacher}` : "No subject teacher assigned",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Tooltip content={tip}>
      <Link
        href={`/exams/sheets/${cell.id}`}
        className={cn(
          "flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition hover:shadow-soft",
          sentBack ? "border-danger/30 bg-danger-soft text-danger" : SHEET[cell.status].chip,
          cell.status === "open" && !written && "border-dashed opacity-70",
          cell.status === "open" && written && !sentBack && cell.entered === 0 && "border-danger/30 text-danger",
        )}
      >
        {sentBack && <Undo2 className="size-3" />}
        <span className="truncate">{label}</span>
      </Link>
    </Tooltip>
  );
}
