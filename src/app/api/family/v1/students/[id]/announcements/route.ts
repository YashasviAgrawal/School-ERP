import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { inbox, unreadNotices } from "@/server/modules/announcements/service";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/announcements — notices about this child, newest first. */
export const GET = api({ surface: "family" }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("announcements")) throw Errors.moduleDisabled("Announcements");
    const who = { userId: claims!.sub, role: "family" as const, studentId: params.id };
    const [notices, unread] = await Promise.all([inbox(tx, schoolId, who), unreadNotices(tx, schoolId, who)]);
    return { unread, notices };
  });
});
