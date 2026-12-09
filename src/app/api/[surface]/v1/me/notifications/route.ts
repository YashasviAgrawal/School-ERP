import { z } from "zod";
import { api, body, pageParams, toPage } from "@/server/http/api";
import { verifyAccessToken } from "@/server/core/identity/tokens";
import { Errors } from "@/server/core/http/errors";
import { listInbox, markRead, unreadCount, type Audience } from "@/server/core/notifications";

const SURFACES = ["admin", "teacher", "family"] as const;

async function who(surface: string, auth: string | null) {
  if (!(SURFACES as readonly string[]).includes(surface)) throw Errors.notFound("Inbox");
  const claims = await verifyAccessToken(auth?.replace(/^Bearer\s+/i, ""), surface as Audience);
  if (!claims) throw Errors.unauthenticated();
  // A school app sees its school's alerts; the common parent app sees every school's.
  return { claims, audience: surface as Audience, schoolId: surface === "family" ? undefined : claims.sch };
}

/**
 * GET /api/{surface}/v1/me/notifications?cursor=&limit= — the inbox, newest first (50 a page,
 * at most 100), the unread count, and `nextCursor` for the next page (null at the end).
 * Each item has a deep link to the exact item; family items name the child.
 */
export const GET = api({}, async ({ params, req }) => {
  const { claims, audience, schoolId } = await who(params.surface, req.headers.get("authorization"));
  const { limit, after } = pageParams(req, 100, 50);
  const [rows, unread] = await Promise.all([listInbox(claims.sub, audience, { schoolId, limit: limit + 1, after }), unreadCount(claims.sub, audience, schoolId)]);
  const page = toPage(rows, limit, (n) => [n.createdAt, n.id]);
  const allowed = new Set(claims.stu ?? []);
  return {
    unread,
    items: page.items
      .filter((n) => audience !== "family" || !n.studentId || allowed.has(n.studentId))
      .map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, tone: n.tone, studentId: n.studentId, read: !!n.readAt, createdAt: n.createdAt.toISOString() })),
    nextCursor: page.nextCursor,
  };
});

/** POST /api/{surface}/v1/me/notifications { read: [ids] | "all" } — mark as read. */
export const POST = api({}, async ({ params, req }) => {
  const { claims, audience } = await who(params.surface, req.headers.get("authorization"));
  const input = await body(req, z.object({ read: z.union([z.literal("all"), z.array(z.string().uuid()).min(1).max(200)]) }));
  await markRead(claims.sub, input.read, audience);
  return { ok: true };
});
