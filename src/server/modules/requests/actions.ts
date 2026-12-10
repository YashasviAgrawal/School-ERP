"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withAdmin } from "@/server/context/admin";
import { withTeacher } from "@/server/context/teacher";
import { withChild } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import type { Tx } from "@/server/db/client";
import { getSchoolById } from "@/server/core/platform/schools";
import { todayISO } from "@/lib/dates";
import {
  approveMany,
  comment,
  decide,
  familyActorFor,
  raiseRequest,
  requestDetail,
  saveType,
  schoolComment,
  startReview,
  withdraw,
  type DecisionInput,
  type RaiseInput,
  type SchoolActor,
  type Upload,
} from "./service";

type Surface = "admin" | "teacher";

/* --------------------------------------------------------------- family */

function familyRequests<T>(studentId: string, fn: Parameters<typeof withChild<T>>[1]) {
  return withChild<T>(studentId, (tx, child, ctx) => {
    if (!child.modules.includes("requests")) throw Errors.moduleDisabled("Requests");
    if (child.readOnly) throw Errors.forbidden(child.pastYear ? "change a past school year" : "raise requests for a former student");
    return fn(tx, child, ctx);
  });
}

export async function raiseRequestAction(studentId: string, form: FormData) {
  return runAction(async () => {
    let input: RaiseInput;
    try {
      input = JSON.parse(String(form.get("payload") ?? "{}"));
    } catch {
      throw Errors.validation("Something went wrong reading the form. Please try again.");
    }
    const f = form.get("file");
    const upload: Upload | null = f instanceof File && f.size ? { name: f.name, type: f.type || "application/octet-stream", data: Buffer.from(await f.arrayBuffer()) } : null;
    const out = await familyRequests(studentId, async (tx, child, ctx) => {
      const school = await getSchoolById(child.schoolId);
      const actor = await familyActorFor(tx, child.schoolId, ctx.user.id, studentId);
      return raiseRequest(tx, actor, input, upload, todayISO(school?.timeZone));
    });
    revalidatePath("/family", "layout");
    return out;
  });
}

export async function familyReplyAction(studentId: string, id: string, body: string) {
  return runAction(async () => {
    const out = await familyRequests(studentId, async (tx, child, ctx) => {
      await requestDetail(tx, child.schoolId, id, { kind: "family", studentId });
      return comment(tx, { schoolId: child.schoolId, userId: ctx.user.id, name: ctx.user.name }, "family", id, body);
    });
    revalidatePath("/family/requests", "layout");
    return out;
  });
}

export async function withdrawRequestAction(studentId: string, id: string) {
  return runAction(async () => {
    const out = await familyRequests(studentId, (tx, child, ctx) => withdraw(tx, { schoolId: child.schoolId, userId: ctx.user.id, name: ctx.user.name }, id, studentId));
    revalidatePath("/family", "layout");
    return out;
  });
}

/* --------------------------------------------------------------- school */

function asHandler<T>(surface: Surface, ip: string | null, fn: (tx: Tx, actor: SchoolActor, timeZone: string) => Promise<T>) {
  const go = (tx: Tx, ctx: { school: { id: string; timeZone: string }; user: { id: string; name: string }; perms: SchoolActor["perms"] }) => {
    if (!ctx.perms.moduleEnabled("requests")) throw Errors.moduleDisabled("Requests");
    return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, surface }, ctx.school.timeZone);
  };
  return surface === "admin" ? withAdmin(go) : withTeacher(go);
}

function refresh(surface: Surface) {
  revalidatePath(`/${surface}`, "layout");
}

export async function startReviewAction(surface: Surface, id: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asHandler(surface, ip, (tx, actor) => startReview(tx, actor, id));
    refresh(surface);
    return out;
  });
}

export async function decideRequestAction(surface: Surface, id: string, input: DecisionInput) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asHandler(surface, ip, (tx, actor, tz) => decide(tx, actor, id, input, todayISO(tz)));
    refresh(surface);
    return out;
  });
}

/** Bulk action on the requests list. */
export async function approveRequestsAction(surface: Surface, ids: string[]) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asHandler(surface, ip, (tx, actor, tz) => approveMany(tx, actor, ids, todayISO(tz)));
    refresh(surface);
    return out;
  });
}

export async function schoolReplyAction(surface: Surface, id: string, body: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asHandler(surface, ip, (tx, actor) => schoolComment(tx, actor, id, body));
    refresh(surface);
    return out;
  });
}

export async function saveRequestTypeAction(id: string | null, input: { name: string; description?: string | null; route: "class_teacher" | "office"; active: boolean }) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await asHandler("admin", ip, (tx, actor) => saveType(tx, actor, id, input));
    revalidatePath("/admin/requests", "layout");
    return out;
  });
}
