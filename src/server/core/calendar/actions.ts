"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import type { AcademicActor } from "@/server/core/academics/common";
import { createEvent, deleteEvent, updateEvent, type EventInput } from "./index";

function calendarAction<T>(fn: (tx: Tx, actor: AcademicActor) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      assertCan(ctx, "calendar.manage", "manage the academic calendar");
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") });
    });
    revalidatePath("/admin", "layout");
    revalidatePath("/teacher", "layout");
    revalidatePath("/family", "layout");
    return out;
  });
}

export async function createEventAction(input: EventInput) {
  return calendarAction((tx, a) => createEvent(tx, a, input));
}
export async function updateEventAction(id: string, input: EventInput) {
  return calendarAction((tx, a) => updateEvent(tx, a, id, input));
}
export async function deleteEventAction(id: string) {
  return calendarAction((tx, a) => deleteEvent(tx, a, id));
}
