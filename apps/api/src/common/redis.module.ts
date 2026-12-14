import { Global, Module, type OnApplicationShutdown, Inject } from "@nestjs/common";
import { Redis } from "ioredis";
import { env } from "../config/env";

export const REDIS = Symbol("REDIS");

/** One Redis connection for cache and rate limits. Keys always carry the school id (see keys.ts). */
@Global()
@Module({
  providers: [{ provide: REDIS, useFactory: () => new Redis(env().REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false }) }],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown() {
    await this.redis.quit().catch(() => undefined);
  }
}
