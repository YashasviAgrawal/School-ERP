/**
 * Applies Drizzle migrations, then (re)applies row-level security.
 * Runs as the table owner (DATABASE_ADMIN_URL).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL is not set");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzle(sql);

  console.log("→ Applying migrations…");
  await migrate(db, { migrationsFolder: join(process.cwd(), "drizzle") });

  console.log("→ Applying row-level security…");
  await sql.unsafe(readFileSync(join(process.cwd(), "scripts/rls.sql"), "utf8"));

  const rows = await sql<{ table_name: string; rls: boolean }[]>`
    SELECT c.relname AS table_name, c.relrowsecurity AS rls
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM information_schema.columns ic
                  WHERE ic.table_schema = 'public' AND ic.table_name = c.relname AND ic.column_name = 'school_id')
    ORDER BY 1`;
  const on = rows.filter((r) => r.rls).length;
  console.log(`✓ RLS enabled on ${on}/${rows.length} tables with school_id`);
  await sql.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
