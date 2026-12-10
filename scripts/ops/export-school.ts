/**
 * Exports one school from the command line (runbook: restoring one school, or a school too
 * large to wait for in the browser):  npm run ops:export -- STANTHONY "Principal's email of 9 Dec"
 * The export is recorded and audited as one made by VPS, and listed on the school's page.
 */
import "dotenv/config";
import "@/server/bootstrap";
import { eq } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { schools } from "@/server/core/platform/schema";
import { dataExports } from "@/server/core/data/schema";
import { buildExport, requestExport } from "@/server/core/data/export";
import { storagePath } from "@/server/core/files";

async function main() {
  const [code, ...why] = process.argv.slice(2);
  const reason = why.join(" ").trim();
  if (!code || reason.length < 5) {
    console.error('Usage: npm run ops:export -- <SCHOOL CODE> "<who asked, and how>"');
    process.exit(2);
  }
  const [school] = await withSystem((tx) => tx.select().from(schools).where(eq(schools.code, code.toUpperCase())));
  if (!school) throw new Error(`No school with code ${code}`);
  const row = await withSystem((tx) => requestExport(tx, { userId: null, name: "VPS operations" }, school.id, "platform", reason));
  await withSystem((tx) => tx.update(dataExports).set({ status: "running", startedAt: new Date() }).where(eq(dataExports.id, row.id)));
  console.log(`Exporting ${school.name} (${school.code})…`);
  await buildExport(row.id);
  const [done] = await withSystem((tx) => tx.select().from(dataExports).where(eq(dataExports.id, row.id)));
  if (done.status !== "ready") throw new Error(`Export failed: ${done.error}`);
  console.log(`Ready: ${storagePath(done.storageKey!)} (${((done.sizeBytes ?? 0) / 1024 / 1024).toFixed(1)} MB, until ${done.expiresAt?.toISOString().slice(0, 10)})`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
