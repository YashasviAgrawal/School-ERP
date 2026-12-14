import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { env } from "../config/env";

export const PG = Symbol("PG");

/**
 * A small Postgres pool for health checks. Feature data goes through the
 * Prisma client in @erp/db (Module 2), which sets the school context first.
 */
@Global()
@Module({
  providers: [{ provide: PG, useFactory: () => new Pool({ connectionString: env().DATABASE_URL, max: 2, connectionTimeoutMillis: 2000 }) }],
  exports: [PG],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end().catch(() => undefined);
  }
}
