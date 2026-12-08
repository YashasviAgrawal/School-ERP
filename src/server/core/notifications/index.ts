import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withUser } from "@/server/db/tenant";
import { notificationDeliveries, notifications } from "./schema";

export type Audience = "family" | "teacher" | "admin";
export type Tone = "info" | "success" | "warning" | "danger";

export type NotificationInput = {
  audience: Audience;
  type: string;
  title: string;
  body?: string;
  /** deep link: opens the exact item, on the right child */
  link?: string;
  tone?: Tone;
  data?: Record<string, unknown>;
  /** also send an SMS (urgent notices, if the school allows) */
  sms?: boolean;
};

/**
 * All alerts leave through this one service: in-app inbox now, push/SMS via
 * provider adapters (deliveries are logged in notification_deliveries).
 */
export async function notify(
  tx: Tx,
  schoolId: string,
  recipients: { userId: string; studentId?: string | null; mobile?: string | null }[],
  n: NotificationInput,
) {
  const unique = new Map<string, (typeof recipients)[number]>();
  for (const r of recipients) unique.set(`${r.userId}:${r.studentId ?? ""}`, r);
  const list = [...unique.values()];
  if (!list.length) return 0;
  await tx.insert(notifications).values(
    list.map((r) => ({
      schoolId,
      userId: r.userId,
      studentId: r.studentId ?? null,
      audience: n.audience,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      tone: n.tone ?? "info",
      data: n.data,
    })),
  );
  // Push delivery log (a real push adapter — FCM/web-push — plugs in here).
  await tx.insert(notificationDeliveries).values(
    list.map((r) => ({ schoolId, userId: r.userId, channel: "push" as const, message: `${n.title}${n.body ? ` — ${n.body}` : ""}`.slice(0, 500), status: "sent" as const })),
  );
  if (n.sms) {
    const withMobile = list.filter((r) => r.mobile);
    if (withMobile.length) {
      await tx.insert(notificationDeliveries).values(
        withMobile.map((r) => ({ schoolId, userId: r.userId, channel: "sms" as const, to: r.mobile!, message: `${n.title}${n.body ? `: ${n.body}` : ""}`.slice(0, 300), status: "queued" as const })),
      );
    }
  }
  return list.length;
}

export async function unreadCount(userId: string, audience: Audience, schoolId?: string) {
  const [r] = await withUser(userId, (tx) =>
    tx
      .select({ n: count() })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.audience, audience),
          isNull(notifications.readAt),
          schoolId ? eq(notifications.schoolId, schoolId) : undefined,
        ),
      ),
  );
  return r?.n ?? 0;
}

export async function listInbox(userId: string, audience: Audience, opts: { schoolId?: string; limit?: number } = {}) {
  return withUser(userId, (tx) =>
    tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.audience, audience), opts.schoolId ? eq(notifications.schoolId, opts.schoolId) : undefined))
      .orderBy(desc(notifications.createdAt))
      .limit(opts.limit ?? 50),
  );
}

export async function markRead(userId: string, ids: string[] | "all", audience: Audience) {
  await withUser(userId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.audience, audience),
          isNull(notifications.readAt),
          ids === "all" ? undefined : inArray(notifications.id, ids),
        ),
      ),
  );
}
