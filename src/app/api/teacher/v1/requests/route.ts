import { api, pageParams, toPage } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { schoolList } from "@/server/modules/requests/service";

/**
 * GET /api/teacher/v1/requests?view=open|closed&cursor=&limit= — requests from the teacher's own
 * class (as class teacher): open ones oldest first, closed ones newest first, with `nextCursor`.
 */
export const GET = api({ surface: "teacher" }, async ({ claims, req }) => {
  const view = req.nextUrl.searchParams.get("view") === "closed" ? "closed" : "open";
  const { limit, after } = pageParams(req);
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("requests")) throw Errors.moduleDisabled("Requests");
    const rows = await schoolList(tx, ctx.schoolId, ctx.perms, { view, after }, limit + 1);
    const page = toPage(rows, limit, (r) => [view === "open" ? r.createdAt : r.lastActivityAt, r.id]);
    return { requests: page.items, nextCursor: page.nextCursor };
  });
});
