import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withUser } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { notificationDeliveries, notificationPreferences, notifications, NOTIFICATION_CATEGORIES, type NotificationCategory } from "./schema";

export { NOTIFICATION_CATEGORIES, type NotificationCategory };

export type Audience = "family" | "teacher" | "admin";
export type Tone = "info" | "success" | "warning" | "danger";

export type NotificationInput = {
  audience: Audience;
  type: string;
  title: string;
  body?: string;
  /** the same message in Hindi, for people who chose Hindi */
  hi?: { title: string; body?: string };
  /** deep link: opens the exact item, on the right child */
  link?: string;
  tone?: Tone;
  data?: Record<string, unknown>;
  /** also send an SMS (urgent notices, if the school allows) */
  sms?: boolean;
  /** absence alerts and urgent notices: sent even when the category is muted */
  important?: boolean;
};

/** Which switch in "Notification settings" a type falls under (null: always on). */
export function categoryOf(type: string): NotificationCategory | null {
  const head = type.split(".")[0];
  switch (head) {
    case "attendance":
      return "attendance";
    case "diary":
      return "diary";
    case "results":
    case "marks":
      return "results";
    case "announcement":
      return "notices";
    case "request":
      return "requests";
    case "calendar":
    case "exams":
    case "test":
      return "calendar";
    case "fees":
      return "fees";
    default:
      return null;
  }
}

async function profiles(tx: Tx, userIds: string[]) {
  const out = new Map<string, { lang: "en" | "hi"; mobile: string | null; muted: Set<string> }>();
  for (let i = 0; i < userIds.length; i += 5000) {
    const ids = userIds.slice(i, i + 5000);
    const [people, prefs] = await Promise.all([
      tx.select({ id: users.id, lang: users.preferredLanguage, mobile: users.mobile }).from(users).where(inArray(users.id, ids)),
      tx.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, ids)),
    ]);
    const muted = new Map(prefs.map((p) => [p.userId, new Set<string>(p.muted)]));
    for (const p of people) out.set(p.id, { lang: p.lang, mobile: p.mobile, muted: muted.get(p.id) ?? new Set() });
  }
  return out;
}

/**
 * All alerts leave through this one service: the in-app inbox always, a push unless the
 * person muted that kind of alert, and an SMS when asked (urgent notices). Each person
 * gets the message in the language they chose. Push and SMS go through the provider
 * adapters; every delivery is logged in notification_deliveries.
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
  const who = await profiles(tx, [...new Set(list.map((r) => r.userId))]);
  const text = (userId: string) => (n.hi && who.get(userId)?.lang === "hi" ? { title: n.hi.title, body: n.hi.body ?? n.body } : { title: n.title, body: n.body });
  // the first inbox item per person: what a tap on the push opens
  const opens = new Map<string, string>();
  for (let i = 0; i < list.length; i += 1000) {
    const rows = await tx
      .insert(notifications)
      .values(
        list.slice(i, i + 1000).map((r) => ({
          schoolId,
          userId: r.userId,
          studentId: r.studentId ?? null,
          audience: n.audience,
          type: n.type,
          ...text(r.userId),
          link: n.link,
          tone: n.tone ?? "info",
          data: n.data,
        })),
      )
      .returning({ id: notifications.id, userId: notifications.userId });
    for (const r of rows) if (!opens.has(r.userId)) opens.set(r.userId, r.id);
  }
  // Push (one per person, however many children it is about), unless muted.
  const category = categoryOf(n.type);
  const pushTo = [...new Set(list.map((r) => r.userId))].filter((u) => n.important || !category || !who.get(u)?.muted.has(category));
  for (let i = 0; i < pushTo.length; i += 1000)
    await tx.insert(notificationDeliveries).values(
      pushTo.slice(i, i + 1000).map((userId) => {
        const t = text(userId);
        return {
          schoolId,
          userId,
          channel: "push" as const,
          message: `${t.title}${t.body ? ` — ${t.body}` : ""}`.slice(0, 500),
          title: t.title.slice(0, 200),
          body: t.body ? t.body.slice(0, 500) : null,
          audience: n.audience,
          notificationId: opens.get(userId) ?? null,
          urgent: Boolean(n.important),
          status: "queued" as const,
        };
      }),
    );
  if (n.sms) {
    const seen = new Set<string>();
    const sms: (typeof notificationDeliveries.$inferInsert)[] = [];
    for (const r of list) {
      const mobile = r.mobile ?? who.get(r.userId)?.mobile;
      if (!mobile || seen.has(mobile)) continue;
      seen.add(mobile);
      const t = text(r.userId);
      sms.push({ schoolId, userId: r.userId, channel: "sms", to: mobile, message: `${t.title}${t.body ? `: ${t.body}` : ""}`.slice(0, 300), status: "queued" });
    }
    for (let i = 0; i < sms.length; i += 1000) await tx.insert(notificationDeliveries).values(sms.slice(i, i + 1000));
  }
  return list.length;
}

/** A person's notification settings (the inbox keeps everything; muting stops the push). */
export async function getPreferences(tx: Tx, userId: string) {
  const [u] = await tx.select({ lang: users.preferredLanguage }).from(users).where(eq(users.id, userId));
  const [p] = await tx.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId));
  return { language: u?.lang ?? "en", muted: (p?.muted ?? []) as NotificationCategory[] };
}

export async function savePreferences(tx: Tx, userId: string, input: { language?: "en" | "hi"; muted?: NotificationCategory[] }) {
  if (input.language) await tx.update(users).set({ preferredLanguage: input.language }).where(eq(users.id, userId));
  if (input.muted) {
    const muted = [...new Set(input.muted.filter((c) => (NOTIFICATION_CATEGORIES as readonly string[]).includes(c)))];
    await tx.insert(notificationPreferences).values({ userId, muted }).onConflictDoUpdate({ target: notificationPreferences.userId, set: { muted } });
  }
  return getPreferences(tx, userId);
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

/** Newest first. `after`: the last item of the previous page (keyset paging for the apps). */
export async function listInbox(userId: string, audience: Audience, opts: { schoolId?: string; limit?: number; after?: { at: string; id: string } | null } = {}) {
  return withUser(userId, (tx) =>
    tx
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.audience, audience),
          opts.schoolId ? eq(notifications.schoolId, opts.schoolId) : undefined,
          opts.after ? sql`(date_trunc('milliseconds', ${notifications.createdAt}), ${notifications.id}) < (${opts.after.at}::timestamptz, ${opts.after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(sql`date_trunc('milliseconds', ${notifications.createdAt})`), desc(notifications.id))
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
