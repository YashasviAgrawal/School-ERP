import { api, body } from "@/server/http/api";
import { acknowledgeNotice, noticeFor, noticeStatus } from "@/server/core/privacy/service";
import { familyBodies } from "@/server/api/contract/family";

/**
 * GET /api/family/v1/me/privacy?lang=hi — the privacy notice for this login,
 * naming the schools its children study in, and whether this version was read.
 * Apps show it on first login and keep it under Settings.
 */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, req, lang }) => {
  // ?lang wins, then Accept-Language, then the parent's own language setting
  const asked = req.nextUrl.searchParams.get("lang") ?? (req.headers.has("accept-language") ? lang : null);
  const language = asked === "hi" ? "hi" : asked === "en" ? "en" : undefined;
  const [notice, status] = await Promise.all([noticeFor(claims!.sub, claims!.stu ?? [], language), noticeStatus(claims!.sub)]);
  return { notice, ...status };
});


/** POST /api/family/v1/me/privacy { version } — the parent tapped "I understand". */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, req, ip }) => {
  const { version } = await body(req, familyBodies.acknowledgePrivacy);
  return acknowledgeNotice(claims!.sub, claims!.stu ?? [], version, { surface: "family", ip });
});
