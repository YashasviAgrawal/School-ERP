import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { devices } from "@/server/core/identity/schema";
import { smsProvider } from "@/server/core/identity/sms";
import { registerJob } from "@/server/jobs";
import { notificationDeliveries } from "./schema";

/**
 * Push adapter. The console provider logs each push for a device that has a push token;
 * an FCM or web-push provider plugs in here when the native apps ship.
 */
export type PushMessage = { token: string; text: string };
type PushProvider = { send(msg: PushMessage): Promise<void> };

const consolePush: PushProvider = {
  async send(msg) {
    if (process.env.NODE_ENV !== "test") console.log(`[push → ${msg.token.slice(0, 12)}…] ${msg.text}`);
  },
};

export function pushProvider(): PushProvider {
  switch (process.env.PUSH_PROVIDER ?? "console") {
    default:
      return consolePush;
  }
}

/**
 * Sends what notify() queued: SMS to the mobile, push to each signed-in device with a
 * push token. A person with no such device is marked "skipped" (the inbox still has it).
 */
export async function deliverQueued(limit = 500) {
  return withSystem(async (tx) => {
    const batch = await tx
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.status, "queued"))
      .orderBy(asc(notificationDeliveries.createdAt))
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!batch.length) return 0;
    const pushUsers = [...new Set(batch.filter((d) => d.channel === "push" && d.userId).map((d) => d.userId!))];
    const tokens = pushUsers.length
      ? await tx
          .select({ userId: devices.userId, token: devices.pushToken })
          .from(devices)
          .where(and(inArray(devices.userId, pushUsers), isNotNull(devices.pushToken), isNull(devices.revokedAt)))
      : [];
    const byUser = new Map<string, string[]>();
    for (const t of tokens) byUser.set(t.userId, [...(byUser.get(t.userId) ?? []), t.token!]);
    for (const d of batch) {
      let status: "sent" | "failed" | "skipped" = "sent";
      let error: string | null = null;
      try {
        if (d.channel === "sms" && d.to) await smsProvider().send({ to: d.to, text: d.message });
        else if (d.channel === "push") {
          const list = d.userId ? (byUser.get(d.userId) ?? []) : [];
          if (!list.length) status = "skipped";
          for (const token of list) await pushProvider().send({ token, text: d.message });
        } else status = "skipped";
      } catch (e) {
        status = "failed";
        error = e instanceof Error ? e.message.slice(0, 300) : "Failed";
      }
      await tx.update(notificationDeliveries).set({ status, error, sentAt: sql`now()` }).where(eq(notificationDeliveries.id, d.id));
    }
    return batch.length;
  });
}

registerJob({ name: "notifications.deliver", everyMinutes: 1, run: () => deliverQueued().then(() => undefined) });
