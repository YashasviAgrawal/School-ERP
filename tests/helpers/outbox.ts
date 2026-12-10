import { and, count, eq, lte, sql } from "drizzle-orm";
import { drainOutbox as drainOnce } from "@/server/core/events/dispatcher";
import { outboxEvents } from "@/server/core/events/schema";
import { withSystem } from "@/server/db/tenant";

/**
 * Run every due outbox event, and wait for ones another test file's drain is already running.
 * Test files run in parallel against one outbox, and an event being handled elsewhere is skipped
 * (`skip locked`) until that handler commits, so draining once can return before this file's
 * events are done.
 */
export async function drainOutbox(timeoutMs = 10_000) {
  const until = Date.now() + timeoutMs;
  let n = 0;
  for (;;) {
    n += await drainOnce();
    const [{ due }] = await withSystem((tx) =>
      tx
        .select({ due: count() })
        .from(outboxEvents)
        .where(and(eq(outboxEvents.status, "pending"), lte(outboxEvents.availableAt, sql`now()`))),
    );
    if (!due || Date.now() > until) return n;
    await new Promise((r) => setTimeout(r, 25));
  }
}
