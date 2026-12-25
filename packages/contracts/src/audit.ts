import { permissionInfo } from "./permissions";
import { AuditQuery } from "./roles";

/*
 * The audit log in words that both the admin panel and its Excel download use:
 * what changed in an entry, field by field, before and after.
 */

/** The audit log as an Excel sheet: the page's filters, newest first, at most this many entries. */
export const AUDIT_EXPORT_LIMIT = 5000;
export const AuditExportQuery = AuditQuery.omit({ cursor: true, limit: true });
export type AuditExportQuery = typeof AuditExportQuery._input;

/** The lists the admin panel downloads as Excel, as the audit log names them ("data.export" entries). */
export const EXPORT_LISTS = {
  students: "Students",
  staff: "Staff",
  parents: "Parents",
  requests: "Parent requests",
  attendance_month: "Monthly attendance",
  attendance_report: "School attendance report",
  class_results: "Class results",
  fee_receipts: "Fee receipts",
  fee_dues: "Fee dues",
  certificates: "Certificates",
  notices: "Notices",
  diary: "Diary",
  calendar: "Academic calendar",
  audit: "Audit log",
} as const;
export type ExportList = keyof typeof EXPORT_LISTS;

/** The audit log's kinds of change, as its filter lists them (an action prefix and a label). */
export const AUDIT_KINDS: { v: string; label: string }[] = [
  { v: "", label: "All changes" },
  { v: "student.", label: "Students" },
  { v: "guardian.", label: "Parents" },
  { v: "staff.", label: "Staff" },
  { v: "certificate.", label: "Certificates" },
  { v: "class.", label: "Classes" },
  { v: "section.", label: "Sections" },
  { v: "subject.", label: "Subjects" },
  { v: "assignment.", label: "Class and subject teachers" },
  { v: "session.", label: "Academic years and promotion" },
  { v: "notice.", label: "Notices" },
  { v: "attendance.", label: "Attendance corrections" },
  { v: "timetable.", label: "Timetable" },
  { v: "timetable.cover.", label: "Cover for absent teachers" },
  { v: "bells.", label: "Bell timings" },
  { v: "holiday.", label: "Holidays" },
  { v: "calendar.", label: "Calendar events" },
  { v: "syllabus.", label: "Syllabus" },
  { v: "lesson.", label: "Daily log" },
  { v: "homework.", label: "Homework" },
  { v: "exam.", label: "Exams and date sheets" },
  { v: "marks.", label: "Marks" },
  { v: "tests.", label: "Class tests" },
  { v: "results.", label: "Results" },
  { v: "grading.", label: "Grading scale" },
  { v: "fees.", label: "Fees" },
  { v: "request", label: "Parent requests" },
  { v: "privacy.", label: "Privacy requests" },
  { v: "school.", label: "School settings" },
  { v: "role.", label: "Roles and permissions" },
  { v: "member.", label: "Team access" },
  { v: "auth.", label: "Sign-ins and passwords" },
  { v: "data.", label: "Excel downloads" },
];

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

const SCOPE: Record<string, string> = { all: "All classes", assigned: "Own classes" };
const KEY_LABEL: Record<string, string> = {
  role: "Role",
  name: "Name",
  description: "Description",
  color: "Colour",
  permissions: "Permissions",
  existingPerson: "Already had an account",
  passwordSet: "First password set",
  devices: "Devices signed out",
  admissionNo: "Admission no.",
  class: "Class",
  rollNo: "Roll no.",
  guardians: "Parents",
  guardian: "Parent",
  relation: "Relation",
  primary: "Called first",
  classTeacher: "Class teacher",
  teacher: "Teacher",
  employeeNo: "Employee no.",
  leftOn: "Last day",
  newAccounts: "New sign-ins",
  parentLogins: "Parent sign-ins",
  skipped: "Left out",
  detained: "Kept in the same class",
  starts: "Starts on",
  set: "Set on",
  due: "Due on",
  by: "Set by",
  list: "List",
  file: "File",
  rows: "Rows",
  filters: "Filters",
  plan: "Plan",
  modules: "Features",
  chosenByHand: "Features chosen by hand",
};
/** Inside a value (a download's filters, say): the words a person chose them by. */
const INNER_LABEL: Record<string, string> = {
  q: "Search",
  status: "Status",
  picked: "Students picked",
  app: "App",
  month: "Month",
  from: "From",
  to: "To",
  kind: "Kind",
};
const VALUE_LABEL: Record<string, string> = { active: "Active", suspended: "Suspended", true: "Yes", false: "No" };

/** A value as words: lists joined, people by name, anything else as it was stored. */
export function auditValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "None";
  if (Array.isArray(v)) {
    if (!v.length) return "None";
    return v.map((x) => (typeof x === "object" && x ? (str(asObj(x).name) ?? JSON.stringify(x)) : auditValue(x))).join(", ");
  }
  if (typeof v === "object") {
    const entries = Object.entries(v as Obj).filter(([, x]) => x !== undefined && x !== null && x !== "");
    return entries.length ? entries.map(([k, x]) => `${INNER_LABEL[k] ?? labelOf(k, "")}: ${auditValue(x)}`).join(", ") : "None";
  }
  return VALUE_LABEL[String(v)] ?? String(v);
}

// a person's "status" is their access to the school; a request's, a student's or a school's is its status
const labelOf = (k: string, action: string) =>
  k === "status" ? (action.startsWith("member.") ? "Access" : "Status") : (KEY_LABEL[k] ?? k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()));

export type AuditChange = { label: string; before?: string; after?: string };

/** Before and after, as lines a person can read. */
export function auditChanges(action: string, before: unknown, after: unknown): AuditChange[] {
  const b = asObj(before);
  const a = asObj(after);
  if (action === "role.permissions") {
    const pb = asObj(b.permissions);
    const pa = asObj(a.permissions);
    return [...new Set([...Object.keys(pb), ...Object.keys(pa)])].map((k) => ({
      label: permissionInfo(k)?.label ?? k,
      before: k in pb ? (permissionInfo(k)?.assignable ? SCOPE[String(pb[k])] : "On") : undefined,
      after: k in pa ? (permissionInfo(k)?.assignable ? SCOPE[String(pa[k])] : "On") : "Off",
    }));
  }
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => auditValue(b[k]) !== auditValue(a[k]));
  return keys.map((k) => ({
    label: labelOf(k, action),
    before: k in b ? auditValue(b[k]) : undefined,
    after: k in a ? auditValue(a[k]) : undefined,
  }));
}

/** The changes as text for one spreadsheet cell: "Role: Teacher → Office", one line each. */
export function auditChangeText(action: string, before: unknown, after: unknown): string {
  return auditChanges(action, before, after)
    .map((c) =>
      c.before === undefined ? `${c.label}: ${c.after}` : c.after === undefined ? `${c.label}: was ${c.before}` : `${c.label}: ${c.before} → ${c.after}`,
    )
    .join("\n");
}
