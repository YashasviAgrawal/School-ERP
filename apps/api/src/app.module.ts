import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { Redis } from "ioredis";
import { LoggerModule } from "nestjs-pino";
import { env } from "./config/env";
import { ErrorFilter } from "./common/error.filter";
import { RedisThrottlerStorage } from "./common/throttler.storage";
import { REDIS, RedisModule } from "./common/redis.module";
import { DbModule } from "./db/db.module";
import { FilesModule } from "./files/files.module";
import { HealthModule } from "./health/health.module";
import { JobsModule } from "./jobs/jobs.module";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env().LOG_LEVEL,
        // one id per request, echoed back so support can find the log line
        genReqId: (req, res) => {
          const given = req.headers["x-request-id"];
          const id = typeof given === "string" && /^[\w-]{8,64}$/.test(given) ? given : randomUUID();
          res.setHeader("x-request-id", id);
          return id;
        },
        // every line carries the school, so one school's issues can be filtered
        customProps: (req) => {
          const auth = (req as { auth?: { sid?: string | null; role?: string } }).auth;
          return { schoolId: auth?.sid ?? null, role: auth?.role ?? null };
        },
        redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
        autoLogging: { ignore: (req) => req.url === "/api/v2/health" },
        transport: env().NODE_ENV === "development" ? { target: "pino/file", options: { destination: 1 } } : undefined,
      },
    }),
    RedisModule,
    DbModule,
    // 300 requests a minute per client by default; sign-in routes set tighter limits (Module 3)
    ThrottlerModule.forRootAsync({
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: "default", ttl: 60_000, limit: 300 }],
        storage: new RedisThrottlerStorage(redis),
      }),
      inject: [REDIS],
    }),
    JobsModule,
    FilesModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ErrorFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
