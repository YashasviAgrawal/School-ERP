"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withAdmin, type AdminContext } from "@/server/context/admin";
import { withTeacher, type TeacherContext } from "@/server/context/teacher";
import { withChild } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import type { Tx } from "@/server/db/client";
import {
  acknowledgeNotice,
  createAnnouncement,
  inbox,
  markNoticeRead,
  sectionRoster,
  updateAnnouncement,
  withdrawAnnouncement,
  type AnnouncementActor,
  type AnnouncementInput,
  type Upload,
} from "./service";

type Surface = "admin" | "teacher";

async function read(form: FormData) {
  let input: AnnouncementInput;
  try {
    input = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    throw Errors.validation("Something went wrong reading the form. Please try again.");
  }
  const f = form.get("file");
  const upload: Upload | null = f instanceof File && f.size ? { name: f.name, type: f.type || "application/octet-stream", data: Buffer.from(await f.arrayBuffer()) } : null;
  return { input, upload };
}

/** Notices go to this year's classes: the admin's picked session may be an old one. */
function adminActor(ctx: AdminContext, ip: string | null): AnnouncementActor {
  const session = ctx.currentSession ?? ctx.session;
  if (!session) throw Errors.validation("Start an academic session first.");
  return { schoolId: ctx.school.id, sessionId: session.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, surface: "admin" };
}

function teacherActor(ctx: TeacherContext, ip: string | null): AnnouncementActor {
  if (!ctx.session) throw Errors.validation("The school hasn't started this year's session yet.");
  return { schoolId: ctx.school.id, sessionId: ctx.session.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, surface: "teacher" };
}

function asSender<T>(surface: Surface, ip: string | null, fn: (tx: Tx, actor: AnnouncementActor) => Promise<T>) {
  return surface === "admin" ? withAdmin((tx, ctx) => fn(tx, adminActor(ctx, ip))) : withTeacher((tx, ctx) => fn(tx, teacherActor(ctx, ip)));
}

function refresh(surface: Surface) {
  revalidatePath(surface === "admin" ? "/admin/announcements" : "/teacher", surface === "admin" ? "page" : "layout");
  if (surface === "admin") revalidatePath("/admin/announcements/[id]", "page");
}

export async function sendAnnouncementAction(surface: Surface, form: FormData) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const { input, upload } = await read(form);
    const out = await asSender(surface, ip, (tx, actor) => createAnnouncement(tx, actor, input, upload));
    refresh(surface);
    return out;
  });
}

export async function updateAnnouncementAction(surface: Surface, id: string, form: FormData) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const { input, upload } = await read(form);
    const out = await asSender(surface, ip, (tx, actor) => updateAnnouncement(tx, actor, id, input, upload));
    refresh(surface);
    return out;
  });
}

export async function withdrawAnnouncementAction(surface: Surface, id: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asSender(surface, ip, (tx, actor) => withdrawAnnouncement(tx, actor, id));
    refresh(surface);
    return out;
  });
}

/** The students of one section, for "Chosen students" in the composer. */
export async function rosterAction(surface: Surface, sectionId: string) {
  return runAction(() => asSender(surface, null, (tx, actor) => sectionRoster(tx, actor, sectionId)));
}

/* ------------------------------------------------------------ receiving */

/** A parent opened a notice about this child. */
export async function readNoticeAction(studentId: string, id: string) {
  return runAction(async () => {
    await withChild(studentId, async (tx, child, ctx) => {
      await markNoticeRead(tx, child.schoolId, ctx.user.id, "family", id);
    });
    revalidatePath("/family", "layout");
  });
}

export async function acknowledgeNoticeAction(studentId: string, id: string) {
  return runAction(async () => {
    const out = await withChild(studentId, async (tx, child, ctx) => {
      if (child.readOnly) throw Errors.forbidden(child.pastYear ? "change a past school year" : "acknowledge notices for a former student");
      const [n] = await inbox(tx, child.schoolId, { userId: ctx.user.id, role: "family", studentId }, { id, limit: 1 });
      if (!n) throw Errors.notFound("Notice");
      return acknowledgeNotice(tx, child.schoolId, ctx.user.id, id);
    });
    revalidatePath("/family", "layout");
    return out;
  });
}

/** A teacher opened a staff notice. */
export async function readStaffNoticeAction(id: string) {
  return runAction(async () => {
    await withTeacher((tx, ctx) => markNoticeRead(tx, ctx.school.id, ctx.user.id, "staff", id));
    revalidatePath("/teacher", "layout");
  });
}
