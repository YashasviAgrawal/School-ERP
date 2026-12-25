import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { createDb, type Db } from "../src";
import { appUrl, backupUrl, connect, ownerUrl, twoSchools } from "./helpers";

let db: Db;
let s: Awaited<ReturnType<typeof twoSchools>>;
let backup: Client;
const files: string[] = [];

beforeAll(async () => {
  db = createDb(appUrl(), { max: 2 });
  s = await twoSchools();
  for (const schoolId of [s.a, s.b]) {
    const id = randomUUID();
    files.push(id);
    await db.school(schoolId, (tx) =>
      tx.file.create({ data: { id, schoolId, key: `schools/${schoolId}/test/${id}.pdf`, purpose: "test", contentType: "application/pdf", size: 10 } }),
    );
  }
  backup = await connect(backupUrl());
});

afterAll(async () => {
  await backup?.end();
  await db?.disconnect();
  await s?.cleanup();
});

describe("the backup role (nightly pg_dump)", () => {
  it("reads every school's rows without a school in the transaction", async () => {
    const { rows } = await backup.query<{ id: string }>("select id from files where id = any($1) order by school_id", [files]);
    expect(rows).toHaveLength(2);
  });

  it("reads tables no other read-only role may (users, migrations)", async () => {
    const { rows } = await backup.query<{ n: string }>("select count(*) as n from _prisma_migrations");
    expect(Number(rows[0]?.n)).toBeGreaterThan(0);
    await expect(backup.query("select count(*) from users")).resolves.toBeTruthy();
  });

  it("can't write anything", async () => {
    await expect(backup.query("update files set name = 'x' where id = $1", [files[0]])).rejects.toThrow(/permission denied/);
    await expect(backup.query("delete from schools where id = $1", [s.a])).rejects.toThrow(/permission denied/);
  });

  it("has the read-only policy on every school table, so a dump is never silently missing rows", async () => {
    const owner = await connect(ownerUrl());
    try {
      const { rows } = await owner.query<{ t: string }>(`
        select c.relname as t from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
        where n.nspname = 'public' and c.relkind in ('r','p') and not exists (
          select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'backup_read_all' and p.polcmd = 'r'
            and pg_get_expr(p.polqual, p.polrelid) = 'true')`);
      expect(rows.map((r) => r.t)).toEqual([]);
    } finally {
      await owner.end();
    }
  });
});
