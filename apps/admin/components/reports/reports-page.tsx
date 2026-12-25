"use client";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarCheck2,
  ClipboardList,
  FileBarChart2,
  FileBadge,
  FileChartColumn,
  FileSpreadsheet,
  GraduationCap,
  HandCoins,
  History,
  Megaphone,
  NotebookPen,
  Percent,
  Receipt,
  ScrollText,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { ModuleKey, Permission } from "@erp/contracts";
import { Badge, Card, EmptyState, PageHeader } from "@erp/ui";
import { useSession } from "@/lib/session";

type Report = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  /** any of these opens it */
  permission: Permission[];
  module?: ModuleKey;
  /** it has an Excel download */
  excel?: boolean;
};

/** Every report the panel holds, by area; each is shown only to people who may open it and whose plan includes it. */
const AREAS: { title: string; reports: Report[] }[] = [
  {
    title: "Attendance",
    reports: [
      {
        title: "Attendance report",
        description: "The whole school's month section by section: registers marked, attendance and the students below 75%.",
        href: "/reports/attendance",
        icon: Percent,
        permission: ["attendance.view", "attendance.mark", "attendance.edit_past"],
        module: "attendance",
        excel: true,
      },
      {
        title: "Today's attendance",
        description: "Every section's register today and who is away. Open a section for its month day by day, as Excel.",
        href: "/attendance",
        icon: CalendarCheck2,
        permission: ["attendance.view", "attendance.mark", "attendance.edit_past"],
        module: "attendance",
      },
    ],
  },
  {
    title: "Exams and results",
    reports: [
      {
        title: "Class results",
        description: "Open an exam for each class's results, and how far marks entry has got.",
        href: "/exams",
        icon: FileBarChart2,
        permission: ["exams.manage", "marks.publish", "marks.verify"],
        module: "exams",
        excel: true,
      },
      {
        title: "Report cards",
        description: "A report card for every student on the school's letterhead, made when a class's results go out.",
        href: "/report-cards",
        icon: ClipboardList,
        permission: ["reportcards.view", "reportcards.publish"],
        module: "report_cards",
      },
    ],
  },
  {
    title: "Fees",
    reports: [
      {
        title: "Fee receipts",
        description: "Every receipt, at the counter and in the app.",
        href: "/fees/receipts",
        icon: Receipt,
        permission: ["fees.view", "fees.collect"],
        module: "fees",
        excel: true,
      },
      {
        title: "Fee recovery",
        description: "What fell due each month and what came in, class by class, and the families to call first.",
        href: "/fee-recovery",
        icon: HandCoins,
        permission: ["recovery.view"],
        module: "fee_recovery",
      },
      {
        title: "Dues list",
        description: "Who owes what, with reminders by app, SMS and WhatsApp.",
        href: "/fee-recovery/dues",
        icon: FileSpreadsheet,
        permission: ["recovery.view"],
        module: "fee_recovery",
        excel: true,
      },
    ],
  },
  {
    title: "Teaching",
    reports: [
      {
        title: "Syllabus pacing",
        description: "Whether every section is ahead of or behind its week-by-week plan, subject by subject.",
        href: "/syllabus",
        icon: ScrollText,
        permission: ["syllabus.view"],
        module: "syllabus",
      },
      {
        title: "Daily log and homework",
        description: "What each period covered, the periods not logged yet, and the homework set.",
        href: "/homework",
        icon: NotebookPen,
        permission: ["homework.monitor"],
        module: "homework",
      },
    ],
  },
  {
    title: "People",
    reports: [
      {
        title: "Students",
        description: "Everyone on the roll, by class and section.",
        href: "/students",
        icon: GraduationCap,
        permission: ["students.view"],
        module: "people",
        excel: true,
      },
      {
        title: "Staff",
        description: "Teachers and office staff, their roles, and the classes and subjects each one teaches this year.",
        href: "/staff",
        icon: UserRound,
        permission: ["staff.view"],
        module: "people",
        excel: true,
      },
    ],
  },
  {
    title: "Records",
    reports: [
      {
        title: "Audit log",
        description: "Every sensitive change, who made it and when, with the before and after.",
        href: "/audit",
        icon: History,
        permission: ["audit.view"],
        excel: true,
      },
      {
        title: "Certificate register",
        description: "Every certificate issued, with its number, the student, what it was for, and any cancelled.",
        href: "/certificates",
        icon: FileBadge,
        permission: ["certificates.issue"],
        module: "people",
        excel: true,
      },
      {
        title: "Notices read",
        description: "Each notice, whom it went to, and how many read it and acknowledged it.",
        href: "/notices",
        icon: Megaphone,
        permission: ["notices.send_school"],
        module: "notices",
        excel: true,
      },
      {
        title: "Staff access log",
        description: "Who opened a child's record, and when.",
        href: "/privacy/access-log",
        icon: FileChartColumn,
        permission: ["privacy.manage"],
      },
    ],
  },
];

export function ReportsPage() {
  const { me, can } = useSession();
  if (!me) return null;
  const areas = AREAS.map((a) => ({
    ...a,
    reports: a.reports.filter((r) => r.permission.some(can) && (!r.module || me.modules.includes(r.module))),
  })).filter((a) => a.reports.length > 0);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Every report the school keeps, in one place. Each opens with its figures on screen; those marked Excel download as a spreadsheet."
      />
      {areas.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileChartColumn}
            title="No reports for your role"
            description="Ask the school's admin if you need to see attendance, results or fees."
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {areas.map((a) => (
            <section key={a.title} aria-labelledby={`area-${a.title}`}>
              <h2 id={`area-${a.title}`} className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {a.title}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {a.reports.map((r) => (
                  <Link
                    key={r.href}
                    href={r.href}
                    className="group relative flex gap-4 rounded-xl border bg-card p-5 shadow-soft transition-all hover:-translate-y-0.5 hover:border-primary-ink/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
                      <r.icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{r.title}</span>
                        {r.excel && <Badge tone="success">Excel</Badge>}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{r.description}</p>
                    </div>
                    <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
