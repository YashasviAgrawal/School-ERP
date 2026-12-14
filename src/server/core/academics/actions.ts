"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import type { AcademicActor } from "./common";
import { createSession, deleteSession, makeCurrent, updateSession, type SessionInput } from "./sessions";
import {
  addStandardClasses,
  copySubjects,
  createClass,
  createSections,
  createSubjects,
  deleteClass,
  deleteSection,
  deleteSubject,
  moveClass,
  updateClass,
  updateSection,
  updateSubject,
  type ClassInput,
  type SectionInput,
  type SubjectInput,
} from "./structure";
import { confirmDrafts, setTeacher } from "./assignments";
import { assignRollNumbers } from "./enrollment";
import { applyPromotions, copyStructure, createNextSession, type Decision } from "./rollover";

const WHAT: Record<string, string> = {
  "academics.manage": "manage sessions, classes & subjects",
  "assignments.manage": "assign class & subject teachers",
  "session.rollover": "run the year-end rollover",
};

/** Signed-in admin with the permission, inside their school's tenant scope. */
function academicAction<T>(permission: keyof typeof WHAT, fn: (tx: Tx, actor: AcademicActor) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      assertCan(ctx, permission, WHAT[permission]);
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") });
    });
    revalidatePath("/admin", "layout");
    return out;
  });
}

/* sessions */
export async function createSessionAction(input: SessionInput) {
  return academicAction("academics.manage", async (tx, a) => (await createSession(tx, a, input)).id);
}
export async function updateSessionAction(sessionId: string, input: SessionInput) {
  return academicAction("academics.manage", (tx, a) => updateSession(tx, a, sessionId, input));
}
export async function deleteSessionAction(sessionId: string) {
  return academicAction("academics.manage", (tx, a) => deleteSession(tx, a, sessionId));
}
export async function makeCurrentAction(sessionId: string) {
  return academicAction("session.rollover", (tx, a) => makeCurrent(tx, a, sessionId));
}

/* classes */
export async function addStandardClassesAction(names: string[]) {
  return academicAction("academics.manage", (tx, a) => addStandardClasses(tx, a, names));
}
export async function createClassAction(input: ClassInput) {
  return academicAction("academics.manage", async (tx, a) => (await createClass(tx, a, input))!.id);
}
export async function updateClassAction(classId: string, input: ClassInput) {
  return academicAction("academics.manage", (tx, a) => updateClass(tx, a, classId, input));
}
export async function moveClassAction(classId: string, direction: "up" | "down") {
  return academicAction("academics.manage", (tx, a) => moveClass(tx, a, classId, direction));
}
export async function deleteClassAction(classId: string) {
  return academicAction("academics.manage", (tx, a) => deleteClass(tx, a, classId));
}

/* sections */
export async function createSectionsAction(sessionId: string, classId: string, names: string[], extra: { room?: string | null; capacity?: number | null } = {}) {
  return academicAction("academics.manage", async (tx, a) => (await createSections(tx, a, sessionId, classId, names, extra)).length);
}
export async function updateSectionAction(sectionId: string, input: SectionInput) {
  return academicAction("academics.manage", (tx, a) => updateSection(tx, a, sectionId, input));
}
export async function deleteSectionAction(sectionId: string) {
  return academicAction("academics.manage", (tx, a) => deleteSection(tx, a, sectionId));
}

/* subjects */
export async function createSubjectsAction(sessionId: string, classId: string, input: SubjectInput[]) {
  return academicAction("academics.manage", async (tx, a) => (await createSubjects(tx, a, sessionId, classId, input)).length);
}
export async function updateSubjectAction(subjectId: string, input: SubjectInput) {
  return academicAction("academics.manage", (tx, a) => updateSubject(tx, a, subjectId, input));
}
export async function deleteSubjectAction(subjectId: string) {
  return academicAction("academics.manage", (tx, a) => deleteSubject(tx, a, subjectId));
}
export async function copySubjectsAction(sessionId: string, fromClassId: string, toClassIds: string[]) {
  return academicAction("academics.manage", (tx, a) => copySubjects(tx, a, sessionId, fromClassId, toClassIds));
}

/* assignments */
export async function setTeacherAction(input: { sectionId: string; subjectId: string | null; staffId: string | null }) {
  return academicAction("assignments.manage", (tx, a) => setTeacher(tx, a, input));
}
export async function confirmDraftsAction(sessionId: string) {
  return academicAction("assignments.manage", (tx, a) => confirmDrafts(tx, a, sessionId));
}

/* rollover */
export async function createNextSessionAction(input?: SessionInput) {
  return academicAction("session.rollover", async (tx, a) => (await createNextSession(tx, a, input)).id);
}
export async function copyStructureAction(opts: { sections: boolean; subjects: boolean; assignments: boolean; extras?: string[] }) {
  return academicAction("session.rollover", (tx, a) => copyStructure(tx, a, opts));
}
export async function applyPromotionsAction(fromSectionId: string, decisions: { studentId: string; decision: Decision; targetSectionId?: string | null }[]) {
  return academicAction("session.rollover", (tx, a) => applyPromotions(tx, a, fromSectionId, decisions));
}
export async function assignRollNumbersAction(sessionId: string, mode: "alphabetical" | "previous") {
  return academicAction("session.rollover", (tx, a) => assignRollNumbers(tx, a, sessionId, mode));
}
