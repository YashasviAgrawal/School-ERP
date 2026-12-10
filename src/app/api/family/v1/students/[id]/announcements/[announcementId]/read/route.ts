import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { acknowledgeNotice, inbox, markNoticeRead } from "@/server/modules/announcements/service";
import { isUuid } from "@/lib/utils";
import { familyBodies } from "@/server/api/contract/family";

/**
 * POST /api/family/v1/students/{id}/announcements/{announcementId}/read { acknowledge? } —
 * the parent opened the notice (and, when it asks for one, tapped "Acknowledge").
 */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id) || !isUuid(params.announcementId)) throw Errors.notFound("Notice");
  const input = await body(req, familyBodies.readNotice);
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    const [notice] = await inbox(tx, schoolId, { userId: claims!.sub, role: "family", studentId: params.id }, { id: params.announcementId, limit: 1 });
    if (!notice) throw Errors.notFound("Notice");
    if (input.acknowledge) return acknowledgeNotice(tx, schoolId, claims!.sub, params.announcementId);
    await markNoticeRead(tx, schoolId, claims!.sub, "family", params.announcementId);
    return { read: true };
  });
});
