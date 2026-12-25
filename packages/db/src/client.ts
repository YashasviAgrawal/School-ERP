import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";
import type { Prisma } from "./generated/prisma/client.js";

/** What a service works with inside a school (or platform) transaction. */
export type Tx = Prisma.TransactionClient;

export type SchoolContext = {
  /** the person acting, kept in app.user_id for triggers and logs */
  userId?: string | null;
  /** abort the transaction after this many milliseconds (default 15 s) */
  timeoutMs?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MissingSchoolError extends Error {
  constructor(what: unknown) {
    super(`A school transaction needs the school's id; got ${JSON.stringify(what)}`);
    this.name = "MissingSchoolError";
  }
}

export type DbOptions = {
  /** most connections this process opens (default 10) */
  max?: number;
  /** log every SQL statement (development) */
  logQueries?: boolean;
};

/**
 * The database for the API and the worker. All school data is reached
 * through `school(id, fn)`: one transaction that first tells Postgres which
 * school it is for (set_config('app.school_id', id, true), local to the
 * transaction), so row-level security shows and accepts only that school's
 * rows, whatever the service code asks for. Connect with the app role
 * (DATABASE_URL, no BYPASSRLS).
 */
export function createDb(connectionString: string, opts: DbOptions = {}) {
  const adapter = new PrismaPg({ connectionString, max: opts.max ?? 10 });
  const prisma = new PrismaClient({ adapter, log: opts.logQueries ? ["query", "warn", "error"] : ["warn", "error"] });

  async function school<T>(schoolId: string, fn: (tx: Tx) => Promise<T>, ctx: SchoolContext = {}): Promise<T> {
    if (typeof schoolId !== "string" || !UUID.test(schoolId)) throw new MissingSchoolError(schoolId);
    const userId = ctx.userId && UUID.test(ctx.userId) ? ctx.userId : "";
    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`select set_config('app.school_id', ${schoolId}, true), set_config('app.user_id', ${userId}, true)`;
        return fn(tx);
      },
      { timeout: ctx.timeoutMs ?? 15_000, maxWait: 5_000 },
    );
  }

  /**
   * The signed-in person before a school is chosen: no school in the
   * context, only app.user_id. School tables then show nothing, except the
   * person's own memberships and their roles (read-only), which the school
   * picker needs.
   */
  async function user<T>(userId: string, fn: (tx: Tx) => Promise<T>, timeoutMs = 15_000): Promise<T> {
    if (typeof userId !== "string" || !UUID.test(userId)) throw new Error(`db.user() needs the person's id; got ${JSON.stringify(userId)}`);
    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`select set_config('app.school_id', '', true), set_config('app.user_id', ${userId}, true)`;
        return fn(tx);
      },
      { timeout: timeoutMs, maxWait: 5_000 },
    );
  }

  /**
   * Platform tables (plans, schools, platform users) without a school.
   * School tables answer nothing here: there is no school in the context.
   */
  async function platform<T>(fn: (tx: Tx) => Promise<T>, timeoutMs = 15_000): Promise<T> {
    return prisma.$transaction(fn, { timeout: timeoutMs, maxWait: 5_000 });
  }

  return {
    prisma,
    school,
    user,
    platform,
    /** for health checks */
    ping: () => prisma.$queryRaw`select 1`,
    disconnect: () => prisma.$disconnect(),
  };
}

export type Db = ReturnType<typeof createDb>;
