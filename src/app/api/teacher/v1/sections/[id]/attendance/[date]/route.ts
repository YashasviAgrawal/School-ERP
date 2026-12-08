import { z } from "zod";
import { api, body } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { getRegister, saveRegister } from "@/server/modules/attendance/service";
import { registerView } from "@/server/modules/attendance/view";
import { ATTENDANCE_STATUSES } from "@/server/modules/attendance/schema";
import { isISODate } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

function target(params: Record<string, string>) {
  if (!isUuid(params.id)) throw Errors.notFound("Class");
  if (!isISODate(params.date)) throw Errors.validation("Use a date like 2026-12-08.");
  return { sectionId: params.id, date: params.date };
}

/** GET /api/teacher/v1/sections/{id}/attendance/{date} — the register: students, statuses, whether it can be saved and why not. */
export const GET = api({ surface: "teacher" }, async ({ claims, params }) => {
  const { sectionId, date } = target(params);
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("attendance")) throw Errors.moduleDisabled("Attendance");
    return registerView(await getRegister(tx, { schoolId: ctx.schoolId, perms: ctx.perms, timeZone: ctx.timeZone, canEditClosed: false }, sectionId, date));
  });
});

const putBody = z.object({
  entries: z.array(z.object({ studentId: z.string(), status: z.enum(ATTENDANCE_STATUSES), note: z.string().nullish() })),
  reason: z.string().nullish(),
});

/**
 * PUT /api/teacher/v1/sections/{id}/attendance/{date} — save the register. Send an
 * Idempotency-Key header (one per submission): a retry after a dropped connection gets
 * the first answer back instead of saving twice.
 */
export const PUT = api({ surface: "teacher" }, async ({ claims, params, req, ip }) => {
  const { sectionId, date } = target(params);
  const input = await body(req, putBody);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("attendance")) throw Errors.moduleDisabled("Attendance");
    return once(tx, ctx.userId, "attendance.save", key, () =>
      saveRegister(tx, { schoolId: ctx.schoolId, userId: ctx.userId, name: ctx.name, ip, perms: ctx.perms, timeZone: ctx.timeZone, surface: "teacher" }, { sectionId, date, ...input }),
    );
  });
});
