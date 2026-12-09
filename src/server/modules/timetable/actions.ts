"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import { Errors } from "@/server/core/http/errors";
import type { AcademicActor } from "@/server/core/academics/common";
import { clearDay, copyDay, deleteSchedule, saveSchedule, setSlot, type ScheduleInput, type SlotInput } from "./service";

function timetableAction<T>(fn: (tx: Tx, actor: AcademicActor) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("timetable")) throw Errors.moduleDisabled("Timetable");
      assertCan(ctx, "timetable.manage", "change the timetable");
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") });
    });
    revalidatePath("/admin/timetable", "layout");
    return out;
  });
}

export async function saveScheduleAction(input: ScheduleInput) {
  return timetableAction((tx, a) => saveSchedule(tx, a, input));
}
export async function deleteScheduleAction(id: string) {
  return timetableAction((tx, a) => deleteSchedule(tx, a, id));
}
export async function setSlotAction(input: SlotInput) {
  return timetableAction((tx, a) => setSlot(tx, a, input));
}
export async function copyDayAction(input: { sectionId: string; fromDay: number; toDays: number[] }) {
  return timetableAction((tx, a) => copyDay(tx, a, input));
}
export async function clearDayAction(sectionId: string, day: number) {
  return timetableAction((tx, a) => clearDay(tx, a, sectionId, day));
}
