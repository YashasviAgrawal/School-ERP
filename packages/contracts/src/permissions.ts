import { z } from "zod";
import type { ModuleKey } from "./modules";

/**
 * Every permission in the product, grouped the way the role editor shows
 * them. A permission belongs to a plan module, or to "core" (always on).
 * When a school's plan doesn't include the module, the permission is off
 * for everyone in that school and the role editor shows it as "Not in your
 * plan".
 *
 * `assignable` permissions can be granted for "own classes only": a teacher
 * then sees only the sections and subjects assigned to them (the service
 * layer applies this; Module 5 adds the assignments).
 */
export type PermissionGroup = {
  key: string;
  module: ModuleKey | "core";
  name: string;
  description: string;
  permissions: { key: string; label: string; description?: string; assignable?: boolean }[];
};

export const PERMISSION_GROUPS = [
  {
    key: "school",
    module: "core",
    name: "School and access",
    description: "School profile, roles and who can do what, the audit log and privacy requests.",
    permissions: [
      { key: "settings.manage", label: "Change school settings", description: "School profile, logo, colours and academic year." },
      { key: "roles.manage", label: "Manage roles and team access", description: "Create roles, choose their permissions and give people roles." },
      { key: "audit.view", label: "See the audit log", description: "Who changed what, and when, with the before and after." },
      { key: "privacy.manage", label: "Handle privacy requests", description: "Families' requests for a copy of their data, a correction or deletion, and who opened a child's record." },
    ],
  },
  {
    key: "calendar",
    module: "core",
    name: "Academic calendar",
    description: "The year's holidays, events, parent-teacher meetings, exam papers and class tests in one calendar.",
    permissions: [
      {
        key: "calendar.view",
        label: "See the school calendar",
        description: "Own classes only: the school's events and holidays, and the exams and tests of someone's own sections. Everyone: every class.",
        assignable: true,
      },
      { key: "calendar.manage", label: "Add events and parent-teacher meetings", description: "Families can be told when one is added, moved or called off." },
    ],
  },
  {
    key: "people",
    module: "people",
    name: "Students, staff and parents",
    description: "Admissions, profiles, Excel import and guardians.",
    permissions: [
      { key: "students.view", label: "See students and their profiles", assignable: true },
      { key: "students.manage", label: "Admit and edit students" },
      { key: "students.import", label: "Import students from Excel" },
      { key: "guardians.view", label: "See parents' phone numbers", assignable: true },
      { key: "staff.view", label: "See staff" },
      { key: "staff.manage", label: "Add and edit staff" },
      { key: "certificates.issue", label: "Issue certificates", description: "Bonafide, transfer and character certificates, numbered and kept as issued." },
    ],
  },
  {
    key: "academics",
    module: "academics",
    name: "Classes and subjects",
    description: "Academic years, classes, sections, subjects and who teaches what.",
    permissions: [
      { key: "academics.manage", label: "Set up classes, sections and subjects" },
      { key: "assignments.manage", label: "Assign class and subject teachers" },
      { key: "session.rollover", label: "Close the year and promote students" },
    ],
  },
  {
    key: "attendance",
    module: "attendance",
    name: "Attendance",
    description: "Daily registers and absence alerts to parents.",
    permissions: [
      { key: "attendance.mark", label: "Mark attendance", assignable: true },
      { key: "attendance.view", label: "See attendance and reports", assignable: true },
      { key: "attendance.edit_past", label: "Correct past days", description: "Every correction is in the audit log." },
    ],
  },
  {
    key: "timetable",
    module: "timetable",
    name: "Timetable",
    description: "Periods, the weekly timetable, holidays and substitute teachers.",
    permissions: [
      { key: "timetable.view", label: "See timetables" },
      { key: "timetable.manage", label: "Build the timetable and the holiday list" },
      {
        key: "timetable.substitute",
        label: "Arrange substitute teachers",
        description: "Mark a teacher away for a day and give their periods, and their class's register, to free colleagues.",
      },
    ],
  },
  {
    key: "syllabus",
    module: "syllabus",
    name: "Syllabus and pacing",
    description: "Chapters week by week and whether each section is on track.",
    permissions: [
      { key: "syllabus.view", label: "See syllabus progress", assignable: true },
      { key: "syllabus.manage", label: "Plan the syllabus" },
    ],
  },
  {
    key: "homework",
    module: "homework",
    name: "Daily log and homework",
    description: "What each class covered today and the homework set.",
    permissions: [
      { key: "homework.post", label: "Write the daily log and set homework", assignable: true },
      { key: "homework.monitor", label: "Review every class's daily log" },
    ],
  },
  {
    key: "notices",
    module: "notices",
    name: "Notices",
    description: "Notices to the school, a class or one family.",
    permissions: [
      { key: "notices.send_school", label: "Send notices to anyone in the school" },
      { key: "notices.send_own", label: "Send notices to own classes", assignable: true },
    ],
  },
  {
    key: "requests",
    module: "requests",
    name: "Parent requests",
    description: "Leave applications, meetings, questions, certificates and profile corrections parents raise from the app.",
    permissions: [
      {
        key: "requests.handle",
        label: "Act on parents' requests",
        description: "Own classes only: the requests for the sections someone is class teacher of. Everyone: every request, the office's included.",
        assignable: true,
      },
    ],
  },
  {
    key: "exams",
    module: "exams",
    name: "Exams and marks",
    description: "Exam terms, schedules and marks entry.",
    permissions: [
      { key: "exams.manage", label: "Set up exams and schedules" },
      {
        key: "tests.manage",
        label: "Set class tests",
        description: "Own classes only: the subjects someone teaches, and any subject of the sections they are class teacher of. Everyone: any section.",
        assignable: true,
      },
      { key: "marks.enter", label: "Enter marks", assignable: true },
      { key: "marks.verify", label: "Check marks before they are published", assignable: true },
      { key: "marks.publish", label: "Publish results to parents" },
      { key: "marks.edit_published", label: "Change marks after publishing", description: "Every change is in the audit log." },
    ],
  },
  {
    key: "report_cards",
    module: "report_cards",
    name: "Report cards",
    description: "Report cards as PDFs.",
    permissions: [
      { key: "reportcards.view", label: "See report cards", assignable: true },
      { key: "reportcards.publish", label: "Make and publish report cards" },
    ],
  },
  {
    key: "papers",
    module: "papers",
    name: "Question bank and papers",
    description: "Questions by chapter and papers built to a blueprint.",
    permissions: [{ key: "papers.manage", label: "Write questions and build papers", assignable: true }],
  },
  {
    key: "fees",
    module: "fees",
    name: "Fees",
    description: "Fee heads and plans, collection and receipts.",
    permissions: [
      { key: "fees.view", label: "See fees, dues and receipts" },
      { key: "fees.collect", label: "Collect fees and give receipts" },
      { key: "fees.manage", label: "Set fee heads, plans and online payment" },
      { key: "fees.waive", label: "Give concessions and waive late fines", description: "Every waiver is in the audit log." },
      { key: "fees.cancel", label: "Cancel a receipt", description: "The receipt keeps its number and shows as cancelled." },
      { key: "fees.refund", label: "Refund money paid ahead, or carry it into next year", description: "Every refund and carry-over is in the audit log." },
    ],
  },
  {
    key: "fee_recovery",
    module: "fee_recovery",
    name: "Fee recovery",
    description: "Who owes what, reminders and follow-up notes.",
    permissions: [
      { key: "recovery.view", label: "See dues and recovery reports" },
      { key: "recovery.remind", label: "Send reminders and log follow-ups" },
    ],
  },
] as const satisfies readonly PermissionGroup[];

export type Permission = (typeof PERMISSION_GROUPS)[number]["permissions"][number]["key"];

export const ALL_PERMISSIONS: { key: Permission; label: string; description?: string; assignable: boolean; group: string; module: ModuleKey | "core" }[] =
  PERMISSION_GROUPS.flatMap((g) =>
    g.permissions.map((p) => ({
      key: p.key,
      label: p.label,
      description: "description" in p ? p.description : undefined,
      assignable: "assignable" in p && p.assignable === true,
      group: g.key,
      module: g.module,
    })),
  );

const INDEX = new Map(ALL_PERMISSIONS.map((p) => [p.key as string, p]));

export const PERMISSION_KEYS = ALL_PERMISSIONS.map((p) => p.key);
export const PermissionKey = z.enum(PERMISSION_KEYS as [Permission, ...Permission[]]);

export function isPermission(key: string): key is Permission {
  return INDEX.has(key);
}

export function permissionInfo(key: string) {
  return INDEX.get(key);
}

/** Is this permission usable by a school whose plan has these modules? */
export function inPlan(key: string, planModules: readonly string[]) {
  const p = INDEX.get(key);
  if (!p) return false;
  return p.module === "core" || planModules.includes(p.module);
}

/** "all": every class in the school; "assigned": only the person's own classes and subjects. */
export const GrantScope = z.enum(["all", "assigned"]);
export type GrantScope = z.infer<typeof GrantScope>;

/** Who a role is for. Staff use the admin panel and the app; students and parents use the app. */
export const Audience = z.enum(["staff", "student", "parent"]);
export type Audience = z.infer<typeof Audience>;

export type SystemRoleKey = "school_admin" | "principal" | "accountant" | "front_office" | "teacher" | "student" | "parent";

type Grant = { key: Permission; scope: GrantScope };
const all = (keys: Permission[]): Grant[] => keys.map((key) => ({ key, scope: "all" }));
const own = (keys: Permission[]): Grant[] => keys.map((key) => ({ key, scope: "assigned" }));

/**
 * The roles every school starts with (tech plan, "Logins, roles and
 * permissions"). The school admin can change all of them except Student and
 * Parent, whose access comes from the family link, not from permissions.
 */
export const DEFAULT_ROLES: { key: SystemRoleKey; name: string; description: string; audience: Audience; color: string; editable: boolean; grants: Grant[] }[] = [
  {
    key: "school_admin",
    name: "School admin",
    description: "Runs the school on the system: staff, classes, fee structure and roles.",
    audience: "staff",
    color: "#4f46e5",
    editable: true,
    grants: all(PERMISSION_KEYS),
  },
  {
    key: "principal",
    name: "Principal",
    description: "Reports, approvals, teacher logs and the fee recovery view.",
    audience: "staff",
    color: "#7c3aed",
    editable: true,
    grants: all([
      "audit.view",
      "privacy.manage",
      "calendar.view",
      "calendar.manage",
      "students.view",
      "guardians.view",
      "staff.view",
      "certificates.issue",
      "attendance.view",
      "attendance.edit_past",
      "timetable.view",
      "timetable.substitute",
      "syllabus.view",
      "homework.monitor",
      "notices.send_school",
      "requests.handle",
      "tests.manage",
      "marks.verify",
      "marks.publish",
      "reportcards.view",
      "reportcards.publish",
      "fees.view",
      "fees.waive",
      "recovery.view",
    ]),
  },
  {
    key: "accountant",
    name: "Accountant",
    description: "Fee structures, collection, receipts and dues.",
    audience: "staff",
    color: "#0891b2",
    editable: true,
    grants: all(["calendar.view", "students.view", "guardians.view", "fees.view", "fees.collect", "fees.manage", "fees.cancel", "fees.refund", "recovery.view", "recovery.remind"]),
  },
  {
    key: "front_office",
    name: "Front office",
    description: "Admissions, profiles and certificates.",
    audience: "staff",
    color: "#d97706",
    editable: true,
    grants: all([
      "calendar.view",
      "students.view",
      "students.manage",
      "students.import",
      "guardians.view",
      "staff.view",
      "certificates.issue",
      "timetable.view",
      "requests.handle",
      "fees.view",
      "fees.collect",
    ]),
  },
  {
    key: "teacher",
    name: "Teacher",
    description: "Attendance, the daily log, homework and marks for their own classes.",
    audience: "staff",
    color: "#059669",
    editable: true,
    grants: [
      ...own([
        "calendar.view",
        "students.view",
        "guardians.view",
        "attendance.mark",
        "attendance.view",
        "syllabus.view",
        "homework.post",
        "notices.send_own",
        "requests.handle",
        "tests.manage",
        "marks.enter",
        "marks.verify",
        "reportcards.view",
        "papers.manage",
      ]),
      ...all(["timetable.view"]),
    ],
  },
  {
    key: "student",
    name: "Student",
    description: "Their own timetable, homework and results in the app.",
    audience: "student",
    color: "#2563eb",
    editable: false,
    grants: [],
  },
  {
    key: "parent",
    name: "Parent",
    description: "Their children's fees, attendance, notices and results in the app.",
    audience: "parent",
    color: "#db2777",
    editable: false,
    grants: [],
  },
];

export const ROLE_COLORS = ["#4f46e5", "#7c3aed", "#2563eb", "#0891b2", "#059669", "#65a30d", "#d97706", "#dc2626", "#db2777", "#475569"];
