import { Inject, Injectable } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import type { Redis } from "ioredis";
import { REDIS } from "./redis.module";

/**
 * Rate-limit counters in Redis, so every API instance shares them (the API is
 * stateless). One counter per key and window; once over the limit the key is
 * blocked for `blockDuration`.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string) {
    const hitKey = `erp:rl:${throttlerName}:${key}`;
    const blockKey = `${hitKey}:blocked`;
    const blockedFor = await this.redis.pttl(blockKey);
    if (blockedFor > 0) {
      return { totalHits: limit + 1, timeToExpire: Math.ceil(blockedFor / 1000), isBlocked: true, timeToBlockExpire: Math.ceil(blockedFor / 1000) };
    }
    const [[, hits], [, left]] = (await this.redis.multi().incr(hitKey).pttl(hitKey).exec()) as [[null, number], [null, number]];
    let expiresIn = left;
    if (left < 0) {
      await this.redis.pexpire(hitKey, ttl);
      expiresIn = ttl;
    }
    let isBlocked = false;
    let timeToBlockExpire = 0;
    if (hits > limit) {
      isBlocked = true;
      timeToBlockExpire = Math.ceil(blockDuration / 1000);
      await this.redis.set(blockKey, "1", "PX", blockDuration);
    }
    return { totalHits: hits, timeToExpire: Math.ceil(expiresIn / 1000), isBlocked, timeToBlockExpire };
  }
}
