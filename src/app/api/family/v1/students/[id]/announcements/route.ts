import { api, pageParams, toPage } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { inbox, unreadNotices } from "@/server/modules/announcements/service";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/**
 * GET /api/family/v1/students/{id}/announcements?cursor=&limit= — notices about this child,
 * newest first (25 a page), the unread count, and `nextCursor` (null at the end). This school
 * year's notices; `?session=` lists a past year's.
 */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const { limit, after } = pageParams(req);
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("announcements")) throw Errors.moduleDisabled("Announcements");
    const who = { userId: claims!.sub, role: "family" as const, studentId: params.id };
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), todayISO());
    const [rows, unread] = await Promise.all([inbox(tx, schoolId, who, { limit: limit + 1, after, sessionId: y?.sessionId }), unreadNotices(tx, schoolId, who)]);
    const page = toPage(rows, limit, (n) => [n.publishedAt, n.id]);
    return { schoolYear: yearJson(y), unread, notices: page.items, nextCursor: page.nextCursor };
  });
});
