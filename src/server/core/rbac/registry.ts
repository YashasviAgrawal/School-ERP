import type { AssignedRule, ModuleDef, PermissionDef } from "./types";

/**
 * Each module declares its own permissions. A new module brings its
 * permissions with it; nothing central has to change except this list.
 */
export const MODULES: ModuleDef[] = [
  {
    key: "school",
    name: "School & settings",
    description: "School profile, settings, roles and the audit log.",
    icon: "Settings",
    core: true,
    permissions: [
      { key: "settings.manage", label: "Manage school settings", description: "Change school profile, branding and module settings." },
      { key: "roles.manage", label: "Manage roles & permissions", description: "Create roles, change permissions and assign roles to staff." },
      { key: "audit.view", label: "View audit log", description: "See who changed what, and when." },
      { key: "data.export", label: "Download all school data", description: "A full copy of the school's records and files. Every export and download is in the audit log." },
    ],
  },
  {
    key: "academics",
    name: "Academics",
    description: "Sessions, classes, sections, subjects and teacher assignments.",
    icon: "GraduationCap",
    core: true,
    permissions: [
      { key: "academics.manage", label: "Manage sessions, classes & subjects" },
      { key: "assignments.manage", label: "Assign class & subject teachers" },
      { key: "session.rollover", label: "Run year-end rollover & promotions" },
      { key: "session.edit_closed", label: "Correct data in closed sessions", description: "Every correction is written to the audit log." },
    ],
  },
  {
    key: "people",
    name: "Students & staff",
    description: "Profiles, admissions, Excel import and guardians.",
    icon: "Users",
    core: true,
    permissions: [
      { key: "students.view", label: "View students & profiles", assigned: "section" },
      { key: "students.manage", label: "Admit and edit students" },
      { key: "students.import", label: "Import students from Excel" },
      { key: "guardians.contact", label: "See guardian phone numbers", assigned: "section" },
      { key: "staff.view", label: "View staff" },
      { key: "staff.manage", label: "Add and edit staff" },
    ],
  },
  {
    key: "attendance",
    name: "Attendance",
    description: "Daily attendance with absence alerts to parents.",
    icon: "CalendarCheck",
    permissions: [
      { key: "attendance.mark", label: "Mark attendance", assigned: "class_teacher" },
      { key: "attendance.view", label: "View attendance & reports", assigned: "section" },
      { key: "attendance.edit_past", label: "Edit past days", description: "Changes after the day are audited." },
    ],
  },
  {
    key: "calendar",
    name: "Academic calendar",
    description: "Holidays, events, PTMs, tests and exam papers.",
    icon: "CalendarDays",
    permissions: [
      { key: "calendar.manage", label: "Manage the academic calendar" },
      { key: "calendar.view", label: "View the academic calendar" },
    ],
  },
  {
    key: "timetable",
    name: "Timetable",
    description: "Bell schedules, a clash-checked timetable, and substitute teachers for the day.",
    icon: "Clock",
    permissions: [
      { key: "timetable.manage", label: "Build the timetable & bell schedule" },
      { key: "timetable.view", label: "View timetables" },
      { key: "timetable.substitute", label: "Arrange substitute teachers", description: "Mark a teacher away for a day and give their lessons and register to free teachers." },
    ],
  },
  {
    key: "diary",
    name: "Diary",
    description: "Homework, classwork and notes with a daily digest.",
    icon: "NotebookPen",
    permissions: [
      { key: "diary.post", label: "Post diary / homework", assigned: "subject" },
      { key: "diary.monitor", label: "Monitor all sections' diary" },
    ],
  },
  {
    key: "tests",
    name: "Tests",
    description: "Class tests created by teachers.",
    icon: "ClipboardList",
    permissions: [{ key: "tests.create", label: "Create a class test", assigned: "subject" }],
  },
  {
    key: "exams",
    name: "Exams",
    description: "Term exams with date sheets.",
    icon: "FileSpreadsheet",
    permissions: [{ key: "exams.manage", label: "Create exams and date sheets" }],
  },
  {
    key: "marks",
    name: "Marks & report cards",
    description: "Marks entry, verification, publishing and report cards.",
    icon: "Award",
    permissions: [
      { key: "marks.enter", label: "Enter marks", assigned: "subject" },
      { key: "marks.verify", label: "Verify marks before publishing", assigned: "class_teacher" },
      { key: "marks.publish", label: "Publish results to parents" },
      { key: "marks.edit_published", label: "Change marks after publishing", description: "Audited." },
      { key: "reportcards.view", label: "View report cards", assigned: "section" },
    ],
  },
  {
    key: "announcements",
    name: "Announcements",
    description: "Notices to the school, classes or chosen students.",
    icon: "Megaphone",
    permissions: [
      { key: "announcements.send_school", label: "Announce to the whole school / any audience" },
      { key: "announcements.send_own", label: "Announce to own classes", assigned: "section" },
    ],
  },
  {
    key: "requests",
    name: "Parent requests",
    description: "Leave, certificates, meetings and profile corrections.",
    icon: "Inbox",
    permissions: [
      { key: "requests.act", label: "Act on parent requests", assigned: "class_teacher" },
      { key: "requests.configure", label: "Configure request types & routing" },
    ],
  },
  {
    key: "fees",
    name: "Fees",
    description: "Fee structures, concessions, online payment and receipts.",
    icon: "Wallet",
    permissions: [
      { key: "fees.view", label: "View fees, dues and receipts" },
      { key: "fees.collect", label: "Collect fees and issue receipts" },
      { key: "fees.manage", label: "Set fee heads, structures and online payment" },
      { key: "fees.concession", label: "Give concessions and waive late fines", description: "Every concession and waiver is audited." },
      { key: "fees.cancel", label: "Cancel a receipt", description: "The receipt keeps its number and shows as cancelled. Audited." },
    ],
  },
];

export const ALL_PERMISSIONS: (PermissionDef & { module: string })[] = MODULES.flatMap((m) =>
  m.permissions.map((p) => ({ ...p, module: m.key })),
);

export const PERMISSION_INDEX = new Map(ALL_PERMISSIONS.map((p) => [p.key, p]));

/** Feature modules a school can switch on/off (core modules are always on). */
export const TOGGLEABLE_MODULES = MODULES.filter((m) => !m.core && !m.comingSoon);

/** The permission → module key, used to deny calls when a module is off. */
export function moduleOf(permissionKey: string) {
  return PERMISSION_INDEX.get(permissionKey)?.module;
}

/* ------------------------------------------------------------------------
 * Default roles seeded for every new school (doc "Permission matrix").
 * ---------------------------------------------------------------------- */
type Grant = { key: string; scope: "school" | "assigned" };
const all = (keys: string[]): Grant[] => keys.map((key) => ({ key, scope: "school" }));
const assigned = (keys: string[]): Grant[] => keys.map((key) => ({ key, scope: "assigned" }));

export const DEFAULT_ROLES: {
  systemKey: "principal" | "school_admin" | "teacher" | "office_staff" | "accountant";
  name: string;
  description: string;
  color: string;
  grants: Grant[];
}[] = [
  {
    systemKey: "principal",
    name: "Principal",
    description: "Everything in the school, including roles and settings.",
    color: "#7c3aed",
    grants: all(ALL_PERMISSIONS.map((p) => p.key)),
  },
  {
    systemKey: "school_admin",
    name: "School admin",
    description: "Students, staff, classes, timetable, exams, announcements, calendar, requests and fees.",
    color: "#2563eb",
    grants: all(ALL_PERMISSIONS.map((p) => p.key).filter((k) => !["settings.manage", "roles.manage"].includes(k))),
  },
  {
    systemKey: "teacher",
    name: "Teacher",
    description: "Daily classroom work for assigned sections and subjects: attendance, diary, tests and marks.",
    color: "#059669",
    grants: [
      ...assigned([
        "students.view",
        "guardians.contact",
        "attendance.mark",
        "attendance.view",
        "diary.post",
        "tests.create",
        "marks.enter",
        "marks.verify",
        "reportcards.view",
        "announcements.send_own",
        "requests.act",
      ]),
      ...all(["calendar.view", "timetable.view"]),
    ],
  },
  {
    systemKey: "office_staff",
    name: "Office staff",
    description: "Admissions and profiles only.",
    color: "#d97706",
    grants: all(["students.view", "students.manage", "students.import", "guardians.contact", "staff.view", "calendar.view"]),
  },
  {
    systemKey: "accountant",
    name: "Accountant",
    description: "Fee structures, collection, receipts and dues.",
    color: "#0891b2",
    grants: all(["fees.view", "fees.collect", "fees.manage", "students.view", "calendar.view"]),
  },
];

/* ------------------------------------------------------------------------
 * Platform (VPS team) roles — fixed in code.
 * ---------------------------------------------------------------------- */
export const PLATFORM_PERMISSIONS = [
  "platform.schools.view",
  "platform.schools.manage",
  "platform.plans.manage",
  "platform.clients.manage",
  "platform.support_access",
  "platform.audit.view",
  "platform.staff.manage",
  /** carry out a school's request to delete all its data */
  "platform.schools.delete",
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const PLATFORM_ROLES: Record<
  "super_admin" | "onboarding_manager" | "support_agent",
  { name: string; description: string; permissions: readonly PlatformPermission[] }
> = {
  super_admin: { name: "Super admin", description: "Full platform access.", permissions: PLATFORM_PERMISSIONS },
  onboarding_manager: {
    name: "Onboarding manager",
    description: "Creates schools, sets plans, modules and app clients.",
    permissions: ["platform.schools.view", "platform.schools.manage", "platform.clients.manage"],
  },
  support_agent: {
    name: "Support agent",
    description: "Read-only school access with a reason, always audited.",
    permissions: ["platform.schools.view", "platform.support_access"],
  },
};

/* ------------------------------------------------------------------------
 * Plans (module bundles)
 * ---------------------------------------------------------------------- */
export const DEFAULT_PLANS = [
  {
    key: "starter",
    name: "Starter",
    description: "Attendance, calendar, diary, notices and requests.",
    modules: ["attendance", "calendar", "diary", "announcements", "requests"],
    sortOrder: 1,
  },
  {
    key: "standard",
    name: "Standard",
    description: "Starter + timetable, class tests and marks.",
    modules: ["attendance", "calendar", "diary", "announcements", "requests", "timetable", "tests", "marks"],
    sortOrder: 2,
  },
  {
    key: "premium",
    name: "Premium",
    description: "Everything, including term exams, date sheets, report cards and fees.",
    modules: TOGGLEABLE_MODULES.map((m) => m.key),
    sortOrder: 3,
  },
];

/* ------------------------------------------------------------------------
 * UI helpers shared by server and client.
 * ---------------------------------------------------------------------- */
export const ASSIGNED_RULE_TEXT: Record<AssignedRule, string> = {
  class_teacher: "Only sections where they are the class teacher",
  section: "Only sections they teach or are class teacher of",
  subject: "Only subjects they teach (a class teacher covers every subject of their section)",
};

export const ROLE_COLORS = ["#7c3aed", "#2563eb", "#0891b2", "#059669", "#65a30d", "#d97706", "#dc2626", "#db2777", "#475569"];
