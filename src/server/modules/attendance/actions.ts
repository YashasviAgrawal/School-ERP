"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { withAdmin } from "@/server/context/admin";
import { withTeacher } from "@/server/context/teacher";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { saveRegister, type SaveInput } from "./service";

/**
 * Save a day's register from the teacher app. `key` is generated on the phone per
 * submission, so a retry after a dropped connection is answered, not saved twice.
 */
export async function saveTeacherAttendanceAction(input: SaveInput, key?: string) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withTeacher((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("attendance")) throw Errors.moduleDisabled("Attendance");
      return once(tx, ctx.user.id, "attendance.save", key, () =>
        saveRegister(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface: "teacher" }, input),
      );
    });
    revalidatePath("/teacher", "layout");
    return out;
  });
}

export async function saveAdminAttendanceAction(input: SaveInput) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      if (!ctx.perms.moduleEnabled("attendance")) throw Errors.moduleDisabled("Attendance");
      return saveRegister(
        tx,
        {
          schoolId: ctx.school.id,
          userId: ctx.user.id,
          name: ctx.user.name,
          ip,
          perms: ctx.perms,
          timeZone: ctx.school.timeZone,
          surface: "admin",
          canEditClosed: ctx.perms.has("session.edit_closed"),
        },
        input,
      );
    });
    revalidatePath("/admin", "layout");
    return out;
  });
}
