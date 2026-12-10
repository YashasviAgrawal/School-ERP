"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { clearSessionCookies, requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin, type AdminContext } from "@/server/context/admin";
import { withTeacher } from "@/server/context/teacher";
import { Errors } from "@/server/core/http/errors";
import type { AcademicActor } from "@/server/core/academics/common";
import { changeUserMobile, linkGuardian, lookupGuardian, removeGuardian, requestMobileChange, setPrimaryGuardian, type GuardianInput } from "./guardians";
import { addDocument, admitStudent, markLeft, moveStudents, readmitStudent, removeDocument, setStudentPhoto, updateStudent, type AdmitInput, type StudentDetails } from "./students";
import { addStaff, setRolesForStaff, setStaffPhoto, setStaffStatus, updateOwnProfile, updateStaff, type AddStaffInput, type StaffDetails } from "./staff";
import { addRoleToStaff } from "@/server/core/rbac/manage";
import { turnOff as turnOffStudentLogin } from "@/server/core/identity/student-login";
import { checkStaffRows, checkStudentRows, commitStaffRows, commitStudentRows, mapHeaders, readSheet, STAFF_FIELDS, STUDENT_FIELDS, summarize, toRawRows, type RawRow } from "./import";

const WHAT: Record<string, string> = {
  "students.view": "see students",
  "students.manage": "admit and edit students",
  "students.import": "import students",
  "staff.manage": "add and edit staff",
  "roles.manage": "change roles",
};

/** Signed-in admin with the permission, inside their school's tenant scope. */
function peopleAction<T>(permission: keyof typeof WHAT, fn: (tx: Tx, actor: AcademicActor, ctx: AdminContext) => Promise<T>, opts: { revalidate?: boolean } = {}) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      assertCan(ctx, permission, WHAT[permission]);
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") }, ctx);
    });
    if (opts.revalidate !== false) revalidatePath("/admin", "layout");
    return out;
  });
}

async function fileFrom(form: FormData, key = "file") {
  const file = form.get(key);
  if (!(file instanceof File) || !file.size) throw Errors.validation("Choose a file first.");
  return { name: file.name, type: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) };
}

/* ----------------------------------------------------------------- students */

export async function lookupGuardianAction(mobile: string) {
  return peopleAction("students.manage", (tx, a) => lookupGuardian(tx, a.schoolId, mobile), { revalidate: false });
}
export async function admitStudentAction(input: AdmitInput) {
  return peopleAction("students.manage", async (tx, a) => {
    const r = await admitStudent(tx, a, input);
    return { id: r.student.id, admissionNo: r.admissionNo, parentsCreated: r.parentsCreated, parentsLinked: r.parentsLinked };
  });
}
export async function updateStudentAction(studentId: string, input: StudentDetails & { admissionNo?: string }) {
  return peopleAction("students.manage", async (tx, a) => void (await updateStudent(tx, a, studentId, input)));
}
export async function moveStudentsAction(studentIds: string[], sectionId: string, fromDate?: string) {
  return peopleAction("students.manage", (tx, a) => moveStudents(tx, a, studentIds, sectionId, fromDate));
}
export async function markLeftAction(input: { studentId: string; date: string; reason: string }) {
  return peopleAction("students.manage", (tx, a) => markLeft(tx, a, input));
}
export async function readmitStudentAction(studentId: string) {
  return peopleAction("students.manage", (tx, a) => readmitStudent(tx, a, studentId));
}
export async function uploadStudentPhotoAction(studentId: string, form: FormData) {
  return peopleAction("students.manage", async (tx, a) => setStudentPhoto(tx, a, studentId, await fileFrom(form)));
}
export async function addDocumentAction(studentId: string, form: FormData) {
  return peopleAction("students.manage", async (tx, a) => addDocument(tx, a, studentId, String(form.get("title") ?? ""), await fileFrom(form)));
}
export async function removeDocumentAction(documentId: string) {
  return peopleAction("students.manage", (tx, a) => removeDocument(tx, a, documentId));
}

/* ---------------------------------------------------------------- guardians */

export async function linkGuardianAction(studentId: string, input: GuardianInput) {
  return peopleAction("students.manage", async (tx, a) => (await linkGuardian(tx, a, studentId, input)).createdAccount);
}
export async function removeGuardianAction(linkId: string) {
  return peopleAction("students.manage", (tx, a) => removeGuardian(tx, a, linkId));
}
export async function setPrimaryGuardianAction(linkId: string) {
  return peopleAction("students.manage", (tx, a) => setPrimaryGuardian(tx, a, linkId));
}

/** The office stops a student's own login (a parent sets it up again from the parent app). */
export async function turnOffStudentLoginAction(studentId: string) {
  return peopleAction("students.manage", (tx, a) => turnOffStudentLogin(tx, { userId: a.userId, name: a.name, surface: "admin", ip: a.ip }, a.schoolId, studentId));
}

/** Mobile change for a parent (students.manage) or a staff member (staff.manage). */
export async function requestMobileChangeAction(kind: "guardian" | "staff", userId: string, mobile: string) {
  return peopleAction(kind === "staff" ? "staff.manage" : "students.manage", (tx, a) => requestMobileChange(tx, a, userId, mobile), { revalidate: false });
}
export async function confirmMobileChangeAction(kind: "guardian" | "staff", userId: string, mobile: string, code: string) {
  return peopleAction(kind === "staff" ? "staff.manage" : "students.manage", (tx, a) => changeUserMobile(tx, { ...a, surface: "admin" }, userId, mobile, code));
}

/* -------------------------------------------------------------------- staff */

export async function addStaffAction(input: AddStaffInput) {
  return peopleAction("staff.manage", async (tx, a) => {
    const r = await addStaff(tx, a, input);
    return { id: r.staff.id, reusedAccount: r.reusedAccount };
  });
}
export async function updateStaffAction(staffId: string, input: StaffDetails) {
  return peopleAction("staff.manage", (tx, a) => updateStaff(tx, a, staffId, input));
}
export async function setStaffStatusAction(staffId: string, status: "active" | "inactive", reason?: string) {
  return peopleAction("staff.manage", (tx, a) => setStaffStatus(tx, a, staffId, status, reason));
}
export async function uploadStaffPhotoAction(staffId: string, form: FormData) {
  return peopleAction("staff.manage", async (tx, a) => setStaffPhoto(tx, a, staffId, await fileFrom(form)));
}
export async function setRolesForStaffAction(staffId: string, roleIds: string[]) {
  return peopleAction("roles.manage", (tx, a) => setRolesForStaff(tx, a, staffId, roleIds));
}
/** Bulk action on the staff list. */
export async function addRoleToStaffAction(staffIds: string[], roleId: string) {
  return peopleAction("roles.manage", (tx, a) => addRoleToStaff(tx, a, staffIds, roleId));
}

/* ------------------------------------------------------------------- import */

function requiredMissing(index: Record<string, number>, kind: "students" | "staff") {
  if (kind === "staff") return ["name", "mobile"].filter((f) => index[f] === undefined).map((f) => (f === "name" ? "Full Name" : "Mobile"));
  const missing: string[] = [];
  if (index.firstName === undefined && index.fullName === undefined) missing.push("First Name");
  if (index.className === undefined && index.classSection === undefined) missing.push("Class");
  return missing;
}

async function readImport(form: FormData, kind: "students" | "staff") {
  const file = await fileFrom(form);
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw Errors.validation("Upload the Excel template (.xlsx) or a CSV file.");
  const sheet = await readSheet(file.data, file.name);
  const { index, unknown } = mapHeaders(sheet.headers, kind === "students" ? STUDENT_FIELDS : STAFF_FIELDS);
  const missing = requiredMissing(index, kind);
  if (missing.length)
    throw Errors.validation(`We couldn't find the ${missing.join(" and ")} column${missing.length > 1 ? "s" : ""}. Use the template, or name the columns like the template does.`, { unknown });
  return { rows: toRawRows(sheet, index), unknown, fields: Object.keys(index), fileName: file.name };
}

async function importSession(tx: Tx, ctx: AdminContext, sessionId: string) {
  const s = ctx.sessions.find((x) => x.id === sessionId);
  if (!s) throw Errors.notFound("Academic session");
  if (s.status === "closed") throw Errors.sessionClosed();
  return s;
}

export async function previewStudentImportAction(form: FormData) {
  return peopleAction(
    "students.import",
    async (tx, a, ctx) => {
      const session = await importSession(tx, ctx, String(form.get("sessionId") ?? ""));
      const read = await readImport(form, "students");
      const rows = await checkStudentRows(tx, a.schoolId, session.id, read.rows);
      return { ...read, rows, summary: summarize(rows) };
    },
    { revalidate: false },
  );
}
export async function recheckStudentImportAction(sessionId: string, raw: RawRow[]) {
  return peopleAction(
    "students.import",
    async (tx, a, ctx) => {
      const session = await importSession(tx, ctx, sessionId);
      const rows = await checkStudentRows(tx, a.schoolId, session.id, raw);
      return { rows, summary: summarize(rows) };
    },
    { revalidate: false },
  );
}
export async function commitStudentImportAction(sessionId: string, raw: RawRow[], opts: { notifyParents: boolean; skipErrors: boolean }) {
  return peopleAction("students.import", async (tx, a, ctx) => {
    if (!ctx.perms.has("students.manage")) throw Errors.forbidden(WHAT["students.manage"]);
    const session = await importSession(tx, ctx, sessionId);
    return commitStudentRows(tx, a, session.id, raw, opts);
  });
}

export async function previewStaffImportAction(form: FormData) {
  return peopleAction(
    "staff.manage",
    async (tx, a) => {
      const read = await readImport(form, "staff");
      const rows = await checkStaffRows(tx, a.schoolId, read.rows);
      return { ...read, rows, summary: summarize(rows) };
    },
    { revalidate: false },
  );
}
export async function recheckStaffImportAction(raw: RawRow[]) {
  return peopleAction(
    "staff.manage",
    async (tx, a) => {
      const rows = await checkStaffRows(tx, a.schoolId, raw);
      return { rows, summary: summarize(rows) };
    },
    { revalidate: false },
  );
}
export async function commitStaffImportAction(raw: RawRow[], opts: { notify: boolean; skipErrors: boolean }) {
  return peopleAction("staff.manage", (tx, a) => commitStaffRows(tx, a, raw, opts));
}

/* ------------------------------------------------------- teacher self-service */

export async function updateMyProfileAction(input: { name: string; email?: string | null; qualifications?: string | null }) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    await withTeacher((tx, ctx) => updateOwnProfile(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip }, input));
    revalidatePath("/teacher", "layout");
  });
}
export async function uploadMyPhotoAction(form: FormData) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const file = await fileFrom(form);
    await withTeacher(async (tx, ctx) => {
      if (!ctx.staff) throw Errors.forbidden("change this photo");
      await setStaffPhoto(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip }, ctx.staff.id, file);
    });
    revalidatePath("/teacher", "layout");
  });
}
export async function requestMyMobileChangeAction(mobile: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    return withTeacher((tx, ctx) => requestMobileChange(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip }, ctx.user.id, mobile));
  });
}
export async function confirmMyMobileChangeAction(mobile: string, code: string) {
  const res = await runAction(async () => {
    const { ip } = await requestMeta();
    return withTeacher((tx, ctx) => changeUserMobile(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, surface: "teacher" }, ctx.user.id, mobile, code));
  });
  if (!res.ok) return res;
  // Every device was signed out, this one included: sign in again with the new number.
  await clearSessionCookies("teacher");
  redirect("/teacher/login?changed=mobile");
}
