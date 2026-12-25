"use client";
import * as React from "react";
import { BellRing, Clock3, History } from "lucide-react";
import { type AttendanceStatus, type Counts, type PeriodRoll, type PeriodSlot, type SectionPeriods, clock } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Skeleton,
  Tooltip,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { CountsBar, MARK, MarkChip } from "./shared";

const ORDER: AttendanceStatus[] = ["present", "absent", "late", "leave"];

/** "Period 2 · English · 8:40 am" */
const periodTitle = (p: PeriodSlot) => [`Period ${p.periodNo}`, p.subject, p.starts && clock(p.starts)].filter(Boolean).join(" · ");

/**
 * A class that takes attendance every period: the day period by period, under
 * the morning register. Each column is a period's roll; a red letter under a
 * child who was there in the morning is a missed period.
 */
export function PeriodsCard({ sectionId, date, version }: { sectionId: string; date: string; version: string | null }) {
  const day = useApi<SectionPeriods>(`/attendance/sections/${sectionId}/${date}/periods`);
  const [open, setOpen] = React.useState<number | null>(null);
  const reload = day.reload;
  // the morning register was saved: the rolls that aren't taken start from it
  const seen = React.useRef(version);
  React.useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    reload();
  }, [version, reload]);

  const d = day.data && day.data.date === date && day.data.section.id === sectionId ? day.data : null;
  if (day.error && !d) return <Note tone="warning">{errorMessage(day.error)}</Note>;
  if (!d) return <Skeleton className="h-48" />;
  if (d.state !== "open") return null;

  const taken = d.periods.filter((p) => p.taken).length;
  const missed = d.students.filter((s) => s.missed > 0).length;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-1 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Clock3 className="size-4 text-muted-foreground" /> Every period
          </h2>
          <p className="text-xs text-muted-foreground">
            {d.periods.length
              ? `${taken} of ${d.periods.length} rolls taken${missed ? ` · ${missed} missed a period after the morning register` : ""}`
              : "No lessons in the timetable for this day"}
          </p>
        </div>
      </div>
      {d.periods.length === 0 ? (
        <EmptyState compact title="No periods to take" description="Periods come from the section's timetable. Fill in its lessons for this weekday first." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="border-b bg-muted/30 text-left align-bottom">
                <th className="sticky left-0 z-10 bg-muted/30 px-4 py-2.5 font-medium">Student</th>
                <th className="px-2 py-2.5 text-center text-xs font-medium text-muted-foreground">Morning</th>
                {d.periods.map((p) => (
                  <th key={p.periodNo} className="px-2 py-2 text-center font-normal">
                    <button
                      type="button"
                      onClick={() => setOpen(p.periodNo)}
                      className="group mx-auto flex w-24 flex-col items-center gap-0.5 rounded-lg px-1.5 py-1 hover:bg-muted"
                      aria-label={`${periodTitle(p)}: ${p.taken ? "taken" : "not taken"}`}
                    >
                      <span className="text-xs font-semibold">P{p.periodNo}</span>
                      <span className="w-full truncate text-[11px] text-muted-foreground">{p.subject ?? "Lesson"}</span>
                      {p.taken ? (
                        <span className="text-[11px] font-medium text-success">Taken</span>
                      ) : p.canTake ? (
                        <span className="text-[11px] font-medium text-primary-ink group-hover:underline">Take roll</span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Not taken</span>
                      )}
                    </button>
                  </th>
                ))}
                <th className="px-3 py-2.5 text-center text-xs font-medium text-muted-foreground">Missed</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.students.map((s) => (
                <tr key={s.studentId} className={cn(s.missed > 0 && "bg-danger-soft/30")}>
                  <td className="sticky left-0 z-10 bg-card px-4 py-2">
                    <span className="mr-2 inline-block w-5 text-right text-xs tabular-nums text-muted-foreground">{s.rollNo ?? "–"}</span>
                    <span className="font-medium">{s.name}</span>
                  </td>
                  <td className="px-2 py-2 text-center">{s.morning ? <MarkChip status={s.morning} /> : <span className="text-muted-foreground">–</span>}</td>
                  {s.periods.map((st, i) => (
                    <td key={d.periods[i]!.periodNo} className="px-2 py-2 text-center">
                      {st ? (
                        <MarkChip
                          status={st}
                          className={cn(
                            st === "present" && "opacity-60",
                            st === "absent" && (s.morning === "present" || s.morning === "late") && "ring-2 ring-danger/40",
                          )}
                        />
                      ) : (
                        <span className="text-muted-foreground/60">·</span>
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-center tabular-nums">{s.missed ? <span className="font-semibold text-danger">{s.missed}</span> : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open !== null && (
        <RollDialog
          sectionId={sectionId}
          date={date}
          periodNo={open}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            reload();
          }}
        />
      )}
    </Card>
  );
}

/** One period's roll: see it, or take or correct it. */
function RollDialog({
  sectionId,
  date,
  periodNo,
  onClose,
  onSaved,
}: {
  sectionId: string;
  date: string;
  periodNo: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const roll = useApi<PeriodRoll>(`/attendance/sections/${sectionId}/${date}/periods/${periodNo}`);
  const r = roll.data && roll.data.period.periodNo === periodNo && roll.data.date === date ? roll.data : null;
  const [marks, setMarks] = React.useState<Map<string, AttendanceStatus>>(new Map());
  const [from, setFrom] = React.useState<PeriodRoll | null>(null);
  const [saving, setSaving] = React.useState(false);
  if (r && r !== from) {
    setFrom(r);
    setMarks(new Map(r.students.map((s) => [s.studentId, s.status ?? s.start])));
  }
  const editable = !!r?.period.canTake;
  const counts: Counts = React.useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, leave: 0, total: 0 };
    for (const m of marks.values()) {
      c[m] += 1;
      c.total += 1;
    }
    return c;
  }, [marks]);

  const save = async () => {
    if (!r) return;
    setSaving(true);
    try {
      const body = { marks: [...marks.entries()].filter(([, s]) => s !== "present").map(([studentId, status]) => ({ studentId, status })) };
      const fresh = await api.put<PeriodRoll>(`/attendance/sections/${sectionId}/${date}/periods/${periodNo}`, body);
      const missed = fresh.students.filter((s) => s.status === "absent" && (s.morning === "present" || s.morning === "late")).length;
      toast.success(r.correcting ? "Correction saved" : r.period.taken ? "Roll updated" : "Roll saved", {
        description:
          missed && !r.correcting ? `${missed} missed this period after the morning register. Their parents will be told in a few minutes.` : undefined,
      });
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{r ? `${r.section.label}: ${periodTitle(r.period)}` : `Period ${periodNo}`}</DialogTitle>
          <DialogDescription>
            {r
              ? [r.period.teacher && `Teacher ${r.period.teacher}`, r.period.cover && `covered today by ${r.period.cover}`].filter(Boolean).join(", ") ||
                "No teacher in the timetable"
              : "Loading the roll"}
          </DialogDescription>
        </DialogHeader>
        {roll.error && !r ? (
          <Note tone="warning">{errorMessage(roll.error)}</Note>
        ) : !r ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {r.correcting ? (
              <Note tone="warning" title="You're correcting a past day">
                The change is written to the audit log. Parents aren&apos;t messaged about past days.
              </Note>
            ) : !editable ? (
              <Note tone="info">
                {r.date < r.today
                  ? "Past days are corrected by someone whose role can correct past days."
                  : "Only the teacher taking this period today, or someone who marks every class, can take this roll."}
              </Note>
            ) : !r.period.taken ? (
              <Note tone="info" title="The roll starts from the morning register">
                {r.registerMarked
                  ? "Children absent or on leave this morning start the same; everyone else starts as present."
                  : "The morning register isn't marked yet, so everyone starts as present."}
              </Note>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {ORDER.map((s) => (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <span className={cn("size-2 rounded-full", MARK[s].bar)} />
                  <span className="text-muted-foreground">{MARK[s].label}</span>
                  <span className="font-semibold tabular-nums">{counts[s]}</span>
                </span>
              ))}
            </div>
            <CountsBar counts={counts} />
            <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-xl border">
              {r.students.map((s) => {
                const mark = marks.get(s.studentId) ?? "present";
                return (
                  <li key={s.studentId} className={cn("flex items-center gap-3 px-3 py-2", mark !== "present" && "bg-muted/25")}>
                    <Avatar name={s.name} src={s.photoUrl} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{s.name}</span>
                        {s.alerted && mark === "absent" && (
                          <Tooltip content="The parents have been told of this missed period">
                            <BellRing className="size-3.5 shrink-0 text-muted-foreground" aria-label="Parents told" />
                          </Tooltip>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">Morning: {s.morning ? MARK[s.morning].label.toLowerCase() : "not marked"}</div>
                    </div>
                    {editable ? (
                      <div role="radiogroup" aria-label={`${s.name}'s mark`} className="inline-flex rounded-lg border bg-card p-0.5 shadow-soft">
                        {ORDER.map((st) => (
                          <button
                            key={st}
                            type="button"
                            role="radio"
                            aria-checked={mark === st}
                            aria-label={MARK[st].label}
                            onClick={() => setMarks((m) => new Map(m).set(s.studentId, st))}
                            className={cn(
                              "rounded-md px-2.5 py-1 text-xs font-medium transition",
                              mark === st ? MARK[st].solid : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            {MARK[st].letter}
                          </button>
                        ))}
                      </div>
                    ) : s.status ? (
                      <MarkChip status={s.status} />
                    ) : (
                      <Badge>Not taken</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
            {r.period.taken && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <History className="size-3.5" />
                Taken{r.period.taken.by ? ` by ${r.period.taken.by}` : ""} at {formatTime(r.period.taken.at)}
                {r.period.taken.changedAt ? `, last changed at ${formatTime(r.period.taken.changedAt)}` : ""}.
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {editable ? "Cancel" : "Close"}
          </Button>
          {editable && (
            <Button onClick={save} loading={saving} variant={r?.correcting ? "default" : "success"}>
              {r?.correcting ? "Save correction" : r?.period.taken ? "Save changes" : "Save roll"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
