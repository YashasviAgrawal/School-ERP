"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withChild, type Child, type FamilyContext } from "@/server/context/family";
import { Errors } from "@/server/core/http/errors";
import type { Tx } from "@/server/db/client";
import { setPassword, turnOff } from "./student-login";

/** A parent of a child at the school this year; never the student's own login. */
function asParent<T>(studentId: string, fn: (tx: Tx, child: Child, ctx: FamilyContext) => Promise<T>) {
  return withChild(studentId, (tx, child, ctx) => {
    if (ctx.student) throw Errors.forbidden("manage a student login from a student login");
    if (child.readOnly) throw Errors.forbidden(child.pastYear ? "change a past school year" : "set up a login for a former student");
    return fn(tx, child, ctx);
  });
}

/** Set or change the child's own password (doc: "Admission number + password set by the parent"). */
export async function setStudentPasswordAction(studentId: string, password: string) {
  const res = await runAction(async () => {
    const { ip } = await requestMeta();
    return asParent(studentId, (tx, child, ctx) => setPassword(tx, { userId: ctx.user.id, name: ctx.user.name, surface: "family", ip }, child.schoolId, studentId, password));
  });
  if (res.ok) revalidatePath(`/family/child/${studentId}`);
  return res;
}

export async function turnOffStudentLoginAction(studentId: string) {
  const res = await runAction(async () => {
    const { ip } = await requestMeta();
    return asParent(studentId, (tx, child, ctx) => turnOff(tx, { userId: ctx.user.id, name: ctx.user.name, surface: "family", ip }, child.schoolId, studentId));
  });
  if (res.ok) revalidatePath(`/family/child/${studentId}`);
  return res;
}
