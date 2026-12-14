import { and, count, eq, gt, lt } from "drizzle-orm";
import { db } from "@/server/db/client";
import { rateLimitHits } from "./schema";
import { Errors } from "./errors";

/** Sliding window: at most `limit` hits per `windowSec` for a bucket (e.g. "otp:9876543210"). */
export async function rateLimit(bucket: string, limit: number, windowSec: number) {
  const since = new Date(Date.now() - windowSec * 1000);
  const [{ n }] = await db
    .select({ n: count() })
    .from(rateLimitHits)
    .where(and(eq(rateLimitHits.bucket, bucket), gt(rateLimitHits.at, since)));
  if (n >= limit) throw Errors.rateLimited();
  await db.insert(rateLimitHits).values({ bucket });
  // opportunistic cleanup
  if (Math.random() < 0.02) {
    await db.delete(rateLimitHits).where(lt(rateLimitHits.at, new Date(Date.now() - 24 * 3600 * 1000)));
  }
}
