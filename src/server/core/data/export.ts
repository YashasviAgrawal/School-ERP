import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools } from "@/server/core/platform/schema";
import { audit } from "@/server/core/audit";
import { notify } from "@/server/core/notifications";
import { Errors } from "@/server/core/http/errors";
import { storagePath } from "@/server/core/files";
import { files } from "@/server/core/files/schema";
import { todayISO } from "@/lib/dates";
import { dataExports } from "./schema";
import { ZipWriter } from "./zip";

/**
 * The full export of one school (doc, Security: "a full export of one school on request";
 * DPDP: "export or deletion of a school's data on request"). One CSV per table, written by
 * PostgreSQL itself under the school's own row-level security, plus everything the school
 * uploaded. The worker builds it; it can be downloaded for 7 days.
 */
export const EXPORT_DAYS = 7;
export const FORMAT = "vps-school-export/1";

/** Internal plumbing, not the school's records. */
const SKIP_TABLES = new Set(["outbox_events", "refresh_tokens", "notification_deliveries", "diary_digests", "data_exports", "app_clients"]);
/** Never exported: password and token hashes. */
const SECRET_COLUMN = /(hash|secret|token)/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]); // so Excel reads Hindi names as UTF-8

export type ExportActor = { userId: string | null; name: string; ip?: string | null };
export type DataExport = typeof dataExports.$inferSelect;

/** Every table that holds school data, with the columns to export. */
export async function schoolTables() {
  const rows = await sqlClient<{ table_name: string; column_name: string }[]>`
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
      and c.table_name in (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'school_id')
    order by c.table_name, c.ordinal_position`;
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (SKIP_TABLES.has(r.table_name) || SECRET_COLUMN.test(r.column_name)) continue;
    out.set(r.table_name, [...(out.get(r.table_name) ?? []), r.column_name]);
  }
  return [...out].map(([table, columns]) => ({ table, columns }));
}

/** Ask for an export. One at a time per school: asking again while one is being made returns it. */
export async function requestExport(tx: Tx, actor: ExportActor, schoolId: string, surface: "admin" | "platform", reason?: string | null) {
  const [busy] = await tx
    .select()
    .from(dataExports)
    .where(and(eq(dataExports.schoolId, schoolId), inArray(dataExports.status, ["pending", "running"])))
    .limit(1);
  if (busy) return busy;
  const [row] = await tx
    .insert(dataExports)
    .values({ schoolId, requestedBy: actor.userId, requestedByName: actor.name, surface, reason: reason?.trim() || null })
    .returning();
  await audit(tx, {
    schoolId,
    actorId: actor.userId,
    actorName: surface === "platform" ? `${actor.name} (VPS)` : actor.name,
    surface,
    action: "data.export_requested",
    entity: "data_export",
    entityId: row.id,
    summary: surface === "platform" ? "VPS started a full export of the school's data" : "Asked for a full export of the school's data",
    reason: reason?.trim() || undefined,
    ip: actor.ip,
  });
  return row;
}

export async function listExports(tx: Tx, schoolId: string, limit = 10) {
  return tx.select().from(dataExports).where(eq(dataExports.schoolId, schoolId)).orderBy(desc(dataExports.createdAt)).limit(limit);
}

/** A ready export to download; the download is audited. */
export async function openExport(tx: Tx, actor: ExportActor, schoolId: string, exportId: string, surface: "admin" | "platform") {
  if (!UUID.test(exportId)) throw Errors.notFound("Export");
  const [row] = await tx.select().from(dataExports).where(and(eq(dataExports.id, exportId), eq(dataExports.schoolId, schoolId)));
  if (!row) throw Errors.notFound("Export");
  if (row.status !== "ready" || !row.storageKey || (row.expiresAt && row.expiresAt < new Date()))
    throw Errors.conflict("EXPORT_NOT_READY", row.status === "expired" ? "This export has expired. Make a new one." : "This export isn't ready yet.");
  const [school] = await tx.select({ code: schools.code, timeZone: schools.timeZone }).from(schools).where(eq(schools.id, schoolId));
  await tx
    .update(dataExports)
    .set({ downloads: sql`${dataExports.downloads} + 1`, lastDownloadedAt: new Date() })
    .where(eq(dataExports.id, row.id));
  await audit(tx, {
    schoolId,
    actorId: actor.userId,
    actorName: surface === "platform" ? `${actor.name} (VPS)` : actor.name,
    surface,
    action: "data.export_downloaded",
    entity: "data_export",
    entityId: row.id,
    summary: surface === "platform" ? "VPS downloaded the full export of the school's data" : "Downloaded the full export of the school's data",
    ip: actor.ip,
  });
  const day = todayISO(school?.timeZone ?? "Asia/Kolkata");
  return { path: storagePath(row.storageKey), size: row.sizeBytes ?? 0, filename: `${school?.code ?? "school"}-data-${day}.zip` };
}

function readme(school: { name: string; code: string }, at: Date, tables: Record<string, number>, fileCount: number) {
  return [
    `Full export of ${school.name} (${school.code})`,
    `Made ${at.toISOString()} by VPS School ERP.`,
    "",
    "tables/   One CSV file per table, with a header row. IDs link the tables together:",
    "          for example enrollments.student_id is students.id. Times are in UTC.",
    "          Empty cells are empty values. Files start with a UTF-8 mark so Excel reads Hindi.",
    "people/users.csv   The logins of this school's staff and parents (name, mobile, email).",
    "          Passwords, PINs and sign-in tokens are never exported.",
    "school.csv  The school's profile.",
    `files/    Everything the school uploaded (${fileCount} files): photos, documents, attachments.`,
    "          tables/files.csv gives each file's original name; storage_key is its path here,",
    "          after the school's own folder.",
    "manifest.json  Row counts per table, to check nothing is missing.",
    "",
    "Rows per table:",
    ...Object.entries(tables).map(([t, n]) => `  ${t.padEnd(28)} ${n}`),
    "",
  ].join("\n");
}

/** Builds one claimed export: the ZIP on disk and the row marked ready (or failed). */
export async function buildExport(exportId: string) {
  const [row] = await withSystem((tx) => tx.select().from(dataExports).where(eq(dataExports.id, exportId)));
  if (!row) return;
  const schoolId = row.schoolId;
  if (!UUID.test(schoolId)) throw new Error("Invalid school id");
  const key = `${schoolId}/exports/${row.id}.zip`;
  const path = storagePath(key);
  try {
    const [school] = await withSystem((tx) => tx.select().from(schools).where(eq(schools.id, schoolId)));
    if (!school) throw new Error("School not found");
    await mkdir(dirname(path), { recursive: true });
    const out = createWriteStream(path);
    const zip = new ZipWriter(out);
    const at = new Date();
    const tables: Record<string, number> = {};
    const lit = `'${schoolId}'`;
    const csv = async function* (stream: AsyncIterable<Buffer>) {
      yield BOM;
      yield* stream;
    };

    // the school's tables, under its own row-level security (and filtered by school as well)
    const list = await schoolTables();
    const uploads = await withTenant({ schoolId }, (tx) => tx.select({ key: files.storageKey }).from(files).where(eq(files.schoolId, schoolId)).orderBy(files.storageKey));
    await sqlClient.begin(async (tx) => {
      await tx`select set_config('app.school_id', ${schoolId}, true), set_config('app.user_id', '', true), set_config('app.platform', 'off', true), set_config('timezone', 'UTC', true)`;
      for (const { table, columns } of list) {
        const where = `from public.${ident(table)} where school_id = ${lit}`;
        const [{ n }] = await tx.unsafe<{ n: number }[]>(`select count(*)::int as n ${where}`);
        tables[table] = n;
        const stream = await tx.unsafe(`copy (select ${columns.map(ident).join(", ")} ${where}) to stdout with (format csv, header true)`).readable();
        await zip.add(`tables/${table}.csv`, csv(stream), at);
      }
    });

    // the school's profile and the logins of its people (users are shared across schools)
    let people = 0;
    await sqlClient.begin(async (tx) => {
      await tx`select set_config('app.school_id', '', true), set_config('app.user_id', '', true), set_config('app.platform', 'on', true), set_config('timezone', 'UTC', true)`;
      const schoolCols = "id, code, name, short_name, board, address_line, city, state, pincode, phone, email, website, time_zone, brand_color, plan_key, status, go_live_at, created_at";
      await zip.add("school.csv", csv(await tx.unsafe(`copy (select ${schoolCols} from public.schools where id = ${lit}) to stdout with (format csv, header true)`).readable()), at);
      const who = `from public.users where id in (select user_id from public.staff where school_id = ${lit} union select user_id from public.guardian_links where school_id = ${lit})`;
      [{ n: people }] = await tx.unsafe<{ n: number }[]>(`select count(*)::int as n ${who}`);
      const userCols = "id, name, mobile, email, preferred_language, status, created_at, last_login_at";
      await zip.add("people/users.csv", csv(await tx.unsafe(`copy (select ${userCols} ${who} order by name) to stdout with (format csv, header true)`).readable()), at);
    });

    // everything the school uploaded (every upload is a row in `files`)
    let missing = 0;
    for (const { key: storageKey } of uploads) {
      if (!storageKey.startsWith(`${schoolId}/`)) continue;
      try {
        await zip.add(`files/${storageKey.slice(schoolId.length + 1)}`, createReadStream(storagePath(storageKey)), at);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        missing++;
      }
    }

    const counts = { tables: { ...tables, users: people }, files: uploads.length - missing, missingFiles: missing };
    await zip.add("manifest.json", JSON.stringify({ format: FORMAT, school: { id: school.id, code: school.code, name: school.name }, madeAt: at.toISOString(), exportId: row.id, ...counts }, null, 2), at);
    await zip.add("README.txt", readme(school, at, counts.tables, counts.files), at);
    await zip.finish();
    const size = (await stat(path)).size;
    const readyAt = new Date();
    await withSystem(async (tx) => {
      await tx
        .update(dataExports)
        .set({ status: "ready", storageKey: key, sizeBytes: size, counts, readyAt, expiresAt: new Date(readyAt.getTime() + EXPORT_DAYS * 86_400_000), error: null })
        .where(eq(dataExports.id, row.id));
      if (row.surface === "admin" && row.requestedBy)
        await notify(tx, schoolId, [{ userId: row.requestedBy }], {
          audience: "admin",
          type: "data.export_ready",
          title: "Your school's data export is ready",
          body: `Download it from School data within ${EXPORT_DAYS} days.`,
          link: "/admin/settings/data",
          tone: "success",
        });
    });
  } catch (e) {
    await rm(path, { force: true });
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[exports] ${row.id} failed`, e);
    await withSystem((tx) => tx.update(dataExports).set({ status: "failed", error: message.slice(0, 500) }).where(eq(dataExports.id, row.id)));
  }
}

/**
 * The worker's pass: removes expired exports, gives up on ones interrupted for 2 hours,
 * and builds waiting ones (each claimed so two workers never make the same one).
 */
export async function runExports(now = new Date(), max = 3) {
  const expired = await withSystem((tx) =>
    tx
      .update(dataExports)
      .set({ status: "expired" })
      .where(and(eq(dataExports.status, "ready"), lt(dataExports.expiresAt, now)))
      .returning({ key: dataExports.storageKey }),
  );
  for (const e of expired) if (e.key) await rm(storagePath(e.key), { force: true });
  await withSystem((tx) =>
    tx
      .update(dataExports)
      .set({ status: "failed", error: "Interrupted; make a new export." })
      .where(and(eq(dataExports.status, "running"), lt(dataExports.startedAt, new Date(now.getTime() - 2 * 3600_000)))),
  );
  let built = 0;
  while (built < max) {
    const claimed = await withSystem((tx) =>
      tx.execute<{ id: string }>(sql`
        update data_exports set status = 'running', started_at = now()
        where id = (select id from data_exports where status = 'pending' order by created_at for update skip locked limit 1)
        returning id`),
    );
    const id = claimed[0]?.id;
    if (!id) break;
    await buildExport(id);
    built++;
  }
  return built;
}
