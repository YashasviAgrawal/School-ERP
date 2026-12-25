"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRightLeft,
  ChevronRight,
  Download,
  FileBadge,
  FileSpreadsheet,
  GraduationCap,
  Search,
  TrendingUp,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { RELATION_LABEL, formatPhone, type SessionView, type StudentListItem, type StudentPage, type Structure } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Progress,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { indiaDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { SectionSelect, StudentStatusBadge, sectionOptions, type SectionOption } from "./shared";

const STATUSES = [
  { v: "active", label: "Studying" },
  { v: "left", label: "Left" },
  { v: "tc_issued", label: "TC issued" },
  { v: "all", label: "All" },
] as const;
type StatusFilter = (typeof STATUSES)[number]["v"];
const PAGE = 50;

export function StudentsPage() {
  return (
    <RequirePermission permission="students.view">
      <Students />
    </RequirePermission>
  );
}

function Students() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can } = useSession();
  const canManage = can("students.manage");

  // ?year= shows next year (set up ahead of the year-end): students admitted ahead, and those placed there
  const yearId = params.get("year") ?? "";
  const classId = params.get("classId") ?? "";
  const sectionId = params.get("sectionId") ?? "";
  // ?since= lists those admitted on or after a day ("New this month")
  const since = /^\d{4}-\d{2}-\d{2}$/.test(params.get("since") ?? "") ? params.get("since")! : "";
  const status = (STATUSES.some((s) => s.v === params.get("status")) ? params.get("status") : "active") as StatusFilter;
  const [typed, setTyped] = React.useState(params.get("q") ?? "");
  const [q, setQ] = React.useState(typed.trim());
  const [limit, setLimit] = React.useState(PAGE);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [moving, setMoving] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const setParam = React.useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    },
    [params, pathname, router],
  );

  // the search box writes to the address too, so a reload or a shared link keeps it
  React.useEffect(() => {
    if ((params.get("q") ?? "") !== q) setParam({ q });
  }, [q, params, setParam]);

  // a new filter starts from the first page with nothing picked
  const filterKey = `${yearId}|${classId}|${sectionId}|${status}|${q}|${since}`;
  const [lastKey, setLastKey] = React.useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setLimit(PAGE);
    setPicked(new Set());
  }

  const years = useApi<SessionView[]>("/academics/sessions");
  const open = (years.data ?? []).filter((y) => y.status !== "closed").sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const current = open.find((y) => y.status === "current");
  const structure = useApi<Structure>("/academics/structure", yearId ? { sessionId: yearId } : undefined);
  const ahead = structure.data?.session.status === "upcoming";
  const sections = sectionOptions(structure.data);
  const classSections = sections.filter((s) => !classId || s.classId === classId);
  const filters = {
    sessionId: yearId || undefined,
    classId: classId || undefined,
    sectionId: sectionId || undefined,
    status,
    q: q || undefined,
    admittedFrom: since || undefined,
  };
  const list = useApi<StudentPage>("/students", { ...filters, limit });
  const rows = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const filtered = Boolean(classId || sectionId || q || since || status !== "active");
  const monthStart = `${indiaDay(new Date()).slice(0, 8)}01`;
  const fresh = useApi<StudentPage>(structure.data && !ahead ? "/students" : null, { sessionId: yearId || undefined, admittedFrom: monthStart, limit: 1 });

  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  const exportList = async (ids?: string[]) => {
    setExporting(true);
    try {
      const qs = new URLSearchParams(Object.entries({ ...filters, ids: ids?.join(",") }).filter((e): e is [string, string] => Boolean(e[1])));
      await downloadFile(`/students/export?${qs}`, "Students.xlsx");
      toast.success(ids ? `${pluralize(ids.length, "student")} exported` : "Student list exported");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={cn(picked.size > 0 && "pb-20")}>
      <PageHeader
        eyebrow="Students"
        title="Students"
        description={
          structure.data ? (
            <>
              {list.data ? `${total.toLocaleString("en-IN")} ${ahead ? "joining" : status === "active" ? "studying" : "students"}` : "Students"} in{" "}
              <span className="font-medium text-foreground">{structure.data.session.name}</span>, in class, section and roll order.
            </>
          ) : (
            "Every student, in class, section and roll order."
          )
        }
        actions={
          <>
            <Button variant="outline" onClick={() => void exportList()} loading={exporting && picked.size === 0} disabled={!total}>
              <Download /> Export
            </Button>
            {can("students.import") && !ahead && (
              <Button variant="outline" asChild>
                <Link href="/imports?kind=students">
                  <FileSpreadsheet /> Import from Excel
                </Link>
              </Button>
            )}
            {canManage && (
              <Button asChild>
                <Link href={ahead ? `/students/new?year=${structure.data?.session.id}` : "/students/new"}>
                  <UserPlus /> Add a student
                </Link>
              </Button>
            )}
          </>
        }
      />

      {open.length > 1 && (
        <Tabs
          value={structure.data?.session.id ?? (yearId || current?.id || "")}
          onValueChange={(id) => setParam({ year: id === current?.id ? "" : id, classId: "", sectionId: "" })}
          className="mb-4"
        >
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

      {ahead && structure.data && (
        <Note title={`Joining in ${structure.data.session.name}`} className="mb-4">
          Students admitted ahead for next year, and this year&apos;s students as Year-end promotion places them. They move into these classes, and get their
          roll numbers in name order, when {current?.name ?? "this year"} closes.
        </Note>
      )}

      {structure.data && !ahead && (
        <Strip
          structure={structure.data}
          fresh={fresh.data?.total ?? null}
          showingNew={Boolean(since)}
          onNew={() => setParam({ since: since ? "" : monthStart, classId: "", sectionId: "", status: "" })}
          monthStart={monthStart}
        />
      )}
      {structure.data && structure.data.classes.length > 0 && (
        <ClassChips structure={structure.data} classId={classId} onPick={(id) => setParam({ classId: id, sectionId: "" })} />
      )}

      <Card className="overflow-hidden">
        {since && (
          <div className="flex items-center justify-between gap-3 border-b bg-primary/15 px-4 py-2.5 text-sm">
            <span>
              Admitted since <span className="font-medium">{shortDay(since)}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => setParam({ since: "" })}>
              <X /> Show everyone
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={can("guardians.view") ? "Search by name, admission number or parent's mobile" : "Search by name or admission number"}
              className="pl-9"
              aria-label="Search students"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:flex">
            <Select value={classId} onChange={(e) => setParam({ classId: e.target.value, sectionId: "" })} className="sm:w-40" aria-label="Class">
              <option value="">All classes</option>
              {structure.data?.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select value={sectionId} onChange={(e) => setParam({ sectionId: e.target.value })} className="sm:w-36" aria-label="Section">
              <option value="">All sections</option>
              {classSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Status">
            {STATUSES.map((s) => (
              <button
                key={s.v}
                type="button"
                role="tab"
                aria-selected={status === s.v}
                onClick={() => setParam({ status: s.v === "active" ? "" : s.v })}
                className={cn(
                  "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition",
                  status === s.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !list.data ? (
          <ListSkeleton className="p-4" rows={8} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title={filtered ? "No students match" : ahead ? `No one joining in ${structure.data?.session.name ?? "next year"} yet` : "No students yet"}
            description={
              filtered
                ? "Try another name or number, or clear the filters."
                : ahead
                  ? "Admit students who start next year here. This year's students appear as you decide in Year-end promotion."
                  : "Admit students one by one, or bring in the whole school from an Excel sheet."
            }
            action={
              filtered ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setTyped("");
                    router.replace(yearId ? `${pathname}?year=${yearId}` : pathname);
                  }}
                >
                  Clear filters
                </Button>
              ) : canManage ? (
                <div className="flex gap-2">
                  {can("students.import") && !ahead && (
                    <Button variant="outline" asChild>
                      <Link href="/imports?kind=students">
                        <FileSpreadsheet /> Import from Excel
                      </Link>
                    </Button>
                  )}
                  <Button asChild>
                    <Link href={ahead ? `/students/new?year=${structure.data?.session.id}` : "/students/new"}>
                      <UserPlus /> Add a student
                    </Link>
                  </Button>
                </div>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH className="w-10 pr-0">
                    <Checkbox
                      checked={allPicked ? true : picked.size ? "indeterminate" : false}
                      onCheckedChange={toggleAll}
                      aria-label="Pick every student shown"
                    />
                  </TH>
                  <TH>Student</TH>
                  <TH>Class</TH>
                  <TH className="hidden md:table-cell">Parent</TH>
                  <TH className="hidden lg:table-cell">Status</TH>
                  <TH className="w-10">
                    <span className="sr-only">Open</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((s) => (
                  <StudentRow key={s.id} s={s} picked={picked.has(s.id)} onPick={() => toggle(s.id)} />
                ))}
              </TBody>
            </Table>
            <div className="flex flex-col items-center gap-2 border-t px-5 py-3 text-sm text-muted-foreground sm:flex-row sm:justify-between">
              <span>
                Showing {rows.length.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
              </span>
              {list.data.nextCursor &&
                (limit < 500 ? (
                  <Button variant="outline" size="sm" loading={list.loading} onClick={() => setLimit((l) => Math.min(500, l + 100))}>
                    Show more
                  </Button>
                ) : (
                  <span>Narrow the filters to see the rest, or export them all.</span>
                ))}
            </div>
          </>
        )}
      </Card>

      {picked.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 lg:pl-64">
          <div className="flex items-center gap-2 rounded-2xl border bg-popover/95 p-2 pl-4 shadow-lifted backdrop-blur animate-slide-up">
            <span className="mr-2 text-sm font-medium tabular-nums">{pluralize(picked.size, "student")} picked</span>
            <Button variant="outline" size="sm" onClick={() => void exportList([...picked])} loading={exporting}>
              <Download /> Export
            </Button>
            {canManage && status === "active" && (
              <Button size="sm" onClick={() => setMoving(true)}>
                <ArrowRightLeft /> Move to a section
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" onClick={() => setPicked(new Set())} aria-label="Clear the picked students">
              <X />
            </Button>
          </div>
        </div>
      )}

      <MoveDialog
        open={moving}
        onOpenChange={setMoving}
        students={rows.filter((r) => picked.has(r.id))}
        sections={sections}
        onDone={() => {
          setPicked(new Set());
          list.reload();
          structure.reload();
        }}
      />
    </div>
  );
}

function StudentRow({ s, picked, onPick }: { s: StudentListItem; picked: boolean; onPick: () => void }) {
  const router = useRouter();
  const href = `/students/${s.id}`;
  return (
    <TR data-state={picked ? "selected" : undefined} className="cursor-pointer" onClick={() => router.push(href)}>
      <TD className="w-10 pr-0" onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={picked} onCheckedChange={onPick} aria-label={`Pick ${s.name}`} />
      </TD>
      <TD>
        <div className="flex items-center gap-3">
          <Avatar name={s.name} src={s.photoUrl} size={36} />
          <div className="min-w-0">
            <Link href={href} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
              {s.name}
            </Link>
            <div className="truncate text-xs text-muted-foreground">{s.admissionNo}</div>
          </div>
        </div>
      </TD>
      <TD className="whitespace-nowrap">
        {s.classLabel ? (
          <span className="inline-flex items-center gap-2">
            <Badge tone="outline" className="font-semibold">
              {s.classLabel}
            </Badge>
            {s.rollNo !== null && <span className="text-xs text-muted-foreground tabular-nums">Roll {s.rollNo}</span>}
          </span>
        ) : (
          <span className="text-muted-foreground">Not in a section</span>
        )}
      </TD>
      <TD className="hidden md:table-cell">
        {s.guardian ? (
          <div className="min-w-0">
            <div className="truncate">{s.guardian.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {RELATION_LABEL[s.guardian.relation]}
              {s.guardian.phone ? ` · ${s.guardian.phone.includes("•") ? s.guardian.phone : formatPhone(s.guardian.phone)}` : ""}
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">No parent added</span>
        )}
      </TD>
      <TD className="hidden lg:table-cell">
        <StudentStatusBadge status={s.status} />
      </TD>
      <TD className="w-10 text-muted-foreground">
        <ChevronRight className="size-4" />
      </TD>
    </TR>
  );
}

/** Move the picked students to one section, one by one, and say how it went. */
function MoveDialog({
  open,
  onOpenChange,
  students,
  sections,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  students: StudentListItem[];
  sections: SectionOption[];
  onDone: () => void;
}) {
  const [target, setTarget] = React.useState("");
  const [done, setDone] = React.useState(0);
  const [running, setRunning] = React.useState(false);
  const [failed, setFailed] = React.useState<{ name: string; why: string }[]>([]);

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTarget("");
      setDone(0);
      setFailed([]);
    }
  }

  const dest = sections.find((s) => s.id === target);
  const already = students.filter((s) => s.sectionId === target).length;
  const toMove = students.filter((s) => s.sectionId !== target);
  const room = dest?.capacity ? dest.capacity - dest.students : null;

  const run = async () => {
    setRunning(true);
    const errs: { name: string; why: string }[] = [];
    let n = 0;
    for (const s of toMove) {
      try {
        await api.put(`/students/${s.id}/section`, { sectionId: target });
      } catch (e) {
        errs.push({ name: s.name, why: errorMessage(e) });
      }
      setDone(++n);
    }
    setRunning(false);
    setFailed(errs);
    const moved = toMove.length - errs.length;
    if (moved) toast.success(`${pluralize(moved, "student")} moved to ${dest?.label}`);
    onDone();
    if (!errs.length) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !running && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move {pluralize(students.length, "student")}</DialogTitle>
          <DialogDescription>Each gets the next roll number in the new section. Their parents see the new class in the app.</DialogDescription>
        </DialogHeader>
        <Field label="Move to">
          <SectionSelect sections={sections} value={target} onChange={setTarget} disabled={running} />
        </Field>
        {dest && (
          <div className="space-y-1 text-sm text-muted-foreground">
            {already > 0 && (
              <p>
                {pluralize(already, "student is", "students are")} already in {dest.label}.
              </p>
            )}
            {room !== null && toMove.length > room && (
              <Note tone="warning">
                {dest.label} has room for {pluralize(Math.max(0, room), "more student")}; the rest won&apos;t move. Raise its limit in Classes first if needed.
              </Note>
            )}
          </div>
        )}
        {(running || done > 0) && <Progress value={(done / Math.max(1, toMove.length)) * 100} />}
        {failed.length > 0 && (
          <Note tone="danger" title={`${pluralize(failed.length, "student")} didn't move`}>
            <ul className="mt-1 space-y-0.5">
              {failed.slice(0, 6).map((f) => (
                <li key={f.name}>
                  {f.name}: {f.why}
                </li>
              ))}
            </ul>
          </Note>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={running}>
            {failed.length ? "Close" : "Cancel"}
          </Button>
          {!failed.length && (
            <Button onClick={() => void run()} loading={running} disabled={!target || !toMove.length}>
              <ArrowRightLeft /> Move {toMove.length ? pluralize(toMove.length, "student") : ""}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** The top of the list: how many are on the roll, who is new this month, and the everyday jobs. */
function Strip({
  structure,
  fresh,
  showingNew,
  onNew,
  monthStart,
}: {
  structure: Structure;
  fresh: number | null;
  showingNew: boolean;
  onNew: () => void;
  monthStart: string;
}) {
  const { can } = useSession();
  const sections = structure.classes.flatMap((k) => k.sections);
  const onRoll = sections.reduce((n, x) => n + x.students, 0);
  const classes = structure.classes.filter((k) => k.sections.some((x) => x.students > 0)).length;
  const jobs: { label: string; href: string; icon: LucideIcon; show: boolean }[] = [
    { label: "Issue a certificate", href: "/certificates", icon: FileBadge, show: can("certificates.issue") },
    { label: "Parents", href: "/parents", icon: Users, show: can("guardians.view") },
    { label: "Promote to next year", href: "/rollover", icon: TrendingUp, show: can("session.rollover") },
  ];
  const shown = jobs.filter((j) => j.show);
  return (
    <div className={cn("mb-4 grid gap-4 sm:grid-cols-2", shown.length > 0 && "xl:grid-cols-[1fr_1fr_1.5fr]")}>
      <div className="flex min-w-0 flex-col rounded-3xl bg-primary p-5 text-primary-foreground shadow-soft">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">On the roll</span>
          <span className="grid size-9 place-items-center rounded-full bg-white/55">
            <GraduationCap className="size-[18px]" />
          </span>
        </div>
        <div className="mt-3 text-4xl font-semibold tracking-tight tabular-nums">{onRoll.toLocaleString("en-IN")}</div>
        <div className="mt-1 text-sm text-primary-foreground/80">
          studying in {pluralize(classes, "class", "classes")}, {pluralize(sections.filter((x) => x.students > 0).length, "section")}
        </div>
      </div>
      <button
        type="button"
        onClick={onNew}
        aria-pressed={showingNew}
        disabled={!showingNew && !fresh}
        className={cn(
          "flex min-w-0 flex-col rounded-3xl border p-5 text-left shadow-soft transition hover:shadow-lifted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          showingNew ? "border-primary-ink/40 bg-primary/15" : "border-border/70 bg-card",
          "disabled:cursor-default disabled:hover:shadow-soft",
        )}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-muted-foreground">New this month</span>
          <span className="grid size-9 place-items-center rounded-full bg-muted">
            <UserPlus className="size-[18px]" />
          </span>
        </span>
        <span className="mt-3 text-4xl font-semibold tracking-tight tabular-nums">{fresh ?? "–"}</span>
        <span className="mt-1 text-sm text-muted-foreground">
          {showingNew ? "Shown below · tap to show everyone" : `admitted since ${shortDay(monthStart)}${fresh ? " · tap to see them" : ""}`}
        </span>
      </button>
      {shown.length > 0 && (
        <div className="min-w-0 rounded-3xl border border-border/70 bg-card p-5 shadow-soft sm:col-span-2 xl:col-span-1">
          <div className="text-sm font-semibold text-muted-foreground">Do it now</div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 xl:grid-cols-1">
            {shown.map((j) => (
              <Link
                key={j.href}
                href={j.href}
                className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-muted/60 px-3 py-2 text-sm font-medium transition hover:bg-primary/20"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card shadow-soft">
                  <j.icon className="size-4" />
                </span>
                <span className="truncate">{j.label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** One chip per class with how many study in it: the quickest way to a class's list. */
function ClassChips({ structure, classId, onPick }: { structure: Structure; classId: string; onPick: (id: string) => void }) {
  const count = (k: Structure["classes"][number]) => k.sections.reduce((n, x) => n + x.students, 0);
  const all = structure.classes.reduce((n, k) => n + count(k), 0);
  const chip = (on: boolean) =>
    cn(
      "flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card hover:bg-muted",
    );
  return (
    <div className="mb-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Classes">
      <button type="button" aria-pressed={!classId} onClick={() => onPick("")} className={chip(!classId)}>
        All classes <span className="tabular-nums opacity-70">{all}</span>
      </button>
      {structure.classes.map((k) => {
        const n = count(k);
        return (
          <button
            key={k.id}
            type="button"
            aria-pressed={classId === k.id}
            onClick={() => onPick(k.id)}
            className={cn(chip(classId === k.id), n === 0 && classId !== k.id && "text-muted-foreground")}
          >
            {k.name} <span className="tabular-nums opacity-70">{n}</span>
          </button>
        );
      })}
    </div>
  );
}
