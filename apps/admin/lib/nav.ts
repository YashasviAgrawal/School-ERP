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
  Send,
  Settings,
  Settings2,
  ShieldCheck,
  Shapes,
  BellRing,
  Bell,
  Tags,
  TrendingUp,
  UserCog,
  UserPlus,
  UserRound,
  UserRoundCheck,
  UserRoundPlus,
  Users,
  Wallet,
} from "lucide-react";
import type { Permission } from "@erp/contracts";
import type { NavArea } from "@erp/ui/shell";

type Perm = Permission | Permission[];
type Item = { label: string; href: string; icon: NavArea["icon"]; permission: Perm; module?: string; hint?: string };

const EXAMS: Permission[] = ["exams.manage", "marks.publish", "marks.verify", "marks.enter"];

/**
 * The admin panel's menu: ten plain words, the way a principal or an office
 * clerk thinks of the school. An area with pages of its own opens its own
 * menu in place of the main one (docs/simple-panel.md); every page lives in
 * one area only. `permission` and `module` hide what a person can't use (the
 * API checks every call regardless); an area with nothing left disappears.
 */
export const ADMIN_AREAS: NavArea[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, href: "/", exact: true },
  {
    key: "students",
    label: "Students",
    icon: GraduationCap,
    description: "Admissions, parents, certificates and the year-end move.",
    items: [
      item("All students", "/students", GraduationCap, "students.view", "people"),
      item("Add a student", "/students/new", UserPlus, "students.manage", "people"),
      item("Parents", "/parents", Users, "guardians.view", "people"),
      item("Certificates", "/certificates", FileBadge, "certificates.issue", "people"),
      item("Promote to next year", "/rollover", TrendingUp, "session.rollover", "academics"),
      item("Import from Excel", "/imports", FileSpreadsheet, "students.import", "people"),
    ],
  },
  {
    key: "teachers",
    label: "Teachers",
    icon: UserRound,
    description: "Your staff, the classes they teach, timetables and cover.",
    items: [
      item("All teachers and staff", "/staff", UserRound, "staff.view", "people"),
      item("Add a teacher", "/staff/new", UserRoundPlus, "staff.manage", "people"),
      item("Classes and class teachers", "/classes", Shapes, "academics.manage", "academics"),
      item("Subjects and who teaches them", "/subjects", BookOpenCheck, "academics.manage", "academics"),
      item("Timetable", "/timetable", CalendarClock, "timetable.view", "timetable"),
      item("Teachers' timetables", "/timetable/teachers", CalendarDays, "timetable.view", "timetable"),
      item("Cover for an absent teacher", "/cover", UserRoundCheck, "timetable.substitute", "timetable"),
    ],
  },
  {
    key: "attendance",
    label: "Attendance",
    icon: CalendarCheck2,
    description: "Today's registers, and each month for the whole school.",
    items: [
      item("Today", "/attendance", CalendarCheck2, "attendance.view", "attendance"),
      item("Attendance report", "/reports/attendance", Percent, "attendance.view", "attendance"),
    ],
  },
  {
    key: "exams",
    label: "Exams",
    icon: FileBarChart2,
    description: "Exams, marks, results, report cards and question papers.",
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
    key: "fees",
    label: "Fees",
    icon: Wallet,
    description: "Take fees, receipts, who owes, and how fees are set up.",
    items: [
      item("Collect fees", "/fees", HandCoins, ["fees.view", "fees.collect"], "fees"),
      item("Receipts", "/fees/receipts", Receipt, "fees.view", "fees"),
      item("Who owes", "/fee-recovery/dues", ReceiptText, ["recovery.view", "fees.view"], "fee_recovery"),
      item("Fee overview", "/fee-recovery", TrendingUp, "recovery.view", "fee_recovery"),
      item("Fee types and concessions", "/fees/heads", Tags, ["fees.view", "fees.manage"], "fees"),
      item("Fees by class", "/fees/plans", Shapes, ["fees.view", "fees.manage"], "fees"),
      item("Fee settings", "/fees/settings", Settings2, "fees.manage", "fees"),
    ],
  },
  {
    key: "homework",
    label: "Homework",
    icon: NotebookPen,
    description: "The class diary, what each period covered, and the syllabus.",
    items: [
      item("Diary", "/homework/diary", NotebookPen, "homework.monitor", "homework"),
      item("Daily log", "/homework", ClipboardList, "homework.monitor", "homework"),
      item("Set by teachers", "/homework/assigned", ClipboardPen, "homework.monitor", "homework"),
      item("Syllabus and pacing", "/syllabus", BookOpenCheck, "syllabus.view", "syllabus"),
    ],
  },
  {
    key: "announcements",
    label: "Announcements",
    icon: Megaphone,
    description: "Notices to families, their requests, and the school calendar.",
    items: [
      item("Announcements", "/notices", Megaphone, "notices.send_school", "notices"),
      item("Send an announcement", "/notices/new", Send, "notices.send_school", "notices"),
      item("Parent requests", "/requests", MessageSquareText, "requests.handle", "requests"),
      item("School calendar", "/calendar", CalendarDays, ["calendar.view", "calendar.manage"]),
      item("How families are told", "/notices/settings", BellRing, ["settings.manage", "notices.send_school"], "notices"),
    ],
  },
  {
    key: "reports",
    label: "Reports",
    icon: FileChartColumn,
    href: "/reports",
    permission: [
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
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    description: "The school's details, timings, holidays and who can do what.",
    items: [
      item("School profile", "/settings", School, "settings.manage"),
      item("Bell timings", "/timetable/bells", Bell, ["timetable.view", "timetable.manage"], "timetable"),
      item("Holidays", "/timetable/holidays", CalendarOff, ["timetable.view", "timetable.manage"], "timetable"),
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
