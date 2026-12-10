import type { Tx } from "@/server/db/client";
import { outboxEvents } from "./schema";
import type { EventMap, EventName } from "./bus";
import { markOutboxPending } from "./dispatcher-trigger";

/** Write an event to the outbox inside the caller's transaction. */
export async function emit<N extends EventName>(tx: Tx, schoolId: string, name: N, payload: EventMap[N]) {
  await tx.insert(outboxEvents).values({ schoolId, name, payload: payload as Record<string, unknown> });
  markOutboxPending();
}
