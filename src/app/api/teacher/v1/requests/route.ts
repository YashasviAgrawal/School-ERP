import { api } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { schoolList } from "@/server/modules/requests/service";

/** GET /api/teacher/v1/requests?view=open|closed — requests from the teacher's own class (as class teacher). */
export const GET = api({ surface: "teacher" }, async ({ claims, req }) => {
  const view = new URL(req.url).searchParams.get("view") === "closed" ? "closed" : "open";
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("requests")) throw Errors.moduleDisabled("Requests");
    return { requests: await schoolList(tx, ctx.schoolId, ctx.perms, { view }) };
  });
});
