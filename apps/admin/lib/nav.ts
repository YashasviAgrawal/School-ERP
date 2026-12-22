import {
  BookOpenCheck,
  CalendarCheck2,
  CalendarDays,
  CalendarClock,
  ClipboardList,
  ClipboardPen,
  FileBadge,
  FileBarChart2,
  FileChartColumn,
  FileQuestion,
  FileSpreadsheet,
  GraduationCap,
  HandCoins,
  History,
  LayoutDashboard,
  LockKeyhole,
  Megaphone,
  MessageSquareText,
  NotebookPen,
  Percent,
  Receipt,
  School,
  ShieldCheck,
  Shapes,
  TrendingUp,
  UserCog,
  UserRound,
  UserRoundCheck,
  Users,
} from "lucide-react";
import type { ModuleKey, Permission } from "@erp/contracts";
import type { NavGroup, RoadmapItem } from "@erp/ui/shell";

/**
 * Everything the admin panel holds. Each entry names the module that builds
 * it (PLAN.md); until then its page says what it will do. `permission` and
 * `module` hide an entry from people who can't use it (the API checks every
 * call regardless); `ready` marks the pages that exist.
 */
export type PanelPage = RoadmapItem & { href: string; group: string; permission: Permission | Permission[]; planModule?: ModuleKey; ready?: boolean };

export const ROADMAP: PanelPage[] = [
  { group: "Students", title: "Students", href: "/students", icon: GraduationCap, module: 5, permission: "students.view", planModule: "people", ready: true, description: "Admissions, profiles, guardians, sibling links, bulk import from Excel and class moves." },
  { group: "Students", title: "Parents", href: "/parents", icon: Users, module: 5, permission: "guardians.view", planModule: "people", ready: true, description: "Who uses the app, their children, and a new mobile number when one changes." },
  { group: "Students", title: "Attendance", href: "/attendance", icon: CalendarCheck2, module: 7, permission: "attendance.view", planModule: "attendance", ready: true, description: "Daily registers marked from the teacher's phone, with absent alerts to parents." },
  { group: "Students", title: "Certificates", href: "/certificates", icon: FileBadge, module: 5, permission: "certificates.issue", planModule: "people", ready: true, description: "Bonafide, transfer and character certificates, numbered, as PDFs on the school's letterhead." },
  { group: "Students", title: "Year-end promotion", href: "/rollover", icon: TrendingUp, module: 5, permission: "session.rollover", planModule: "academics", ready: true, description: "Set up next year, promote, keep back or mark each student as leaving, then close the year." },
  { group: "Students", title: "Import from Excel", href: "/imports", icon: FileSpreadsheet, module: 5, permission: "students.import", planModule: "people", ready: true, description: "Students or staff from an Excel sheet: every row checked first, fixed in place, then imported in one go." },
  { group: "Staff", title: "Staff", href: "/staff", icon: UserRound, module: 5, permission: "staff.view", planModule: "people", ready: true, description: "Teachers and office staff, their roles, the classes and subjects each one teaches." },
  { group: "Staff", title: "Cover", href: "/cover", icon: UserRoundCheck, module: 7, permission: "timetable.substitute", planModule: "timetable", ready: true, description: "A teacher away for the day: their periods and register given to colleagues who are free then, who are told on their phone." },
  { group: "Academics", title: "Classes & sections", href: "/classes", icon: Shapes, module: 5, permission: "academics.manage", planModule: "academics", ready: true, description: "Academic years, classes, sections, class teachers and the year-end promotion." },
  { group: "Academics", title: "Subjects", href: "/subjects", icon: BookOpenCheck, module: 5, permission: "academics.manage", planModule: "academics", ready: true, description: "Subjects per class and who teaches them in each section." },
  { group: "Academics", title: "Timetable", href: "/timetable", icon: CalendarClock, module: 7, permission: "timetable.view", planModule: "timetable", ready: true, description: "Bell timings, the weekly timetable per section and per teacher, and holidays, with clash checks." },
  { group: "Academics", title: "Calendar", href: "/calendar", icon: CalendarDays, module: 7, permission: ["calendar.view", "calendar.manage"], ready: true, description: "The year's holidays, events, parent-teacher meetings, exams and class tests by month, with families told of what is coming." },
  { group: "Academics", title: "Syllabus & pacing", href: "/syllabus", icon: ClipboardList, module: 8, permission: "syllabus.view", planModule: "syllabus", ready: true, description: "Each class's syllabus week by week, and whether every section is ahead of or behind the plan." },
  { group: "Academics", title: "Homework & daily log", href: "/homework", icon: NotebookPen, module: 8, permission: "homework.monitor", planModule: "homework", ready: true, description: "What each period covered, the periods not logged yet, and the homework set, which parents see in the app." },
  { group: "Academics", title: "Exams & marks", href: "/exams", icon: FileBarChart2, module: 9, permission: ["exams.manage", "marks.publish", "marks.verify", "marks.enter"], planModule: "exams", ready: true, description: "Exam terms, schedules, marks entry by teachers, and grade scales." },
  { group: "Academics", title: "Class tests", href: "/exams/tests", icon: ClipboardPen, module: 9, permission: ["tests.manage", "marks.enter", "marks.verify", "marks.publish", "exams.manage"], planModule: "exams", ready: true, description: "Tests teachers set for their own sections and subjects between exams, coming up and with their marks." },
  { group: "Academics", title: "Report cards", href: "/report-cards", icon: ClipboardList, module: 9, permission: ["reportcards.view", "reportcards.publish"], planModule: "report_cards", ready: true, description: "Report cards as PDFs, published to parents in one go." },
  { group: "Academics", title: "Question papers", href: "/papers", icon: FileQuestion, module: 9, permission: "papers.manage", planModule: "papers", ready: true, description: "A question bank and the exam paper engine that builds papers to a blueprint." },
  { group: "Communication", title: "Notices", href: "/notices", icon: Megaphone, module: 6, permission: "notices.send_school", planModule: "notices", ready: true, description: "Notices to the whole school, a class or a person, by app, SMS or WhatsApp." },
  { group: "Communication", title: "Parent requests", href: "/requests", icon: MessageSquareText, module: 6, permission: "requests.handle", planModule: "requests", ready: true, description: "Leave, meetings, questions, certificates and corrections parents send from the app, with the conversation and the decision." },
  { group: "Fees", title: "Fees", href: "/fees", icon: Receipt, module: 10, permission: ["fees.view", "fees.collect"], planModule: "fees", ready: true, description: "Fee heads and plans, collection at the counter or online, receipts and concessions." },
  { group: "Fees", title: "Fee recovery", href: "/fee-recovery", icon: HandCoins, module: 10, permission: "recovery.view", planModule: "fee_recovery", ready: true, description: "Who owes what, reminders by app, SMS and WhatsApp, and follow-up notes." },
  { group: "Reports", title: "All reports", href: "/reports", icon: FileChartColumn, module: 7, permission: ["attendance.view", "exams.manage", "marks.publish", "reportcards.view", "fees.view", "recovery.view", "syllabus.view", "homework.monitor", "students.view", "staff.view", "audit.view"], ready: true, description: "Every report in one place: attendance, results, fees, pacing, the daily log and the audit log, each with its Excel download." },
  { group: "Reports", title: "Attendance report", href: "/reports/attendance", icon: Percent, module: 7, permission: "attendance.view", planModule: "attendance", ready: true, description: "The whole school's month section by section: registers marked, attendance and the students below 75%, as one spreadsheet." },
  { group: "Settings", title: "School profile", href: "/settings", icon: School, module: 5, permission: "settings.manage", ready: true, description: "Contact details, address, board, logo and colour, as letterheads and the app show them." },
  { group: "Settings", title: "Roles & permissions", href: "/roles", icon: ShieldCheck, module: 3, permission: "roles.manage", ready: true, description: "Who can do what: edit roles, pick permissions by module, assign them to staff." },
  { group: "Settings", title: "Team access", href: "/team", icon: UserCog, module: 3, permission: "roles.manage", ready: true, description: "Who can sign in to the panel, with which role, and on which devices." },
  { group: "Settings", title: "Privacy", href: "/privacy", icon: LockKeyhole, module: 3, permission: "privacy.manage", ready: true, description: "The privacy notice parents accept, families' requests for their data, and who opened a child's record." },
  { group: "Settings", title: "Audit log", href: "/audit", icon: History, module: 3, permission: "audit.view", ready: true, description: "Every sensitive change, who made it and when, with the before and after." },
];

/** The design's menu groups (Students, Staff, Academics, Communication, Reports, Settings), with Fees, its later eleventh module, before Reports. */
const groups = ["Students", "Staff", "Academics", "Communication", "Fees", "Reports", "Settings"];

export const ADMIN_NAV: NavGroup[] = [
  { label: "", items: [{ label: "Dashboard", href: "/", icon: LayoutDashboard, exact: true }] },
  ...groups.map((label) => ({
    label,
    items: ROADMAP.filter((r) => r.group === label).map((r) => ({
      label: r.title,
      href: r.href,
      icon: r.icon,
      permission: r.permission,
      module: r.planModule,
      hint: r.ready ? undefined : `Module ${r.module}`,
    })),
  })),
];

/** The page a path belongs to, for pages still to come. */
export function roadmapFor(pathname: string) {
  return ROADMAP.find((r) => !r.ready && (pathname === r.href || pathname.startsWith(r.href + "/")));
}

/** Pages still to come that this person will be able to use. */
export function upcomingFor(can: (p: Permission) => boolean, modules: readonly string[]) {
  const holds = (p: Permission | Permission[]) => (Array.isArray(p) ? p.some(can) : can(p));
  return ROADMAP.filter((r) => !r.ready && holds(r.permission) && (!r.planModule || modules.includes(r.planModule))).sort((a, b) => a.module - b.module);
}
