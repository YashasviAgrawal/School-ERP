import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { createDb, type Db } from "@erp/db";
import { env } from "../config/env";

export const DB = Symbol("DB");

/**
 * The database for every feature module. School data only through
 * `db.school(schoolId, fn)`, with the school taken from the signed-in
 * person's token (Module 3), never from the request body or query.
 */
@Global()
@Module({
  providers: [{ provide: DB, useFactory: (): Db => createDb(env().DATABASE_URL, { max: env().DATABASE_POOL_MAX }) }],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  async onApplicationShutdown() {
    await this.db.disconnect().catch(() => undefined);
  }
}

export type { Db, Tx } from "@erp/db";
