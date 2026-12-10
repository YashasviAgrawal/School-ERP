import { asc, eq, sql } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { smsProvider } from "@/server/core/identity/sms";
import { registerJob } from "@/server/jobs";
import { notificationDeliveries } from "./schema";
import { pushDevicesOf, pushToDevice, reaches, type PushDevice } from "./push";

/**
 * Sends what notify() queued: SMS to the mobile, and push to each signed-in phone that has alerts
 * on, in the app the alert is for (a parent alert never shows in the teacher app, and a school's own
 * app only gets that school's alerts). A person with no such phone is marked "skipped": the inbox
 * still has it. A phone whose push service says it's gone is forgotten.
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
    const phones = await pushDevicesOf([...new Set(batch.filter((d) => d.channel === "push" && d.userId).map((d) => d.userId!))]);
    const byUser = new Map<string, PushDevice[]>();
    for (const p of phones) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);

    const one = async (d: (typeof batch)[number]) => {
      let status: "sent" | "failed" | "skipped" = "sent";
      let error: string | null = null;
      try {
        if (d.channel === "sms" && d.to) await smsProvider().send({ to: d.to, text: d.message });
        else if (d.channel === "push") ({ status, error } = await pushOne(d, (d.userId ? byUser.get(d.userId) : undefined) ?? []));
        else status = "skipped";
      } catch (e) {
        status = "failed";
        error = e instanceof Error ? e.message.slice(0, 300) : "Failed";
      }
      await tx.update(notificationDeliveries).set({ status, error, sentAt: sql`now()` }).where(eq(notificationDeliveries.id, d.id));
    };
    // a few at a time: each push is a call to the phone's push service
    for (let i = 0; i < batch.length; i += 10) await Promise.all(batch.slice(i, i + 10).map(one));
    return batch.length;
  });
}

async function pushOne(d: typeof notificationDeliveries.$inferSelect, phones: PushDevice[]): Promise<{ status: "sent" | "failed" | "skipped"; error: string | null }> {
  const to = phones.filter((p) => reaches(p, d));
  if (!to.length) return { status: "skipped", error: null };
  const app = d.audience ?? (to[0].app === "teacher" ? "teacher" : "family");
  const alert = {
    title: d.title ?? d.message,
    body: d.title ? d.body : null,
    url: d.notificationId ? `/${app}/notifications/open/${d.notificationId}` : `/${app}/notifications`,
    tag: d.notificationId ?? d.id,
    urgent: d.urgent,
  };
  const results = await Promise.allSettled(to.map((p) => pushToDevice(p, alert)));
  if (results.some((r) => r.status === "fulfilled" && r.value === "sent")) return { status: "sent", error: null };
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) return { status: "failed", error: failed.reason instanceof Error ? failed.reason.message.slice(0, 300) : "Failed" };
  return { status: "skipped", error: "The phone no longer takes alerts." };
}

registerJob({ name: "notifications.deliver", everyMinutes: 1, run: () => deliverQueued().then(() => undefined) });
