import { eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { AppError, Errors } from "./errors";
import { idempotencyKeys } from "./schema";

/**
 * Run a write once per client key: a phone that retries after losing the network gets the
 * first answer back instead of saving twice. Keys are per user, so two people can't collide.
 */
export async function once<T>(tx: Tx, userId: string, route: string, key: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (!key) return fn();
  if (!/^[A-Za-z0-9._:-]{8,100}$/.test(key)) throw Errors.validation("Idempotency key must be 8–100 letters, digits or - _ . :");
  const scoped = `${userId}:${key}`;
  const [hit] = await tx.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, scoped));
  if (hit) {
    if (hit.route !== route) throw new AppError("IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.", 409);
    return hit.response as T;
  }
  const out = await fn();
  await tx.insert(idempotencyKeys).values({ key: scoped, userId, route, statusCode: 200, response: (out ?? null) as never });
  return out;
}
