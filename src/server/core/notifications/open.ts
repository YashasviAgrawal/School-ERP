import { and, eq } from "drizzle-orm";
import { withUser } from "@/server/db/tenant";
import { notifications } from "./schema";
import { markRead, type Audience } from "./index";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Opening one of a person's own notifications, from the inbox or from a tap on the phone's alert:
 * it is marked read, and the caller goes to the exact item (on the right child, or in the right
 * school). Someone else's notification, or one for another app, opens nothing.
 */
export async function openNotification(userId: string, surface: Audience, id: string) {
  if (!UUID.test(id)) return null;
  const [n] = await withUser(userId, (tx) =>
    tx
      .select({ id: notifications.id, schoolId: notifications.schoolId, studentId: notifications.studentId, link: notifications.link, audience: notifications.audience })
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .limit(1),
  );
  if (!n || n.audience !== surface) return null;
  await markRead(userId, [n.id], surface);
  return { ...n, link: n.link?.startsWith(`/${surface}`) && !n.link.startsWith("//") ? n.link : null };
}
