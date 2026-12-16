import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { EXPORT_KEEP_DAYS, type SchoolExportLink, type SchoolExportStatus, type SchoolExportView } from "@erp/contracts";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { AppError, Errors } from "../common/errors";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { newKey } from "../files/keys";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { type Actor, ConsoleService } from "./console.service";
import type { Visit } from "./visit.guard";

export const EXPORT_JOB = "school-export";
export const EXPIRE_EXPORTS_JOB = "expire-exports";

/** School tables left out of an export: sign-in sessions are not the school's records. */
export const EXPORT_SKIP_TABLES = new Set(["refresh_tokens"]);
/** Columns never exported, whatever the table: password, token and code hashes, secrets. */
export const SECRET_COLUMN = /(hash|secret|totp|token)/i;

const BATCH = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOM = "﻿";

/** One CSV cell. Text that a spreadsheet would run as a formula starts with ' (numbers and phone numbers stay as they are). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s: string;
  if (v instanceof Date) s = v.toISOString();
  else if (typeof v === "object") s = JSON.stringify(v);
  else s = String(v);
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().]*$/.test(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvLine(values: unknown[]) {
  return `${values.map(csvCell).join(",")}\r\n`;
}

type ExportJob = { schoolId: string; exportId: string };

/**
 * Export one school's data for handing over: every school table as a CSV
 * (secrets left out), the people in the school, the school's own record, and
 * its files, in one ZIP. The worker makes it; it is kept for
 * EXPORT_KEEP_DAYS days, then deleted.
 */
@Injectable()
export class ExportService implements OnModuleInit {
  private readonly log = new Logger("Export");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
    private readonly console: ConsoleService,
  ) {}

  onModuleInit() {
    processor("bulk", EXPORT_JOB, (job) => {
      const d = job.data as ExportJob;
      return this.run(d.schoolId, d.exportId);
    });
    processor("platform", EXPIRE_EXPORTS_JOB, () => this.expire());
  }

  /* ------------------------------------------------------------ console */

  async request(a: Actor, v: Visit): Promise<SchoolExportView> {
    const s = await this.console.find(v.schoolId);
    const row = await this.db.school(v.schoolId, async (tx) => {
      const open = await tx.schoolExport.findFirst({ where: { schoolId: v.schoolId, status: { in: ["queued", "running"] } } });
      if (open) throw new AppError("EXPORT_RUNNING", "An export of this school is already being made. It will show here when ready.", 409);
      const e = await tx.schoolExport.create({ data: { schoolId: v.schoolId, requestedByPlatform: a.who.platformUserId, reason: v.reason } });
      await this.console.auditAs(tx, a, v.schoolId, {
        action: "school.export",
        entity: "school",
        entityId: v.schoolId,
        subject: s.name,
        after: { reason: v.reason },
      });
      return e;
    });
    await this.jobs.add("bulk", EXPORT_JOB, { schoolId: v.schoolId, exportId: row.id } satisfies ExportJob, { jobId: `export-${row.id}`, attempts: 1 });
    return (await this.list(v.schoolId)).find((e) => e.id === row.id)!;
  }

  async list(schoolId: string): Promise<SchoolExportView[]> {
    await this.console.find(schoolId);
    const rows = await this.db.school(schoolId, (tx) =>
      tx.schoolExport.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, take: 20, include: { requester: { select: { name: true } } } }),
    );
    return rows.map((e) => ({
      id: e.id,
      status: e.status as SchoolExportStatus,
      reason: e.reason,
      requestedBy: e.requester?.name ?? null,
      createdAt: e.createdAt.toISOString(),
      finishedAt: e.finishedAt?.toISOString() ?? null,
      expiresAt: e.expiresAt?.toISOString() ?? null,
      size: e.size,
      error: e.error,
    }));
  }

  /** A five-minute link to a finished export. The visit (with its reason) is logged by the guard. */
  async download(v: Visit, exportId: string): Promise<SchoolExportLink> {
    const found = UUID.test(exportId)
      ? await this.db.school(v.schoolId, (tx) => tx.schoolExport.findFirst({ where: { id: exportId, schoolId: v.schoolId }, include: { file: true } }))
      : null;
    if (!found) throw Errors.notFound("Export");
    if (found.status !== "ready" || !found.file || found.file.deletedAt) throw Errors.conflict("EXPORT_NOT_READY", "This export isn't ready to download.");
    if (found.expiresAt && found.expiresAt < new Date()) throw Errors.conflict("EXPORT_EXPIRED", "This export has expired. Make a new one.");
    const seconds = 5 * 60;
    const url = await this.store.signDownload(found.file.key, { fileName: found.file.name, expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  /* ------------------------------------------------------------ worker */

  /** Make the ZIP. Runs in the worker; the export row says how it went. */
  async run(schoolId: string, exportId: string) {
    const started = await this.db.school(schoolId, (tx) =>
      tx.schoolExport.updateMany({ where: { id: exportId, schoolId, status: { in: ["queued", "failed"] } }, data: { status: "running", error: null } }),
    );
    if (started.count === 0) return { skipped: true };
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-export-"));
    const zipPath = path.join(dir, "export.zip");
    try {
      const { school, files, counts } = await this.writeZip(schoolId, zipPath);
      const { size } = await fs.stat(zipPath);
      const key = newKey(schoolId, "export", "zip");
      await this.store.putFile(key, zipPath, "application/zip");
      const day = new Date().toISOString().slice(0, 10);
      await this.db.school(schoolId, async (tx) => {
        const file = await tx.file.create({
          data: { schoolId, key, purpose: "export", name: `${school.slug}-data-${day}.zip`, contentType: "application/zip", size },
        });
        await tx.schoolExport.update({
          where: { id: exportId },
          data: { status: "ready", fileId: file.id, size, finishedAt: new Date(), expiresAt: new Date(Date.now() + EXPORT_KEEP_DAYS * 86_400_000) },
        });
      });
      this.log.log(`School ${schoolId}: export ${exportId} ready (${size} bytes, ${files} files, ${Object.keys(counts).length} tables)`);
      return { size, files, counts };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.db.school(schoolId, (tx) =>
        tx.schoolExport.update({ where: { id: exportId }, data: { status: "failed", error: message.slice(0, 500), finishedAt: new Date() } }),
      );
      throw e;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  private async writeZip(schoolId: string, zipPath: string) {
    const out = createWriteStream(zipPath);
    let failed: Error | null = null;
    const done = new Promise<void>((resolve, reject) => {
      out.on("error", reject);
      out.on("finish", resolve);
    });
    const zip = new Zip((err, chunk, final) => {
      if (err) {
        failed = err;
        out.destroy(err);
        return;
      }
      out.write(chunk);
      if (final) out.end();
    });
    const enc = new TextEncoder();
    const entry = (name: string) => {
      const f = new ZipDeflate(name, { level: 6 });
      zip.add(f);
      return { push: (text: string) => f.push(enc.encode(text)), end: () => f.push(new Uint8Array(0), true) };
    };

    // 1. the data, read in one school transaction (row-level security keeps it to this school)
    const { school, counts, files } = await this.db.school(
      schoolId,
      async (tx) => {
        const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, include: { plan: { select: { code: true, name: true } } } });
        const counts: Record<string, number> = {};
        for (const t of await schoolTables(tx)) {
          if (EXPORT_SKIP_TABLES.has(t.table)) continue;
          const cols = t.columns.filter((c) => !SECRET_COLUMN.test(c));
          counts[t.table] = await dumpTable(tx, t.table, cols, entry(`data/${t.table}.csv`));
        }
        counts.people = await dumpPeople(tx, entry("data/people.csv"));
        const files = await tx.file.findMany({ where: { schoolId, deletedAt: null, purpose: { not: "export" } }, orderBy: { createdAt: "asc" } });
        return { school, counts, files };
      },
      { timeoutMs: 10 * 60_000 },
    );

    const meta = entry("school.json");
    meta.push(
      JSON.stringify(
        {
          id: school.id,
          name: school.name,
          code: school.code,
          slug: school.slug,
          board: school.board,
          timezone: school.timezone,
          status: school.status,
          plan: school.plan,
          address: school.address,
          brand: school.brand,
          customDomain: school.customDomain,
          createdAt: school.createdAt,
          exportedAt: new Date(),
        },
        null,
        2,
      ),
    );
    meta.end();

    // 2. the files, straight from the store
    const missing: string[] = [];
    let added = 0;
    for (const f of files) {
      const ext = path.extname(f.key);
      const base =
        (f.name ?? "")
          .replace(/[^A-Za-z0-9._ -]/g, "_")
          .replace(/\.[^.]*$/, "")
          .slice(0, 80) || f.id;
      const name = `files/${f.purpose}/${f.id}-${base}${ext}`;
      try {
        const stream = await this.store.read(f.key);
        // photos and PDFs are compressed already
        const z = f.contentType.startsWith("image/") || f.contentType === "application/pdf" ? new ZipPassThrough(name) : new ZipDeflate(name, { level: 6 });
        zip.add(z);
        for await (const chunk of stream) z.push(chunk instanceof Uint8Array ? chunk : enc.encode(String(chunk)));
        z.push(new Uint8Array(0), true);
        added += 1;
      } catch {
        missing.push(`${f.purpose}/${f.id} ${f.name ?? ""}`.trim());
      }
    }

    const readme = entry("README.txt");
    readme.push(
      [
        `${school.name} (${school.code}): data export`,
        `Made ${new Date().toISOString()}`,
        "",
        "school.json      the school's own record: name, code, address, plan, brand",
        "data/*.csv       one file per table, UTF-8 with a header row; open in Excel or any spreadsheet",
        "data/people.csv  everyone in the school with their role (no passwords)",
        "files/           photos, documents and other uploads, by kind",
        "",
        "Rows per table:",
        ...Object.entries(counts).map(([t, n]) => `  ${t}: ${n}`),
        "",
        `Files: ${added}${missing.length ? `; ${missing.length} could not be read:` : ""}`,
        ...missing.map((m) => `  ${m}`),
        "",
        "Text that starts with = + - or @ (other than numbers) begins with ' so spreadsheets don't run it as a formula.",
        "Passwords, sign-in codes and session tokens are never exported.",
        "",
      ].join("\r\n"),
    );
    readme.end();

    zip.end();
    await done;
    if (failed) throw failed;
    return { school, files: added, counts };
  }

  /** Daily: delete finished exports past their keep date. Found through the read-only role, deleted school by school. */
  async expire() {
    const due = await this.report.query<{ school_id: string; id: string }>(
      "select school_id, id from school_exports where status = 'ready' and expires_at < now() order by school_id limit 500",
    );
    for (const row of due) {
      const file = await this.db.school(row.school_id, async (tx) => {
        const e = await tx.schoolExport.findFirst({ where: { id: row.id, schoolId: row.school_id }, include: { file: true } });
        if (!e) return null;
        if (e.file) await tx.file.update({ where: { id: e.file.id }, data: { deletedAt: new Date() } });
        await tx.schoolExport.update({ where: { id: e.id }, data: { status: "expired" } });
        return e.file;
      });
      if (file) await this.store.remove(file.key).catch(() => undefined);
    }
    return { expired: due.length };
  }
}

/** Every table with a school_id column, with its columns in order. */
async function schoolTables(tx: Tx) {
  const rows = await tx.$queryRaw<{ table: string; columns: string[] }[]>`
    select c.table_name as "table", array_agg(c.column_name::text order by c.ordinal_position) as columns
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name in (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'school_id')
    group by c.table_name
    order by c.table_name`;
  return rows;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** A table as CSV, in batches by id so a big table never sits in memory at once. */
async function dumpTable(tx: Tx, table: string, cols: string[], out: { push(t: string): void; end(): void }) {
  out.push(BOM + csvLine(cols));
  const list = cols.map(ident).join(", ");
  let last: string | null = null;
  let n = 0;
  for (;;) {
    const rows: Record<string, unknown>[] = last
      ? await tx.$queryRawUnsafe(`select ${list}, id::text as "__id" from ${ident(table)} where id > $1::uuid order by id limit ${BATCH}`, last)
      : await tx.$queryRawUnsafe(`select ${list}, id::text as "__id" from ${ident(table)} order by id limit ${BATCH}`);
    for (const r of rows) out.push(csvLine(cols.map((c) => r[c])));
    n += rows.length;
    if (rows.length < BATCH) break;
    last = rows[rows.length - 1]!.__id as string;
  }
  out.end();
  return n;
}

/** People are shared between schools, so they are not a school table: this school's members, with their role. */
async function dumpPeople(tx: Tx, out: { push(t: string): void; end(): void }) {
  const cols = ["membership_id", "user_id", "name", "email", "phone", "role", "role_key", "audience", "status", "joined_at", "last_seen_at"];
  out.push(BOM + csvLine(cols));
  const rows = await tx.$queryRaw<Record<string, unknown>[]>`
    select m.id as membership_id, u.id as user_id, u.name, u.email, u.phone, r.name as role, r.key as role_key, r.audience,
           m.status, m.created_at as joined_at, m.last_seen_at
    from memberships m join users u on u.id = m.user_id join roles r on r.id = m.role_id
    order by r.audience, u.name`;
  for (const r of rows) out.push(csvLine(cols.map((c) => r[c])));
  out.end();
  return rows.length;
}
