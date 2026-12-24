"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck2, CheckCircle2, ChevronLeft, ChevronRight, Download, Percent, TriangleAlert, UserX } from "lucide-react";
import type { AttendanceReport, ReportSection } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, StatCard, Table, TBody, TD, TH, THead, TR, cn, pluralize, toast } from "@erp/ui";
import { errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { indiaDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { addMonths, monthName } from "../attendance/shared";
import { ErrorState, RequirePermission } from "../page-state";

export function AttendanceReportPage() {
  return (
    <RequirePermission permission={["attendance.view", "attendance.mark", "attendance.edit_past"]}>
      <Report />
    </RequirePermission>
  );
}

type Order = "class" | "lowest";

function Report() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = indiaDay(new Date()).slice(0, 7);
  const asked = params.get("month");
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const { data, error, loading, reload } = useApi<AttendanceReport>("/attendance/report", { month });
  const [exporting, setExporting] = React.useState(false);
  const [order, setOrder] = React.useState<Order>("class");
  const [showEmpty, setShowEmpty] = React.useState(false);
  const r = data && data.month === month ? data : null;

  const setMonth = (v: string) => router.replace(`${pathname}?month=${v}`, { scroll: false });
  const exportSheet = async () => {
    setExporting(true);
    try {
      await downloadFile(`/attendance/report/export?month=${month}`, `Attendance report ${monthName(month)}.xlsx`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  if (error && !r) return <ErrorState error={error} onRetry={reload} />;

  // sections with nobody on the roll and no register this month are tucked away
  const used = r ? r.sections.filter((s) => s.students > 0 || s.markedDays > 0) : [];
  const empty = r ? r.sections.length - used.length : 0;
  const listed = [...(showEmpty && r ? r.sections : used)];
  if (order === "lowest") listed.sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  const notMarked = r ? r.totals.registers - r.totals.marked : 0;

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link href="/reports" className="hover:underline">
            Reports
          </Link>
        }
        title={`Attendance · ${monthName(month)}`}
        description="Every section's month: the registers marked, attendance and the students below the line. Late counts as attended; leave is left out of the percentage."
        actions={
          <>
            <div className="flex items-center rounded-lg border bg-card shadow-soft">
              <Button
                variant="ghost"
                size="icon"
                className="size-9 rounded-r-none"
                onClick={() => setMonth(addMonths(month, -1))}
                aria-label="The month before"
              >
                <ChevronLeft />
              </Button>
              <span className="flex h-9 min-w-36 items-center justify-center border-x px-3 text-sm font-medium">{monthName(month)}</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-9 rounded-l-none"
                onClick={() => setMonth(addMonths(month, 1))}
                disabled={month >= now}
                aria-label="The month after"
              >
                <ChevronRight />
              </Button>
            </div>
            <Button className="h-9" onClick={exportSheet} loading={exporting} disabled={!r || !r.sections.length}>
              <Download /> Excel
            </Button>
          </>
        }
      />

      {!r ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[118px]" />
            ))}
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : r.sections.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarCheck2}
            title="No sections to show"
            description="The sections of this year that you may see appear here, once classes are set up."
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="School attendance"
              value={r.totals.percent === null ? "–" : `${r.totals.percent}%`}
              icon={Percent}
              tone="success"
              hint="Over every register marked this month"
            />
            <StatCard
              label="Registers marked"
              value={
                <span>
                  {r.totals.marked}
                  <span className="text-lg font-medium text-muted-foreground"> / {r.totals.registers}</span>
                </span>
              }
              icon={CalendarCheck2}
              tone={notMarked > 0 ? "warning" : "primary"}
              hint={notMarked > 0 ? `${pluralize(notMarked, "register")} not marked on a school day` : "Every register so far is marked"}
            />
            <StatCard
              label={`Below ${r.shortOf}%`}
              value={r.totals.short}
              icon={TriangleAlert}
              tone={r.totals.short ? "danger" : "primary"}
              hint={
                r.totals.short
                  ? r.short
                      .slice(0, 3)
                      .map((s) => s.name.split(" ")[0])
                      .join(", ") + (r.totals.short > 3 ? ` and ${r.totals.short - 3} more` : "")
                  : "Nobody is short this month"
              }
            />
            <StatCard
              label="Absences"
              value={r.totals.absent}
              icon={UserX}
              tone="primary"
              hint={`${pluralize(r.totals.late, "late mark")}, ${pluralize(r.totals.leave, "day")} on leave`}
            />
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
              <div>
                <h2 className="text-[15px] font-semibold">Sections</h2>
                <p className="text-xs text-muted-foreground">Open a section for its month day by day.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Order</span>
                <div role="group" aria-label="Order of sections" className="flex rounded-lg border bg-muted/40 p-0.5">
                  {(
                    [
                      ["class", "By class"],
                      ["lowest", "Lowest first"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={order === k}
                      onClick={() => setOrder(k)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        order === k ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Section</TH>
                  <TH>Class teacher</TH>
                  <TH className="text-right">Students</TH>
                  <TH>Registers</TH>
                  <TH>Attendance</TH>
                  <TH className="text-right">Below {r.shortOf}%</TH>
                </TR>
              </THead>
              <TBody>
                {listed.map((s) => (
                  <SectionRow key={s.section.id} s={s} month={month} shortOf={r.shortOf} />
                ))}
              </TBody>
            </Table>
            {empty > 0 && (
              <div className="border-t px-5 py-2.5">
                <button type="button" className="text-xs font-medium text-primary-ink hover:underline" onClick={() => setShowEmpty((v) => !v)}>
                  {showEmpty ? "Hide the sections with no students" : `Show ${pluralize(empty, "section")} with no students`}
                </button>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b px-5 py-3.5">
              <h2 className="text-[15px] font-semibold">Below {r.shortOf}%</h2>
              <p className="text-xs text-muted-foreground">
                Students short of the attendance most boards ask for, lowest first. Worth a word with the parents.
              </p>
            </div>
            {r.short.length === 0 ? (
              <EmptyState icon={CheckCircle2} title={`Nobody is below ${r.shortOf}%`} description="Every student marked this month is above the line." />
            ) : (
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Student</TH>
                    <TH>Section</TH>
                    <TH className="text-right">Present</TH>
                    <TH className="text-right">Absent</TH>
                    <TH className="text-right">Late</TH>
                    <TH className="text-right">Leave</TH>
                    <TH className="text-right">Attendance</TH>
                  </TR>
                </THead>
                <TBody>
                  {r.short.map((st) => (
                    <TR key={st.studentId}>
                      <TD>
                        <Link href={`/students/${st.studentId}`} className="font-medium hover:underline">
                          {st.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">{st.admissionNo}</div>
                      </TD>
                      <TD>
                        <Link href={`/attendance/${st.sectionId}/month?month=${month}`} className="hover:underline">
                          {st.section}
                        </Link>
                      </TD>
                      <TD className="text-right tabular-nums">{st.present}</TD>
                      <TD className="text-right font-medium tabular-nums text-danger">{st.absent}</TD>
                      <TD className="text-right tabular-nums">{st.late}</TD>
                      <TD className="text-right tabular-nums">{st.leave}</TD>
                      <TD className="text-right font-semibold tabular-nums text-danger">{st.percent}%</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function SectionRow({ s, month, shortOf }: { s: ReportSection; month: string; shortOf: number }) {
  const left = s.schoolDays - s.markedDays;
  const quiet = s.students === 0 && s.markedDays === 0;
  return (
    <TR className={cn(quiet && "text-muted-foreground")}>
      <TD>
        <Link href={`/attendance/${s.section.id}/month?month=${month}`} className="font-medium hover:underline">
          {s.section.label}
        </Link>
      </TD>
      <TD className={cn(!s.classTeacher && "text-muted-foreground")}>{s.classTeacher ?? "No class teacher"}</TD>
      <TD className="text-right tabular-nums">{s.students}</TD>
      <TD>
        {quiet ? (
          <span className="text-xs">–</span>
        ) : (
          <div className="flex min-w-36 items-center gap-2.5">
            <Meter value={s.schoolDays ? (s.markedDays / s.schoolDays) * 100 : 0} className={left > 0 ? "bg-warning" : "bg-primary"} />
            <span className="whitespace-nowrap text-xs tabular-nums">
              {s.markedDays} of {s.schoolDays}
            </span>
          </div>
        )}
      </TD>
      <TD>
        {s.percent === null ? (
          <span className="text-xs text-muted-foreground">{quiet ? "–" : "Not marked yet"}</span>
        ) : (
          <div className="flex min-w-36 items-center gap-2.5">
            <Meter value={s.percent} className={s.percent < shortOf ? "bg-danger" : "bg-success"} />
            <span className={cn("w-12 text-right text-sm font-semibold tabular-nums", s.percent < shortOf && "text-danger")}>{s.percent}%</span>
          </div>
        )}
      </TD>
      <TD className="text-right">
        {s.short > 0 ? <Badge tone="danger">{s.short}</Badge> : <span className="text-xs tabular-nums text-muted-foreground">0</span>}
      </TD>
    </TR>
  );
}

/** A thin bar for a share out of 100. */
function Meter({ value, className }: { value: number; className: string }) {
  return (
    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className={cn("h-full rounded-full", className)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
