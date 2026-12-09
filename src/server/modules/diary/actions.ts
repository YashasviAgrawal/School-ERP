"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withAdmin } from "@/server/context/admin";
import { withTeacher } from "@/server/context/teacher";
import { withChild } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import { todayISO } from "@/lib/dates";
import { deleteEntry, markSeen, postEntry, updateEntry, type EntryInput, type Upload } from "./service";

async function read(form: FormData) {
  let input: EntryInput & { keepFileIds?: string[] };
  try {
    input = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    throw Errors.validation("Something went wrong reading the form. Please try again.");
  }
  const uploads: Upload[] = [];
  for (const f of form.getAll("files")) {
    if (!(f instanceof File) || !f.size) continue;
    uploads.push({ name: f.name, type: f.type || "application/octet-stream", data: Buffer.from(await f.arrayBuffer()) });
  }
  return { input, uploads };
}

function teacherDiary<T>(fn: Parameters<typeof withTeacher<T>>[0]) {
  return withTeacher<T>((tx, ctx) => {
    if (!ctx.perms.moduleEnabled("diary")) throw Errors.moduleDisabled("Diary");
    return fn(tx, ctx);
  });
}

export async function postDiaryAction(form: FormData) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const { input, uploads } = await read(form);
    const out = await teacherDiary((tx, ctx) =>
      postEntry(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface: "teacher" }, input, uploads, todayISO(ctx.school.timeZone)),
    );
    revalidatePath("/teacher", "layout");
    return out;
  });
}

export async function updateDiaryAction(id: string, form: FormData) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const { input, uploads } = await read(form);
    const out = await teacherDiary((tx, ctx) =>
      updateEntry(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface: "teacher" }, id, input, uploads, todayISO(ctx.school.timeZone)),
    );
    revalidatePath("/teacher", "layout");
    return out;
  });
}

export async function deleteDiaryAction(id: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    await teacherDiary((tx, ctx) => deleteEntry(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface: "teacher" }, id));
    revalidatePath("/teacher", "layout");
  });
}

/** The office removing an entry that shouldn't have gone out (needs diary.monitor). */
export async function removeDiaryAction(id: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    await withAdmin((tx, ctx) => {
      if (!ctx.perms.has("diary.monitor")) throw Errors.forbidden("remove diary entries");
      return deleteEntry(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface: "admin" }, id);
    });
    revalidatePath("/admin/diary");
  });
}

/** A parent's "Seen" on a day's entries for one child. */
export async function markDiarySeenAction(studentId: string, entryIds: string[]) {
  return runAction(async () => {
    const out = await withChild(studentId, async (tx, child, ctx) => {
      if (!child.modules.includes("diary")) throw Errors.moduleDisabled("Diary");
      if (child.readOnly) throw Errors.forbidden(child.pastYear ? "change a past school year" : "acknowledge the diary for a former student");
      return markSeen(tx, child.schoolId, ctx.user.id, child, entryIds.slice(0, 50));
    });
    revalidatePath("/family/diary");
    return out;
  });
}
