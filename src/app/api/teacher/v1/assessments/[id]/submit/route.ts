import { z } from "zod";
import { api, body } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { actorFrom } from "@/server/modules/assessments/common";
import { entriesInput, saveMarks, submitSheet } from "@/server/modules/assessments/marks";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

const postBody = z.object({ entries: entriesInput.optional() });

/**
 * POST /api/teacher/v1/assessments/{id}/submit — save any last marks sent with it, then
 * submit the sheet. Every student needs a mark, AB or EX. Send an Idempotency-Key.
 */
export const POST = api({ surface: "teacher" }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Marks sheet");
  const input = await body(req, postBody);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
    const actor = actorFrom({ school: { id: ctx.schoolId, timeZone: ctx.timeZone }, user: { id: ctx.userId, name: ctx.name }, perms: ctx.perms }, "teacher", ip);
    const today = todayISO(ctx.timeZone);
    return once(tx, ctx.userId, "marks.submit", key, async () => {
      if (input.entries?.length) await saveMarks(tx, actor, params.id, input.entries, today);
      return submitSheet(tx, actor, params.id, today);
    });
  });
});
