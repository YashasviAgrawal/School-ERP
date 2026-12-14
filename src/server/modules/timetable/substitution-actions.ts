"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import { Errors } from "@/server/core/http/errors";
import type { AcademicActor } from "@/server/core/academics/common";
import { todayISO } from "@/lib/dates";
import { assignCover, autoCover, markAway, removeAway, removeCover, setRegisterCover, type AwayInput, type CoverInput, type RegisterCoverInput } from "./substitution";

function coverAction<T>(fn: (tx: Tx, actor: AcademicActor, today: string) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("timetable")) throw Errors.moduleDisabled("Timetable");
      assertCan(ctx, "timetable.substitute", "arrange substitute teachers");
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, canEditClosed: ctx.perms.has("session.edit_closed") }, todayISO(ctx.school.timeZone));
    });
    revalidatePath("/admin/timetable/substitutions");
    return out;
  });
}

export async function markAwayAction(input: AwayInput) {
  return coverAction((tx, a, today) => markAway(tx, a, input, today));
}
export async function removeAwayAction(absenceId: string) {
  return coverAction((tx, a, today) => removeAway(tx, a, absenceId, today));
}
export async function assignCoverAction(input: CoverInput) {
  return coverAction((tx, a, today) => assignCover(tx, a, input, today));
}
export async function removeCoverAction(substitutionId: string) {
  return coverAction((tx, a, today) => removeCover(tx, a, substitutionId, today));
}
export async function autoCoverAction(date: string) {
  return coverAction((tx, a, today) => autoCover(tx, a, date, today));
}
export async function setRegisterCoverAction(input: RegisterCoverInput) {
  return coverAction((tx, a, today) => setRegisterCover(tx, a, input, today));
}
