import { Controller, Get, Inject } from "@nestjs/common";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { SkipThrottle } from "@nestjs/throttler";
import type { HealthResponse } from "@erp/contracts";
import { PG } from "../common/database.module";
import { REDIS } from "../common/redis.module";
import { env } from "../config/env";
import { HEARTBEAT_KEY } from "../worker/heartbeat";

async function timed(fn: () => Promise<unknown>) {
  const t = performance.now();
  try {
    await fn();
    return { ok: true, ms: Math.round(performance.now() - t) };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - t) };
  }
}

/** For the uptime check: answers 200 with each dependency's state. */
@SkipThrottle()
@Controller("health")
export class HealthController {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PG) private readonly pg: Pool,
  ) {}

  @Get()
  async health(): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([timed(() => this.pg.query("select 1")), timed(() => this.redis.ping())]);
    const checks: HealthResponse["checks"] = { db, redis };
    // the worker writes a heartbeat each minute; older than 3 minutes means it isn't running
    const beat = Number((await this.redis.get(HEARTBEAT_KEY).catch(() => null)) ?? 0);
    const worker = { ok: Date.now() - beat < 180_000, ms: beat ? Date.now() - beat : -1 };
    const status = db.ok && redis.ok ? "ok" : "degraded";
    return { status, version: env().APP_VERSION, checks: { ...checks, worker } };
  }
}
