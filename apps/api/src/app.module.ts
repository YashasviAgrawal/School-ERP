import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { Redis } from "ioredis";
import { LoggerModule } from "nestjs-pino";
import { env } from "./config/env";
import { ErrorFilter } from "./common/error.filter";
import { IdempotencyInterceptor } from "./common/idempotency";
import { ExportLogInterceptor } from "./common/export-log";
import { RedisThrottlerStorage } from "./common/throttler.storage";
import { REDIS, RedisModule } from "./common/redis.module";
import { AuthGuard } from "./auth/auth.guard";
import { AuthModule } from "./auth/auth.module";
import { ConsoleModule } from "./console/console.controller";
import { DbModule } from "./db/db.module";
import { FilesModule } from "./files/files.module";
import { HealthModule } from "./health/health.module";
import { AppReleasesModule } from "./app-releases/app-releases.controller";
import { JobsModule } from "./jobs/jobs.module";
import { SmsModule } from "./notify/sms";
import { RolesModule } from "./roles/roles.controller";
import { AcademicsModule } from "./academics/academics.controller";
import { PeopleModule } from "./people/people.controller";
import { AttendanceModule } from "./attendance/attendance.controller";
import { NoticesModule } from "./notices/notices.controller";
import { TimetableModule } from "./timetable/timetable.controller";
import { SyllabusModule } from "./syllabus/syllabus.controller";
import { CalendarModule } from "./calendar/calendar.controller";
import { CoverModule } from "./cover/cover.controller";
import { LinkChildModule } from "./link-child/link-child.controller";
import { ExamsModule } from "./exams/exams.controller";
import { FeesModule } from "./fees/fees.controller";
import { AccessLogModule } from "./privacy/access-log.service";
import { PrivacyModule } from "./privacy/privacy.controller";
import { SchoolProfileModule } from "./school/school-profile.controller";
import { RequestsModule } from "./requests/requests.controller";
import { DashboardModule } from "./school/dashboard.controller";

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
          const auth = (req as { auth?: { kind: string; schoolId?: string; roleKey?: string | null; role?: string } }).auth;
          if (!auth) return { schoolId: null, role: null };
          return auth.kind === "platform" ? { schoolId: null, role: `platform:${auth.role}` } : { schoolId: auth.schoolId ?? null, role: auth.roleKey ?? "custom" };
        },
        redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
        autoLogging: { ignore: (req) => req.url === "/api/v2/health" },
        transport: env().NODE_ENV === "development" ? { target: "pino/file", options: { destination: 1 } } : undefined,
      },
    }),
    RedisModule,
    DbModule,
    // 300 requests a minute per client by default; sign-in routes set tighter limits
    ThrottlerModule.forRootAsync({
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: "default", ttl: 60_000, limit: 300 }],
        storage: new RedisThrottlerStorage(redis),
      }),
      inject: [REDIS],
    }),
    SmsModule,
    AuthModule,
    RolesModule,
    ConsoleModule,
    AcademicsModule,
    PeopleModule,
    NoticesModule,
    TimetableModule,
    AttendanceModule,
    SyllabusModule,
    ExamsModule,
    CalendarModule,
    CoverModule,
    LinkChildModule,
    FeesModule,
    RequestsModule,
    DashboardModule,
    AccessLogModule,
    PrivacyModule,
    SchoolProfileModule,
    JobsModule,
    FilesModule,
    HealthModule,
    AppReleasesModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ErrorFilter },
    // rate limits first, then who may call the route (every route declares it)
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: ExportLogInterceptor },
    // a submit sent again with its Idempotency-Key gets the first answer, not a second save
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule {}
