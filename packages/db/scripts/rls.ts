import { Client } from "pg";
import { ownerUrl } from "./urls";

/**
 * Run after every `prisma migrate deploy`: puts row-level security and the
 * grants on every table with a school_id column (see the
 * row_level_security migration). A school table added without it is caught
 * here and by test/schema-rules.test.ts.
 */
async function main() {
  const db = new Client({ connectionString: ownerUrl() });
  await db.connect();
  try {
    const { rows } = await db.query<{ n: number }>("select erp_secure_school_tables() as n");
    console.log(`Row-level security on ${rows[0]?.n ?? 0} school tables.`);
  } finally {
    await db.end();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
