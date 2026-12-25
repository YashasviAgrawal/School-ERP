"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck2, ChevronLeft, ChevronRight, ClipboardList, Download, Percent, TriangleAlert } from "lucide-react";
import { DAY_SHORT, type SectionMonth, dayOfWeek } from "@erp/contracts";
import { Button, Card, EmptyState, PageHeader, Skeleton, StatCard, Tooltip, cn, pluralize, toast } from "@erp/ui";
import { errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { indiaDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { LETTER_STATUS, MARK, SHORT_OF, addMonths, longDay, monthName } from "./shared";

export function MonthPage({ sectionId }: { sectionId: string }) {
  return (
    <RequirePermission permission={["attendance.view", "attendance.mark", "attendance.edit_past"]}>
      <Month sectionId={sectionId} />
    </RequirePermission>
  );
}

function Month({ sectionId }: { sectionId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = indiaDay(new Date()).slice(0, 7);
  const asked = params.get("month");
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const { data, error, loading, reload } = useApi<SectionMonth>(`/attendance/sections/${sectionId}/month`, { month });
  const [exporting, setExporting] = React.useState(false);
  const m = data && data.section.id === sectionId ? data : null;

  const setMonth = (v: string) => router.replace(`${pathname}?month=${v}`, { scroll: false });
  const exportSheet = async () => {
    if (!m) return;
    setExporting(true);
    try {
      await downloadFile(`/attendance/sections/${sectionId}/month/export?month=${month}`, `Attendance ${m.section.label} ${monthName(month)}.xlsx`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  if (error && !m) return <ErrorState error={error} onRetry={reload} />;
  const short = m ? m.students.filter((s) => s.percent !== null && s.percent < SHORT_OF) : [];

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link href="/attendance" className="hover:underline">
            Attendance
          </Link>
        }
        title={m ? `${m.section.label} · ${monthName(month)}` : <Skeleton className="h-8 w-60" />}
        description={
          m
            ? `${m.markedDays} of ${pluralize(m.schoolDays, "school day")} marked so far. Late counts as attended; leave is left out of the percentage.`
            : undefined
        }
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
            <Button variant="outline" className="h-9" asChild>
              <Link href={`/attendance/${sectionId}`}>
                <ClipboardList /> Today&apos;s register
              </Link>
            </Button>
            <Button className="h-9" onClick={exportSheet} loading={exporting} disabled={!m || !m.students.length}>
              <Download /> Excel
            </Button>
          </>
        }
      />

      {!m ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[118px]" />
            ))}
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Class attendance"
              value={m.percent === null ? "–" : `${m.percent}%`}
              icon={Percent}
              tone="success"
              hint="Over the marked school days"
            />
            <StatCard
              label="Registers marked"
              value={
                <span>
                  {m.markedDays}
                  <span className="text-lg font-medium text-muted-foreground"> / {m.schoolDays}</span>
                </span>
              }
              icon={CalendarCheck2}
              hint={
                m.schoolDays > m.markedDays ? `${pluralize(m.schoolDays - m.markedDays, "school day")} with no register` : "Every school day so far is marked"
              }
            />
            <StatCard
              label={`Below ${SHORT_OF}%`}
              value={short.length}
              icon={TriangleAlert}
              tone={short.length ? "danger" : "primary"}
              hint={
                short.length
                  ? short
                      .slice(0, 3)
                      .map((s) => s.name.split(" ")[0])
                      .join(", ") + (short.length > 3 ? ` and ${short.length - 3} more` : "")
                  : "Nobody is short this month"
              }
            />
          </div>

          {m.students.length === 0 ? (
            <Card>
              <EmptyState icon={ClipboardList} title="No students in this section" description="Students admitted into this section appear here." />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="bg-muted/40">
                      <th className="sticky left-0 z-10 border-b bg-muted px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Student
                      </th>
                      {m.days.map((d) => {
                        const n = Number(d.date.slice(8));
                        const closed = d.state === "holiday" || d.state === "off";
                        return (
                          <th
                            key={d.date}
                            className={cn("min-w-8 border-b px-0.5 py-2 text-center text-[11px] font-medium text-muted-foreground", closed && "bg-muted/70")}
                          >
                            <Tooltip content={`${longDay(d.date)}${d.reason ? ` · ${d.reason}` : d.state === "open" && !d.marked ? " · not marked" : ""}`}>
                              <span className="flex flex-col items-center leading-tight">
                                <span className={cn("tabular-nums", d.date === indiaDay(new Date()) && "rounded bg-primary px-1 text-primary-foreground")}>
                                  {n}
                                </span>
                                <span className="text-[10px] opacity-70">{DAY_SHORT[dayOfWeek(d.date) - 1]!.slice(0, 2)}</span>
                              </span>
                            </Tooltip>
                          </th>
                        );
                      })}
                      {(["P", "A", "L", "LV", "%"] as const).map((h) => (
                        <th key={h} className="border-b border-l px-2 py-2 text-center text-xs font-medium text-muted-foreground first-of-type:border-l">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {m.students.map((s) => (
                      <tr key={s.studentId} className="group">
                        <td className="sticky left-0 z-10 border-b bg-card px-4 py-2 group-hover:bg-muted">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{s.rollNo ?? ""}</span>
                            <span className="font-medium">{s.name}</span>
                          </div>
                        </td>
                        {m.days.map((d, i) => {
                          const x = s.marks[i] ?? "";
                          const st = LETTER_STATUS[x];
                          const closed = d.state === "holiday" || d.state === "off";
                          return (
                            <td key={d.date} className={cn("border-b px-0.5 py-2 text-center group-hover:bg-muted/40", closed && "bg-muted/50")}>
                              {st === "present" ? (
                                <span className="mx-auto block size-1.5 rounded-full bg-success" aria-label="Present" />
                              ) : st ? (
                                <span
                                  className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded px-0.5 text-[10px] font-semibold", MARK[st].chip)}
                                >
                                  {x}
                                </span>
                              ) : d.state === "holiday" ? (
                                <span className="text-[10px] font-medium text-muted-foreground/70">H</span>
                              ) : null}
                            </td>
                          );
                        })}
                        <td className="border-b border-l px-2 py-2 text-center tabular-nums">{s.present + s.late}</td>
                        <td className={cn("border-b border-l px-2 py-2 text-center tabular-nums", s.absent && "font-medium text-danger")}>{s.absent}</td>
                        <td className="border-b border-l px-2 py-2 text-center tabular-nums">{s.late}</td>
                        <td className="border-b border-l px-2 py-2 text-center tabular-nums">{s.leave}</td>
                        <td
                          className={cn(
                            "border-b border-l px-2 py-2 text-center font-semibold tabular-nums",
                            s.percent !== null && s.percent < SHORT_OF ? "text-danger" : "text-foreground",
                          )}
                        >
                          {s.percent === null ? "–" : s.percent}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-success" /> Present
                </span>
                {(["absent", "late", "leave"] as const).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <span className={cn("inline-flex h-4 min-w-4 items-center justify-center rounded px-0.5 text-[9px] font-semibold", MARK[k].chip)}>
                      {MARK[k].letter}
                    </span>
                    {MARK[k].label}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-4 rounded-sm bg-muted" /> Holiday or not a school day
                </span>
                <span className="sm:ml-auto">P counts late as attended. Below {SHORT_OF}% is shown in red.</span>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
