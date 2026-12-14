import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { outboxEvents } from "./schema";
import { handlersFor } from "./bus";
import { registerDrainer } from "./dispatcher-trigger";

const MAX_ATTEMPTS = 5;

/** Process one pending event. Returns false when the outbox is empty. */
async function processOne(): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.platform', 'on', true)`);
    const [ev] = await tx
      .select()
      .from(outboxEvents)
      .where(and(eq(outboxEvents.status, "pending"), lte(outboxEvents.availableAt, sql`now()`)))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!ev) return false;

    // Handlers run under the event's own school scope, never platform scope.
    await tx.execute(sql`select set_config('app.platform', 'off', true), set_config('app.school_id', ${ev.schoolId}, true)`);

    try {
      await tx.transaction(async (sp) => {
        for (const { handler } of handlersFor(ev.name)) {
          await handler({ tx: sp, schoolId: ev.schoolId }, ev.payload as never);
        }
      });
      await tx
        .update(outboxEvents)
        .set({ status: "done", processedAt: new Date(), attempts: ev.attempts + 1 })
        .where(eq(outboxEvents.id, ev.id));
    } catch (err) {
      const attempts = ev.attempts + 1;
      console.error(`[outbox] ${ev.name} failed (attempt ${attempts})`, err);
      await tx
        .update(outboxEvents)
        .set({
          attempts,
          lastError: String(err instanceof Error ? err.message : err).slice(0, 1000),
          status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          availableAt: new Date(Date.now() + 2 ** attempts * 5_000),
        })
        .where(eq(outboxEvents.id, ev.id));
    }
    return true;
  });
}

export async function drainOutbox(max = 200) {
  let n = 0;
  while (n < max && (await processOne())) n++;
  return n;
}

registerDrainer(async () => {
  await drainOutbox();
});
