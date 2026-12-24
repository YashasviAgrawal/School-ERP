"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BookOpenCheck, CircleAlert, CircleCheck, ClipboardList, FilePlus2, Rocket, Search } from "lucide-react";
import type { SectionPace, SyllabusOverview } from "@erp/contracts";
import { Badge, Card, EmptyState, Input, PageHeader, Select, StatCard, cn, pluralize } from "@erp/ui";
import { useApi } from "@/lib/use-api";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { PACE, PaceBadge, PaceBar, SubjectDot, lastTaught, paceLine, weeksLabel } from "./shared";

export function SyllabusBoardPage() {
  return (
    <RequirePermission permission={["syllabus.view", "syllabus.manage", "homework.monitor"]}>
      <Board />
    </RequirePermission>
  );
}

type Show = "planned" | "behind" | "all";
type Klass = SyllabusOverview["classes"][number];
type Subject = Klass["subjects"][number];

const SHOW: { v: Show; label: string }[] = [
  { v: "planned", label: "With a syllabus" },
  { v: "behind", label: "Behind" },
  { v: "all", label: "Every subject" },
];

function Board() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const classId = params.get("class") ?? "";
  const show = (SHOW.find((s) => s.v === params.get("show"))?.v ?? "planned") as Show;
  const [q, setQ] = React.useState("");
  const { data, error, loading, reload } = useApi<SyllabusOverview>("/syllabus");

  const go = (next: { class?: string; show?: Show }) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (!v || (k === "show" && v === "planned")) p.delete(k);
      else p.set(k, v);
    }
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const classes = data?.classes ?? [];
  const term = q.trim().toLowerCase();
  const shown = classes
    .filter((k) => !classId || k.id === classId)
    .map((k) => ({
      ...k,
      subjects: k.subjects.filter(
        (s) =>
          (!term || s.subject.name.toLowerCase().includes(term) || k.name.toLowerCase().includes(term)) &&
          (show === "all" || (show === "planned" ? !!s.syllabusId : s.sections.some((x) => x.pace.status === "behind"))),
      ),
      unplanned: k.subjects.filter((s) => !s.syllabusId && (!term || s.subject.name.toLowerCase().includes(term) || k.name.toLowerCase().includes(term))),
    }))
    .filter((k) => k.subjects.length > 0);
  // classes with nothing planned yet, for the line at the bottom
  const bare = show === "planned" ? classes.filter((k) => (!classId || k.id === classId) && !k.subjects.some((s) => s.syllabusId)) : [];

  const t = data?.totals;
  const planned = classes.flatMap((k) => k.subjects).filter((s) => s.syllabusId).length;
  const unplanned = classes.flatMap((k) => k.subjects).filter((s) => !s.syllabusId).length;
  const teacherView = data && !data.canEdit;

  return (
    <div>
      <PageHeader
        eyebrow="Homework"
        title="Syllabus & pacing"
        description={
          teacherView
            ? "How far your sections have got with each syllabus. Finishing topics in the daily log moves them along."
            : "Every class's syllabus by subject, and how far each section has got against the plan. Teachers move it along by finishing topics in the daily log."
        }
      />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[118px] animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
          <ListSkeleton rows={5} />
        </div>
      ) : classes.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title={teacherView ? "No sections to show" : "No classes yet"}
            description={
              teacherView
                ? "Your sections show here once you are a class or subject teacher in one."
                : "Set up classes and their subjects under Teachers > Classes and class teachers, then plan each subject's syllabus here."
            }
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Behind" value={t?.behind ?? 0} icon={CircleAlert} tone="danger" hint="Sections a week or more behind the plan" />
            <StatCard
              label="On track"
              value={t?.on_track ?? 0}
              icon={CircleCheck}
              tone="success"
              hint={`Within a week of the plan${t?.done ? `; ${t.done} finished` : ""}`}
            />
            <StatCard label="Ahead" value={t?.ahead ?? 0} icon={Rocket} tone="info" hint="A week or more ahead of the plan" />
            <StatCard
              label={teacherView ? "Not started" : "Subjects planned"}
              value={
                teacherView ? (
                  (t?.not_started ?? 0)
                ) : (
                  <span>
                    {planned}
                    <span className="text-lg font-medium text-muted-foreground"> / {planned + unplanned}</span>
                  </span>
                )
              }
              icon={BookOpenCheck}
              tone="primary"
              hint={
                teacherView
                  ? "Sections with no lesson logged yet"
                  : t?.not_started
                    ? `${pluralize(t.not_started, "section")} with no lesson logged yet`
                    : "Class subjects with a syllabus"
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a class or subject"
                className="pl-9"
                aria-label="Find a class or subject"
              />
            </div>
            <div className="w-full sm:w-44">
              <Select value={classId} onChange={(e) => go({ class: e.target.value })} aria-label="Class">
                <option value="">All classes</option>
                {classes.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Which subjects">
              {SHOW.map((s) => (
                <button
                  key={s.v}
                  type="button"
                  role="tab"
                  aria-selected={show === s.v}
                  onClick={() => go({ show: s.v })}
                  className={cn(
                    "rounded-md px-3 py-1 text-[13px] font-medium transition",
                    show === s.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                  {s.v === "behind" && t?.behind ? <span className="ml-1.5 tabular-nums text-danger">{t.behind}</span> : null}
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <Card>
              <EmptyState
                compact
                icon={show === "behind" ? CircleCheck : ClipboardList}
                title={show === "behind" ? "No section is behind" : term ? "Nothing matches" : "No syllabus planned yet"}
                description={
                  show === "behind"
                    ? "Every section with a syllabus is within a week of its plan, or ahead."
                    : term
                      ? "Try another class or subject name."
                      : data.canEdit
                        ? "Show every subject and pick one to plan its syllabus, from a template or from scratch."
                        : "The school hasn't planned these syllabi yet."
                }
              />
            </Card>
          ) : (
            shown.map((k) => <ClassCard key={k.id} k={k} today={data.today} canEdit={data.canEdit} showUnplanned={show === "planned"} />)
          )}

          {bare.length > 0 && (
            <p className="text-sm text-muted-foreground">
              No syllabus yet in {bare.map((k) => k.name).join(", ")}.{" "}
              {data.canEdit && (
                <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => go({ show: "all" })}>
                  Show every subject
                </button>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ClassCard({ k, today, canEdit, showUnplanned }: { k: Klass & { unplanned: Subject[] }; today: string; canEdit: boolean; showUnplanned: boolean }) {
  const paces = k.subjects.flatMap((s) => s.sections);
  const behind = paces.filter((p) => p.pace.status === "behind").length;
  return (
    <section aria-labelledby={`class-${k.id}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id={`class-${k.id}`} className="text-base font-semibold tracking-tight">
          {k.name}
        </h2>
        <span className="text-xs text-muted-foreground">
          {pluralize(k.subjects.filter((s) => s.syllabusId).length, "subject")} planned
          {behind ? <span className="text-danger"> · {behind} behind</span> : null}
        </span>
      </div>
      <Card className="divide-y overflow-hidden">
        {k.subjects.map((s) => (
          <SubjectRow key={s.subject.id} classId={k.id} s={s} today={today} canEdit={canEdit} />
        ))}
        {showUnplanned && k.unplanned.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 bg-muted/30 px-4 py-3 text-xs text-muted-foreground sm:px-5">
            <span>No syllabus yet:</span>
            {k.unplanned.map((s) =>
              canEdit ? (
                <Link
                  key={s.subject.id}
                  href={`/syllabus/${k.id}/${s.subject.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2 py-0.5 font-medium text-foreground transition hover:border-primary-ink/40 hover:text-primary-ink"
                >
                  <SubjectDot name={s.subject.name} className="size-2" />
                  {s.subject.name}
                </Link>
              ) : (
                <span key={s.subject.id} className="inline-flex items-center gap-1.5">
                  <SubjectDot name={s.subject.name} className="size-2" />
                  {s.subject.name}
                </span>
              ),
            )}
          </div>
        )}
      </Card>
    </section>
  );
}

function SubjectRow({ classId, s, today, canEdit }: { classId: string; s: Subject; today: string; canEdit: boolean }) {
  const href = `/syllabus/${classId}/${s.subject.id}`;
  if (!s.syllabusId)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <SubjectDot name={s.subject.name} />
          <span className="font-medium">{s.subject.name}</span>
          <Badge tone="neutral">No syllabus yet</Badge>
        </div>
        {canEdit && (
          <Link href={href} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-ink hover:underline">
            <FilePlus2 className="size-4" /> Plan it
          </Link>
        )}
      </div>
    );
  return (
    <div className="grid gap-x-6 gap-y-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <Link href={href} className="group min-w-0">
        <div className="flex items-center gap-2.5">
          <SubjectDot name={s.subject.name} />
          <span className="font-medium group-hover:text-primary-ink">{s.subject.name}</span>
          <ArrowRight className="size-3.5 -translate-x-1 text-muted-foreground opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
        </div>
        <p className="mt-1 line-clamp-2 pl-5 text-xs text-muted-foreground">
          {s.template ?? "The school's own"} · {pluralize(s.chapters, "chapter")} · {weeksLabel(s.weeks)}
        </p>
      </Link>
      <ul className="space-y-2.5">
        {s.sections.map((p) => (
          <SectionLine key={p.section.id} p={p} href={href} today={today} />
        ))}
      </ul>
    </div>
  );
}

function SectionLine({ p, href, today }: { p: SectionPace; href: string; today: string }) {
  return (
    <li>
      <Link href={href} className="grid items-center gap-x-3 gap-y-1 rounded-lg sm:grid-cols-[3.25rem_minmax(0,1fr)_7.5rem_minmax(0,15rem)]">
        <span className="text-sm font-semibold tabular-nums">{p.section.label}</span>
        <div className="flex items-center gap-3">
          <PaceBar pace={p.pace} className="flex-1" />
          <span className="w-9 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground">{p.pace.percent}%</span>
        </div>
        <span>
          <PaceBadge status={p.pace.status} />
        </span>
        <span className="relative min-w-0 truncate text-xs text-muted-foreground">
          <span className={cn("font-medium", PACE[p.pace.status].text)}>{paceLine(p.pace)}</span>
          {p.pace.current && p.pace.status !== "done" && p.pace.status !== "not_started" ? ` · on ${p.pace.current.title}` : ""}
          <span className="sr-only">. {lastTaught(p.lastTaught, today)}</span>
        </span>
      </Link>
    </li>
  );
}
