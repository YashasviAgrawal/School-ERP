import { z } from "zod";
import { api, body } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { actorFrom } from "@/server/modules/assessments/common";
import { entriesInput, saveMarks } from "@/server/modules/assessments/marks";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

const putBody = z.object({ entries: entriesInput, reason: z.string().nullish() });

/**
 * PUT /api/teacher/v1/assessments/{id}/marks — save some or all marks (autosave). Each entry
 * is a number, or flag "AB" (absent) / "EX" (exempt). After results are out, a change needs
 * a reason. Send an Idempotency-Key to make retries safe.
 */
export const PUT = api({ surface: "teacher" }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Marks sheet");
  const input = await body(req, putBody);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
    const actor = actorFrom({ school: { id: ctx.schoolId, timeZone: ctx.timeZone }, user: { id: ctx.userId, name: ctx.name }, perms: ctx.perms }, "teacher", ip);
    return once(tx, ctx.userId, "marks.save", key, () => saveMarks(tx, actor, params.id, input.entries, todayISO(ctx.timeZone), { reason: input.reason }));
  });
});
