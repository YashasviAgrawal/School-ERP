"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BellRing, CalendarDays, CalendarOff, History, RotateCcw, Search } from "lucide-react";
import type { AttendanceStatus, AttendanceToday, Counts, Register, RegisterStudent } from "@erp/contracts";
import { Avatar, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, Tooltip, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { PeriodsCard } from "./periods-card";
import { CountsBar, DateNav, MARK, longDay } from "./shared";

export function RegisterPage({ sectionId }: { sectionId: string }) {
  return (
    <RequirePermission permission={["attendance.view", "attendance.mark", "attendance.edit_past"]}>
      <RegisterView sectionId={sectionId} />
    </RequirePermission>
  );
}

type Mark = { status: AttendanceStatus; note: string };
const ORDER: AttendanceStatus[] = ["present", "absent", "late", "leave"];

/** Where the register starts: what was marked, else Leave for approved leave, else Present. */
const startMark = (s: RegisterStudent): Mark =>
  s.status
    ? { status: s.status, note: s.note ?? "" }
    : s.onLeave
      ? { status: "leave", note: s.onLeave.reason?.slice(0, 120) ?? "" }
      : { status: "present", note: "" };
const startOf = (r: Register) => new Map(r.students.map((s) => [s.studentId, startMark(s)]));

function RegisterView({ sectionId }: { sectionId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("date");
  const valid = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : null;
  // without a date: today, as the school counts it (the answer says which day that is)
  const today = useApi<AttendanceToday>("/attendance/today", { date: valid ?? undefined });
  const date = valid ?? today.data?.today ?? null;
  const reg = useApi<Register>(date ? `/attendance/sections/${sectionId}/${date}` : null);
  const r = reg.data && reg.data.date === date && reg.data.section.id === sectionId ? reg.data : null;

  const [marks, setMarks] = React.useState<Map<string, Mark>>(new Map());
  const [loadedFrom, setLoadedFrom] = React.useState<Register | null>(null);
  const [q, setQ] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  if (r && r !== loadedFrom) {
    setLoadedFrom(r);
    setMarks(startOf(r));
  }

  const dirty = React.useMemo(() => {
    if (!r) return false;
    if (!r.marked) return true;
    return r.students.some((s) => {
      const m = marks.get(s.studentId);
      const start = startMark(s);
      return m && (m.status !== start.status || m.note.trim() !== start.note);
    });
  }, [r, marks]);

  React.useEffect(() => {
    if (!dirty || !r?.marked) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, r?.marked]);

  const go = (next: { date?: string; section?: string }) => {
    const d = next.date ?? date;
    const id = next.section ?? sectionId;
    router.replace(`/attendance/${id}${d ? `?date=${d}` : ""}`, { scroll: false });
  };

  const counts: Counts = React.useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, leave: 0, total: 0 };
    for (const m of marks.values()) {
      c[m.status] += 1;
      c.total += 1;
    }
    return c;
  }, [marks]);

  const set = (id: string, patch: Partial<Mark>) =>
    setMarks((prev) => {
      const next = new Map(prev);
      const cur = next.get(id) ?? { status: "present", note: "" };
      next.set(id, { ...cur, ...patch, ...(patch.status === "present" ? { note: "" } : {}) });
      return next;
    });

  const save = async () => {
    if (!r || !date) return;
    setSaving(true);
    try {
      const body = {
        marks: [...marks.entries()]
          .filter(([, m]) => m.status !== "present")
          .map(([studentId, m]) => ({ studentId, status: m.status, note: m.note.trim() || null })),
      };
      const fresh = await api.put<Register>(`/attendance/sections/${sectionId}/${date}`, body);
      reg.setData(fresh);
      const away = fresh.counts.absent + fresh.counts.late + fresh.counts.leave;
      toast.success(r.correcting ? "Correction saved" : r.marked ? "Register updated" : "Register saved", {
        description: away
          ? `${fresh.counts.present} present, ${[
              fresh.counts.absent && `${fresh.counts.absent} absent`,
              fresh.counts.late && `${fresh.counts.late} late`,
              fresh.counts.leave && `${fresh.counts.leave} on leave`,
            ]
              .filter(Boolean)
              .join(", ")}.${fresh.counts.absent && !r.correcting ? " Their parents will be told in a few minutes." : ""}`
          : "Everyone is present.",
      });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (reg.error && !r) return <ErrorState error={reg.error} onRetry={reg.reload} />;
  if (today.error && !date) return <ErrorState error={today.error} onRetry={today.reload} />;

  const sections = today.data?.sections ?? [];
  const shown = r
    ? r.students.filter(
        (s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()) || s.admissionNo.toLowerCase().includes(q.trim().toLowerCase()),
      )
    : [];
  const editable = !!r?.canEdit;

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow={
          <Link href={date ? `/attendance?date=${date}` : "/attendance"} className="hover:underline">
            Attendance
          </Link>
        }
        title={r ? `${r.section.label} register` : <Skeleton className="h-8 w-48" />}
        description={r ? `${longDay(r.date)} · ${r.section.classTeacher ? `Class teacher ${r.section.classTeacher}` : "No class teacher yet"}` : undefined}
        actions={
          r && (
            <>
              {sections.length > 1 && (
                <Select value={sectionId} onChange={(e) => go({ section: e.target.value })} aria-label="Section" className="h-9 w-28">
                  {sections.map((s) => (
                    <option key={s.section.id} value={s.section.id}>
                      {s.section.label}
                    </option>
                  ))}
                </Select>
              )}
              <DateNav date={r.date} today={r.today} onChange={(d) => go({ date: d })} />
              <Button variant="outline" className="h-9" asChild>
                <Link href={`/attendance/${sectionId}/month?month=${r.date.slice(0, 7)}`}>
                  <CalendarDays /> Month
                </Link>
              </Button>
            </>
          )
        }
      />

      {!r ? (
        <Card className="space-y-2 p-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </Card>
      ) : r.state !== "open" ? (
        <Card>
          <EmptyState
            icon={CalendarOff}
            title={r.state === "holiday" ? `Holiday: ${r.reason}` : (r.reason ?? "Closed")}
            description={
              r.state === "future"
                ? "A register is marked on the day itself."
                : r.state === "outside"
                  ? "Registers are kept for the current academic year."
                  : "There's no register to mark on this day."
            }
            action={
              r.date !== r.today && (
                <Button variant="outline" onClick={() => go({ date: r.today })}>
                  Go to today
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className={cn("space-y-4 transition-opacity", reg.loading && "opacity-60")}>
          {r.correcting ? (
            <Note tone="warning" title="You're correcting a past day">
              Each student whose mark you change is written to the audit log with the old and new mark. Parents aren&apos;t messaged about past days.
            </Note>
          ) : !editable ? (
            <Note tone="info">
              {r.date < r.today
                ? "Past days are corrected by the office: someone whose role can correct past days."
                : "Only the class teacher, or someone who marks every class, can mark this register."}
            </Note>
          ) : !r.marked ? (
            <Note tone="info" title="Everyone starts as present">
              Tap the few who are absent, late or on leave, then save. Parents of absent children are told a few minutes later, so a slip can still be fixed.
            </Note>
          ) : null}

          <Card className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {ORDER.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    <span className={cn("size-2 rounded-full", MARK[s].bar)} />
                    <span className="text-muted-foreground">{MARK[s].label}</span>
                    <span className="font-semibold tabular-nums">{counts[s]}</span>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {r.students.length > 12 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Find a student"
                      className="h-9 w-48 pl-8"
                      aria-label="Find a student"
                    />
                  </div>
                )}
                {editable && (
                  <Tooltip content="Set everyone back to present">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setMarks(new Map(r.students.map((s) => [s.studentId, s.onLeave ? startMark({ ...s, status: null }) : { status: "present", note: "" }])))
                      }
                    >
                      <RotateCcw /> All present
                    </Button>
                  </Tooltip>
                )}
              </div>
            </div>
            <CountsBar counts={counts} className="h-1 rounded-none" />
            {r.students.length === 0 ? (
              <EmptyState compact title="No students in this section" description="Students admitted into this section appear here." />
            ) : (
              <ul className="divide-y">
                {shown.map((s) => (
                  <StudentRow
                    key={s.studentId}
                    s={s}
                    mark={marks.get(s.studentId) ?? { status: "present", note: "" }}
                    editable={editable}
                    onChange={(p) => set(s.studentId, p)}
                  />
                ))}
              </ul>
            )}
          </Card>

          {r.marked && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <History className="size-3.5" />
              Marked{r.marked.by ? ` by ${r.marked.by}` : ""} at {formatTime(r.marked.at)}
              {r.marked.changedAt ? `, last changed at ${formatTime(r.marked.changedAt)}` : ""}.
            </p>
          )}

          {r.section.periodAttendance && <PeriodsCard sectionId={sectionId} date={r.date} version={r.marked ? (r.marked.changedAt ?? r.marked.at) : null} />}
        </div>
      )}

      {r && r.state === "open" && editable && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 lg:pl-68">
          <div className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-2xl border bg-card/95 p-3 pl-4 shadow-lg backdrop-blur">
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-medium">
                {counts.present + counts.late} of {counts.total} in
                {counts.absent ? <span className="text-danger"> · {counts.absent} absent</span> : null}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {!r.marked ? "Not saved yet: nobody has been marked for this day" : dirty ? "Unsaved changes" : "Saved"}
              </div>
            </div>
            <Button onClick={save} loading={saving} disabled={!dirty} variant={r.correcting ? "default" : "success"} size="lg">
              {r.correcting ? "Save correction" : r.marked ? "Save changes" : "Save register"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function StudentRow({ s, mark, editable, onChange }: { s: RegisterStudent; mark: Mark; editable: boolean; onChange: (m: Partial<Mark>) => void }) {
  const away = mark.status !== "present";
  return (
    <li className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center", away && "bg-muted/25")}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="w-7 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{s.rollNo ?? "–"}</span>
        <Avatar name={s.name} src={s.photoUrl} size={38} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{s.name}</span>
            {s.onLeave && (
              <Tooltip content={s.onLeave.reason ? `Approved leave: ${s.onLeave.reason}` : "Approved leave"}>
                <span className="shrink-0 rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">Leave approved</span>
              </Tooltip>
            )}
            {s.alerted && mark.status === "absent" && (
              <Tooltip content="The parents have been told of this absence">
                <BellRing className="size-3.5 shrink-0 text-muted-foreground" aria-label="Parents told" />
              </Tooltip>
            )}
          </div>
          <div className="text-xs text-muted-foreground">{s.admissionNo}</div>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:items-end">
        {editable ? (
          <div role="radiogroup" aria-label={`${s.name}'s mark`} className="inline-flex w-full rounded-lg border bg-card p-0.5 shadow-soft sm:w-auto">
            {ORDER.map((st) => (
              <button
                key={st}
                type="button"
                role="radio"
                aria-checked={mark.status === st}
                onClick={() => onChange({ status: st })}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium transition sm:flex-none",
                  mark.status === st ? MARK[st].solid : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {MARK[st].label}
              </button>
            ))}
          </div>
        ) : (
          <span className={cn("rounded-md px-2.5 py-1 text-xs font-medium", s.status ? MARK[s.status].chip : "bg-muted text-muted-foreground")}>
            {s.status ? MARK[s.status].label : "Not marked"}
          </span>
        )}
        {editable && away && (
          <Input
            value={mark.note}
            onChange={(e) => onChange({ note: e.target.value })}
            maxLength={120}
            placeholder={mark.status === "leave" ? "Reason (optional)" : "Note (optional)"}
            className="h-8 w-full text-[13px] sm:w-72"
            aria-label={`Note for ${s.name}`}
          />
        )}
        {!editable && s.note && <span className="text-xs text-muted-foreground">{s.note}</span>}
      </div>
    </li>
  );
}
