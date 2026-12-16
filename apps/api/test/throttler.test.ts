import { afterAll, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { RedisThrottlerStorage } from "../src/common/throttler.storage";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
const storage = new RedisThrottlerStorage(redis);

afterAll(async () => {
  await redis.quit();
});

describe("rate limit storage (Redis)", () => {
  it("counts hits in a window and blocks once over the limit", async () => {
    const key = `test-${Date.now()}`;
    const first = await storage.increment(key, 10_000, 2, 5_000, "t");
    expect(first).toMatchObject({ totalHits: 1, isBlocked: false });
    expect(first.timeToExpire).toBeGreaterThan(0);
    await storage.increment(key, 10_000, 2, 5_000, "t");
    const third = await storage.increment(key, 10_000, 2, 5_000, "t");
    expect(third.isBlocked).toBe(true);
    expect(third.timeToBlockExpire).toBe(5);
    // while blocked, further hits answer blocked without counting
    const fourth = await storage.increment(key, 10_000, 2, 5_000, "t");
    expect(fourth.isBlocked).toBe(true);
    await redis.del(`erp:rl:t:${key}`, `erp:rl:t:${key}:blocked`);
  });
});
