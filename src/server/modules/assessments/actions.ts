"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import { withTeacher } from "@/server/context/teacher";
import { Errors } from "@/server/core/http/errors";
import type { AcademicActor } from "@/server/core/academics/common";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { todayISO } from "@/lib/dates";
import type { GradeBand } from "@/lib/grades";
import { saveScale, type MarksActor } from "./common";
import { createTest, deleteTest, updateTest, type TestInput } from "./tests";
import { copyDateSheet, deleteExam, publishDateSheet, saveDateSheet, saveExam, type ExamInput, type PaperInput } from "./exams";
import { publishExamResults, publishTest, saveMarks, sendBack, submitSheet, verifySheet, type MarkEntry } from "./marks";

type Surface = "teacher" | "admin";
type Ctx = { school: { id: string; timeZone: string }; user: { id: string; name: string }; perms: PermissionSet };

/** Marks and tests work from both the teacher app and the admin panel; the same rules apply. */
async function asActor<T>(surface: Surface, module: "tests" | "marks", fn: (tx: Tx, actor: MarksActor, today: string) => Promise<T>) {
  const { ip } = await requestMeta();
  const run = (tx: Tx, ctx: Ctx) => {
    if (!ctx.perms.moduleEnabled(module)) throw Errors.moduleDisabled(module === "tests" ? "Tests" : "Marks");
    const actor: MarksActor = {
      schoolId: ctx.school.id,
      userId: ctx.user.id,
      name: ctx.user.name,
      ip,
      perms: ctx.perms,
      timeZone: ctx.school.timeZone,
      surface,
      canEditClosed: ctx.perms.has("session.edit_closed"),
    };
    return fn(tx, actor, todayISO(ctx.school.timeZone));
  };
  const out = surface === "admin" ? await withAdmin(run) : await withTeacher(run);
  revalidatePath(surface === "admin" ? "/admin" : "/teacher", "layout");
  return out;
}

/* ------------------------------------------------------------------ tests */

export async function createTestAction(input: TestInput, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "tests", (tx, a, today) => createTest(tx, a, input, today)));
}
export async function updateTestAction(id: string, input: TestInput, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "tests", (tx, a, today) => updateTest(tx, a, id, input, today)));
}
export async function deleteTestAction(id: string, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "tests", (tx, a) => deleteTest(tx, a, id)));
}

/* ------------------------------------------------------------------ marks */

export async function saveMarksAction(id: string, entries: MarkEntry[], opts: { reason?: string | null } = {}, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "marks", (tx, a, today) => saveMarks(tx, a, id, entries, today, opts)));
}
/** Saves what's on screen, then submits — one round trip, so nothing typed is lost. */
export async function submitMarksAction(id: string, entries: MarkEntry[], surface: Surface = "teacher") {
  return runAction(() =>
    asActor(surface, "marks", async (tx, a, today) => {
      if (entries.length) await saveMarks(tx, a, id, entries, today);
      return submitSheet(tx, a, id, today);
    }),
  );
}
export async function verifyMarksAction(id: string, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "marks", (tx, a, today) => verifySheet(tx, a, id, today)));
}
export async function sendBackMarksAction(id: string, note: string, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "marks", (tx, a, today) => sendBack(tx, a, id, note, today)));
}
export async function publishTestAction(id: string, surface: Surface = "teacher") {
  return runAction(() => asActor(surface, "marks", (tx, a, today) => publishTest(tx, a, id, today)));
}

/* ------------------------------------------------------------------ exams */

function examAction<T>(fn: (tx: Tx, actor: AcademicActor) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("exams")) throw Errors.moduleDisabled("Exams");
      assertCan(ctx, "exams.manage", "manage exams");
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") });
    });
    revalidatePath("/admin/exams", "layout");
    return out;
  });
}

export async function saveExamAction(input: ExamInput) {
  return examAction((tx, a) => saveExam(tx, a, input));
}
export async function deleteExamAction(id: string) {
  return examAction((tx, a) => deleteExam(tx, a, id));
}
export async function saveDateSheetAction(examId: string, classId: string, rows: PaperInput[]) {
  return examAction((tx, a) => saveDateSheet(tx, a, examId, classId, rows));
}
export async function copyDateSheetAction(examId: string, fromClassId: string, toClassIds: string[]) {
  return examAction((tx, a) => copyDateSheet(tx, a, examId, fromClassId, toClassIds));
}
export async function publishDateSheetAction(examId: string) {
  return examAction((tx, a) => publishDateSheet(tx, a, examId));
}

export async function publishExamResultsAction(examId: string, sectionIds?: string[]) {
  return runAction(async () => {
    const out = await asActor("admin", "marks", (tx, a) => publishExamResults(tx, a, examId, sectionIds));
    revalidatePath("/admin/exams", "layout");
    return out;
  });
}

/* ---------------------------------------------------------- grading scale */

export async function saveScaleAction(input: { name: string; bands: GradeBand[] } | null) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
      assertCan(ctx, "marks.publish", "change the grading scale");
      return saveScale(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip }, input);
    });
    revalidatePath("/admin/exams", "layout");
    return out;
  });
}
