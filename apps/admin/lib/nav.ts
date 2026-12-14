import {
  BookOpenCheck,
  CalendarCheck2,
  CalendarClock,
  ClipboardList,
  FileBarChart2,
  FileQuestion,
  GraduationCap,
  HandCoins,
  History,
  LayoutDashboard,
  Megaphone,
  NotebookPen,
  Receipt,
  School,
  ShieldCheck,
  Shapes,
  UserRound,
  Users,
} from "lucide-react";
import type { NavGroup, RoadmapItem } from "@erp/ui/shell";

/**
 * Everything the admin panel will hold. Each entry names the module that
 * builds it (PLAN.md); until then its page says what it will do.
 */
export const ROADMAP: (RoadmapItem & { href: string; group: string; permission?: string })[] = [
  { group: "People", title: "Students", href: "/students", icon: GraduationCap, module: 5, description: "Admissions, profiles, guardians, sibling links, bulk import from Excel and class moves." },
  { group: "People", title: "Staff", href: "/staff", icon: UserRound, module: 5, description: "Teachers and office staff, their roles, the classes and subjects each one teaches." },
  { group: "People", title: "Parents", href: "/parents", icon: Users, module: 5, description: "Guardians and their app access, one phone number across all their children." },
  { group: "Academics", title: "Classes & sections", href: "/classes", icon: Shapes, module: 5, description: "Academic years, classes, sections, class teachers and the year-end promotion." },
  { group: "Academics", title: "Subjects", href: "/subjects", icon: BookOpenCheck, module: 5, description: "Subjects per class and who teaches them in each section." },
  { group: "Academics", title: "Timetable", href: "/timetable", icon: CalendarClock, module: 7, description: "Periods and the weekly timetable per section, with clash checks and substitutions." },
  { group: "Academics", title: "Syllabus & pacing", href: "/syllabus", icon: ClipboardList, module: 8, description: "Chapters by month, and whether each class is ahead of or behind the plan." },
  { group: "Daily", title: "Attendance", href: "/attendance", icon: CalendarCheck2, module: 7, description: "Daily registers marked from the teacher's phone, with absent alerts to parents." },
  { group: "Daily", title: "Homework & daily log", href: "/homework", icon: NotebookPen, module: 8, description: "What each class covered today and the homework set, visible to parents." },
  { group: "Daily", title: "Notices", href: "/notices", icon: Megaphone, module: 6, description: "Notices to the whole school, a class or a person, by app, SMS or WhatsApp." },
  { group: "Exams", title: "Exams & marks", href: "/exams", icon: FileBarChart2, module: 9, description: "Exam terms, schedules, marks entry by teachers, and grade scales." },
  { group: "Exams", title: "Report cards", href: "/report-cards", icon: ClipboardList, module: 9, description: "Report cards as PDFs, published to parents in one go." },
  { group: "Exams", title: "Question papers", href: "/papers", icon: FileQuestion, module: 9, description: "A question bank and the exam paper engine that builds papers to a blueprint." },
  { group: "Fees", title: "Fees", href: "/fees", icon: Receipt, module: 10, description: "Fee heads and plans, collection at the counter or online, receipts and concessions." },
  { group: "Fees", title: "Fee recovery", href: "/fee-recovery", icon: HandCoins, module: 10, description: "Who owes what, reminders by app, SMS and WhatsApp, and follow-up notes." },
  { group: "Settings", title: "Roles & permissions", href: "/roles", icon: ShieldCheck, module: 3, description: "Who can do what: edit roles, pick permissions by module, assign them to staff." },
  { group: "Settings", title: "Audit log", href: "/audit", icon: History, module: 3, description: "Every sensitive change, who made it and when, with the before and after." },
  { group: "Settings", title: "School profile", href: "/settings", icon: School, module: 5, description: "Name, address, logo, colours, academic year and contact details." },
];

const groups = ["People", "Academics", "Daily", "Exams", "Fees", "Settings"];

export const ADMIN_NAV: NavGroup[] = [
  { label: "", items: [{ label: "Dashboard", href: "/", icon: LayoutDashboard, exact: true }] },
  ...groups.map((label) => ({
    label,
    items: ROADMAP.filter((r) => r.group === label).map((r) => ({ label: r.title, href: r.href, icon: r.icon, hint: `Module ${r.module}` })),
  })),
];

export function roadmapFor(pathname: string) {
  return ROADMAP.find((r) => pathname === r.href || pathname.startsWith(r.href + "/"));
}
