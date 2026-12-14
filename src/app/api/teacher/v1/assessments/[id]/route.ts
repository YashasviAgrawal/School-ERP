import { api } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { actorFrom } from "@/server/modules/assessments/common";
import { marksSheet } from "@/server/modules/assessments/marks";
import { sheetView } from "@/server/modules/assessments/view";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/** GET /api/teacher/v1/assessments/{id} — the marks sheet: students, marks, and what this teacher can do next. */
export const GET = api({ surface: "teacher" }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Marks sheet");
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
    const actor = actorFrom({ school: { id: ctx.schoolId, timeZone: ctx.timeZone }, user: { id: ctx.userId, name: ctx.name }, perms: ctx.perms }, "teacher");
    return sheetView(await marksSheet(tx, actor, params.id, todayISO(ctx.timeZone)));
  });
});
