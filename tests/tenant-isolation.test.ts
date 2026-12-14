/**
 * Phase-0 gate from the design doc: "Tenant-isolation tests in CI call every
 * endpoint with a School A token and try to reach School B's data."
 * These tests prove the database layer (RLS) on its own blocks cross-school access.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { eq, sql } from "drizzle-orm";
import { db, sqlClient } from "@/server/db/client";
import { withTenant, withSystem } from "@/server/db/tenant";
import { classes, schools } from "@/server/db/schema";

const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "bbbbbbbb-0000-4000-8000-00000000000b";

beforeAll(async () => {
  await withSystem(async (tx) => {
    await tx.delete(schools).where(sql`${schools.id} in (${A}, ${B})`);
    await tx.insert(schools).values([
      { id: A, code: "ISO-A", name: "Isolation School A" },
      { id: B, code: "ISO-B", name: "Isolation School B" },
    ]);
  });
  await withTenant({ schoolId: A }, (tx) => tx.insert(classes).values({ schoolId: A, name: "Class A1", shortName: "A1" }));
  await withTenant({ schoolId: B }, (tx) => tx.insert(classes).values({ schoolId: B, name: "Class B1", shortName: "B1" }));
});

afterAll(async () => {
  await withSystem((tx) => tx.delete(schools).where(sql`${schools.id} in (${A}, ${B})`));
  await sqlClient.end();
});

describe("row-level security", () => {
  it("a school only sees its own rows, even without a WHERE clause", async () => {
    const rows = await withTenant({ schoolId: A }, (tx) => tx.select().from(classes));
    expect(rows.every((r) => r.schoolId === A)).toBe(true);
    expect(rows.some((r) => r.name === "Class B1")).toBe(false);
  });

  it("asking for another school's rows by filter returns nothing", async () => {
    const rows = await withTenant({ schoolId: A }, (tx) => tx.select().from(classes).where(eq(classes.schoolId, B)));
    expect(rows).toHaveLength(0);
  });

  it("no tenant context returns nothing", async () => {
    const rows = await db.select().from(classes).where(sql`${classes.schoolId} in (${A}, ${B})`);
    expect(rows).toHaveLength(0);
  });

  it("cannot write a row into another school", async () => {
    await expect(
      withTenant({ schoolId: A }, (tx) => tx.insert(classes).values({ schoolId: B, name: "Sneaky", shortName: "S" })),
    ).rejects.toThrow();
  });

  it("cannot move a row to another school", async () => {
    await expect(
      withTenant({ schoolId: A }, (tx) => tx.update(classes).set({ schoolId: B }).where(eq(classes.schoolId, A))),
    ).rejects.toThrow();
  });

  it("every table with a school_id column has RLS enabled (except platform tables)", async () => {
    const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1 });
    const rows = await admin<{ table_name: string; rls: boolean; forced: boolean }[]>`
      SELECT c.relname AS table_name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM information_schema.columns ic
                    WHERE ic.table_schema = 'public' AND ic.table_name = c.relname AND ic.column_name = 'school_id')
        AND c.relname NOT IN (SELECT table_name FROM app.rls_exempt)`;
    await admin.end();
    const unprotected = rows.filter((r) => !r.rls || !r.forced).map((r) => r.table_name);
    expect(unprotected).toEqual([]);
    expect(rows.length).toBeGreaterThan(10);
  });

  it("the app connects as a role that cannot bypass RLS", async () => {
    const [r] = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(r.rolsuper).toBe(false);
    expect(r.rolbypassrls).toBe(false);
  });
});
