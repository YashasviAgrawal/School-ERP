import { Global, Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import { createDb, createReportDb, type Db, type ReportDb } from "@erp/db";
import { env } from "../config/env";

export const DB = Symbol("DB");
/** The console's read-only, all-schools connection (reports only). */
export const REPORT_DB = Symbol("REPORT_DB");

/**
 * The database for every feature module. School data only through
 * `db.school(schoolId, fn)`, with the school taken from the signed-in
 * person's token (Module 3), never from the request body or query.
 */
@Global()
@Module({
  providers: [
    { provide: DB, useFactory: (): Db => createDb(env().DATABASE_URL, { max: env().DATABASE_POOL_MAX }) },
    {
      provide: REPORT_DB,
      useFactory: (): ReportDb => {
        const log = new Logger("ReportDb");
        return createReportDb(env().DATABASE_REPORT_URL, { onError: (e) => log.warn(`idle connection lost: ${e.message}`) });
      },
    },
  ],
  exports: [DB, REPORT_DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
  ) {}

  async onApplicationShutdown() {
    await Promise.all([this.db.disconnect().catch(() => undefined), this.report.end().catch(() => undefined)]);
  }
}

export type { Db, ReportDb, Tx } from "@erp/db";
