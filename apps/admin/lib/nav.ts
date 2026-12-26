import {
  BookOpenCheck,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  ClipboardList,
  ClipboardPen,
  FileBadge,
  FileBarChart2,
  LayoutGrid,
  FileChartColumn,
  FileQuestion,
  FileSpreadsheet,
  GraduationCap,
  HandCoins,
  History,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  Megaphone,
  MessageSquareText,
  NotebookPen,
  Percent,
  Receipt,
  ReceiptText,
  School,
  Settings,
  Settings2,
  ShieldCheck,
  Shapes,
  BellRing,
  Bell,
  Tags,
  TrendingUp,
  UserCog,
  UserRound,
  UserRoundCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { Permission } from "@erp/contracts";
import type { NavArea } from "@erp/ui/shell";

type Perm = Permission | Permission[];
type Item = { label: string; href: string; icon: NavArea["icon"]; permission: Perm; module?: string; hint?: string };

const EXAMS: Permission[] = ["exams.manage", "marks.publish", "marks.verify", "marks.enter"];

/**
 * The admin panel's menu: one flat list in the order of a school's day
 * (docs/simple-panel.md). Choosing an area opens its first page; the area's
 * other pages are the tabs at the top of the page, so the menu itself never
 * changes. Every page lives in one area only; pages that add something (a
 * student, a teacher, an announcement) are the main button on their list.
 * `permission` and `module` hide what a person can't use (the API checks
 * every call regardless); an area with nothing left disappears.
 */
export const ADMIN_AREAS: NavArea[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    items: [
      { label: "Today", href: "/", icon: LayoutDashboard, exact: true },
      item("Reports", "/reports", FileChartColumn, [
        "attendance.view",
        "exams.manage",
        "marks.publish",
        "reportcards.view",
        "fees.view",
        "recovery.view",
        "syllabus.view",
        "homework.monitor",
        "students.view",
        "staff.view",
        "audit.view",
      ]),
    ],
  },
  {
    key: "students",
    label: "Students",
    icon: GraduationCap,
    items: [
      item("All students", "/students", GraduationCap, ["students.view", "students.manage"], "people"),
      item("Parents", "/parents", Users, "guardians.view", "people"),
      item("Certificates", "/certificates", FileBadge, "certificates.issue", "people"),
      item("Promote to next year", "/rollover", TrendingUp, "session.rollover", "academics"),
      item("Import from Excel", "/imports", FileSpreadsheet, "students.import", "people"),
    ],
  },
  {
    key: "attendance",
    label: "Attendance",
    icon: CalendarCheck2,
    items: [
      item("Today", "/attendance", CalendarCheck2, "attendance.view", "attendance"),
      item("Monthly report", "/reports/attendance", Percent, "attendance.view", "attendance"),
    ],
  },
  {
    key: "fees",
    label: "Fees",
    icon: Wallet,
    items: [
      item("Collect fees", "/fees", HandCoins, ["fees.view", "fees.collect"], "fees"),
      item("Receipts", "/fees/receipts", Receipt, "fees.view", "fees"),
      item("Who owes", "/fee-recovery/dues", ReceiptText, ["recovery.view", "fees.view"], "fee_recovery"),
      item("Overview", "/fee-recovery", TrendingUp, "recovery.view", "fee_recovery"),
      item("Fee types", "/fees/heads", Tags, ["fees.view", "fees.manage"], "fees"),
      item("Fees by class", "/fees/plans", Shapes, ["fees.view", "fees.manage"], "fees"),
      item("Fee settings", "/fees/settings", Settings2, "fees.manage", "fees"),
    ],
  },
  {
    key: "exams",
    label: "Exams and results",
    icon: FileBarChart2,
    items: [
      item("Exams by class", "/exams", LayoutGrid, EXAMS, "exams"),
      item("All exams", "/exams/all", FileBarChart2, EXAMS, "exams"),
      item("Class tests", "/exams/tests", ClipboardPen, ["tests.manage", ...EXAMS], "exams"),
      item("Report cards", "/report-cards", ClipboardList, ["reportcards.view", "reportcards.publish"], "report_cards"),
      item("Question papers", "/papers", FileQuestion, "papers.manage", "papers"),
      item("Grading scale", "/exams/grading", ListChecks, "exams.manage", "exams"),
    ],
  },
  {
    key: "timetable",
    label: "Timetable",
    icon: CalendarClock,
    items: [
      item("Class timetable", "/timetable", CalendarClock, "timetable.view", "timetable"),
      item("Teachers' timetables", "/timetable/teachers", CalendarDays, "timetable.view", "timetable"),
      item("Cover for absent teachers", "/cover", UserRoundCheck, "timetable.substitute", "timetable"),
      item("School calendar", "/calendar", CalendarDays, ["calendar.view", "calendar.manage"]),
      item("Holidays", "/timetable/holidays", CalendarOff, ["timetable.view", "timetable.manage"], "timetable"),
      item("Bell timings", "/timetable/bells", Bell, ["timetable.view", "timetable.manage"], "timetable"),
    ],
  },
  {
    key: "homework",
    label: "Homework",
    icon: NotebookPen,
    items: [
      item("Diary", "/homework/diary", NotebookPen, "homework.monitor", "homework"),
      item("Daily log", "/homework", ClipboardList, "homework.monitor", "homework"),
      item("Syllabus and pacing", "/syllabus", BookOpenCheck, "syllabus.view", "syllabus"),
    ],
  },
  {
    key: "notices",
    label: "Notices",
    icon: Megaphone,
    items: [
      item("Announcements", "/notices", Megaphone, "notices.send_school", "notices"),
      item("Parent requests", "/requests", MessageSquareText, "requests.handle", "requests"),
      item("How families are told", "/notices/settings", BellRing, ["settings.manage", "notices.send_school"], "notices"),
    ],
  },
  {
    key: "staff",
    label: "Staff",
    icon: UserRound,
    items: [
      item("All staff", "/staff", UserRound, ["staff.view", "staff.manage"], "people"),
      item("Classes and class teachers", "/classes", Shapes, "academics.manage", "academics"),
      item("Subjects", "/subjects", BookOpenCheck, "academics.manage", "academics"),
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    items: [
      item("School profile", "/settings", School, "settings.manage"),
      item("Roles and permissions", "/roles", ShieldCheck, "roles.manage"),
      item("Team access", "/team", UserCog, "roles.manage"),
      item("Privacy", "/privacy", LockKeyhole, "privacy.manage"),
      item("Audit log", "/audit", History, "audit.view"),
    ],
  },
];

function item(label: string, href: string, icon: Item["icon"], permission: Perm, module?: string): Item {
  return { label, href, icon, permission, module };
}
