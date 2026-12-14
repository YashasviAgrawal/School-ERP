import "server-only";
import type { FeedItem } from "@/components/common/notification-feed";
import { listInbox, type Audience } from "./index";

/** Inbox rows shaped for the client feed. */
export async function loadFeed(userId: string, audience: Audience, opts: { schoolId?: string; childNames?: Map<string, string> } = {}): Promise<FeedItem[]> {
  let rows = await listInbox(userId, audience, { schoolId: opts.schoolId, limit: 100 });
  // Family: only alerts about children still in this login's scope.
  if (opts.childNames) rows = rows.filter((n) => !n.studentId || opts.childNames!.has(n.studentId));
  return rows.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    tone: n.tone,
    createdAt: n.createdAt.toISOString(),
    read: !!n.readAt,
    childName: n.studentId ? (opts.childNames?.get(n.studentId) ?? null) : null,
  }));
}
