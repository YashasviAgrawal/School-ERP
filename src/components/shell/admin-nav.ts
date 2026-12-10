import { Award, BarChart3, ClipboardCheck, Grid3x3, HandCoins, ReceiptText, SlidersHorizontal, Wallet, BookOpen, CalendarCheck, CalendarDays, ClipboardList, Clock, DatabaseBackup, FileSpreadsheet, GraduationCap, History, Inbox, Layers, LayoutDashboard, Megaphone, NotebookPen, Repeat, Settings, ShieldCheck, Upload, UserCog, UserPlus, Users, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** visible if the person has ANY of these permissions */
  permission?: string[];
  /** visible only if the module is enabled for the school */
  module?: string;
  exact?: boolean;
};
export type NavGroup = { label: string; items: NavItem[] };

/** Left menu grouped as in the design doc: Students, Staff, Academics, Communication, Reports, Settings. */
export const ADMIN_NAV: NavGroup[] = [
  { label: "", items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true }] },
  {
    label: "Students",
    items: [
      { href: "/admin/students", label: "All students", icon: Users, permission: ["students.view"] },
      { href: "/admin/students/new", label: "Admit a student", icon: UserPlus, permission: ["students.manage"] },
      { href: "/admin/students/import", label: "Import from Excel", icon: Upload, permission: ["students.import"] },
    ],
  },
  {
    label: "Staff",
    items: [
      { href: "/admin/staff", label: "All staff", icon: UserCog, permission: ["staff.view"] },
      { href: "/admin/staff/import", label: "Import staff", icon: Upload, permission: ["staff.manage"] },
    ],
  },
  {
    label: "Academics",
    items: [
      { href: "/admin/academics/sessions", label: "Sessions", icon: History, permission: ["academics.manage"] },
      { href: "/admin/academics/classes", label: "Classes & sections", icon: Layers, permission: ["academics.manage"] },
      { href: "/admin/academics/subjects", label: "Subjects", icon: BookOpen, permission: ["academics.manage"] },
      { href: "/admin/academics/assignments", label: "Teacher assignments", icon: GraduationCap, permission: ["assignments.manage"] },
      { href: "/admin/attendance", label: "Attendance", icon: CalendarCheck, permission: ["attendance.view"], module: "attendance" },
      { href: "/admin/timetable", label: "Timetable", icon: Clock, permission: ["timetable.manage"], module: "timetable" },
      { href: "/admin/diary", label: "Diary monitor", icon: NotebookPen, permission: ["diary.monitor"], module: "diary" },
      { href: "/admin/tests", label: "Class tests", icon: ClipboardList, permission: ["marks.publish", "tests.create"], module: "tests" },
      { href: "/admin/exams", label: "Exams & date sheets", icon: FileSpreadsheet, permission: ["exams.manage"], module: "exams" },
      { href: "/admin/marks", label: "Marks & results", icon: Award, permission: ["marks.publish", "marks.verify"], module: "marks" },
      { href: "/admin/calendar", label: "Academic calendar", icon: CalendarDays, permission: ["calendar.manage", "calendar.view"], module: "calendar" },
      { href: "/admin/academics/rollover", label: "Year-end rollover", icon: Repeat, permission: ["session.rollover"] },
    ],
  },
  {
    label: "Communication",
    items: [
      { href: "/admin/announcements", label: "Announcements", icon: Megaphone, permission: ["announcements.send_school", "announcements.send_own"], module: "announcements" },
      { href: "/admin/requests", label: "Parent requests", icon: Inbox, permission: ["requests.act", "requests.configure"], module: "requests" },
    ],
  },
  {
    label: "Fees",
    items: [
      { href: "/admin/fees", label: "Fee overview", icon: Wallet, permission: ["fees.view", "fees.collect"], module: "fees", exact: true },
      { href: "/admin/fees/collect", label: "Collect fee", icon: HandCoins, permission: ["fees.collect"], module: "fees" },
      { href: "/admin/fees/dues", label: "Dues", icon: ClipboardCheck, permission: ["fees.view", "fees.collect"], module: "fees" },
      { href: "/admin/fees/receipts", label: "Receipts", icon: ReceiptText, permission: ["fees.view", "fees.collect"], module: "fees" },
      { href: "/admin/fees/structures", label: "Fee structures", icon: Grid3x3, permission: ["fees.manage", "fees.view"], module: "fees" },
      { href: "/admin/fees/setup", label: "Fee setup", icon: SlidersHorizontal, permission: ["fees.manage"], module: "fees" },
    ],
  },
  {
    label: "Reports",
    items: [
      { href: "/admin/reports/attendance", label: "Attendance reports", icon: BarChart3, permission: ["attendance.view"], module: "attendance" },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/admin/settings", label: "School settings", icon: Settings, permission: ["settings.manage"] },
      { href: "/admin/roles", label: "Roles & permissions", icon: ShieldCheck, permission: ["roles.manage"] },
      { href: "/admin/audit", label: "Audit log", icon: History, permission: ["audit.view"] },
      { href: "/admin/settings/data", label: "School data", icon: DatabaseBackup, permission: ["data.export"] },
    ],
  },
];

export function visibleNav(nav: NavGroup[], grants: string[], modules: string[]) {
  const g = new Set(grants);
  const m = new Set(modules);
  return nav
    .map((group) => ({
      ...group,
      items: group.items.filter((i) => (!i.module || m.has(i.module)) && (!i.permission || i.permission.some((p) => g.has(p)))),
    }))
    .filter((group) => group.items.length);
}
