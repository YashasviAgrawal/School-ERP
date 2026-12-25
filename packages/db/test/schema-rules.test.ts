import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { connect, ownerUrl } from "./helpers";

let c: Client;
let schoolTables: string[];

beforeAll(async () => {
  c = await connect(ownerUrl());
  const { rows } = await c.query<{ t: string }>(`
    select c.relname as t from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind in ('r','p') order by 1`);
  schoolTables = rows.map((r) => r.t);
});
afterAll(() => c?.end());

describe("schema rules (fail when a new table breaks them)", () => {
  it("finds the school tables", () => {
    expect(schoolTables).toEqual(
      expect.arrayContaining(["audit_log", "files", "platform_access_log", "roles", "role_permissions", "memberships", "refresh_tokens", "student_logins"]),
    );
  });

  it("every school table has FORCE row-level security and the one school policy", async () => {
    const { rows } = await c.query(
      `select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as force,
              (select pg_get_expr(p.polqual, p.polrelid) from pg_policy p where p.polrelid = c.oid and p.polname = 'school_isolation') as using_expr,
              (select pg_get_expr(p.polwithcheck, p.polrelid) from pg_policy p where p.polrelid = c.oid and p.polname = 'school_isolation') as check_expr
       from pg_class c where c.relname = any($1)`,
      [schoolTables],
    );
    const bad = rows.filter((r) => !r.rls || !r.force || !/erp_current_school\(\)/.test(r.using_expr ?? "") || !/erp_current_school\(\)/.test(r.check_expr ?? ""));
    expect(bad.map((r) => r.t), "school tables without RLS: run erp_secure_school_tables() in the migration").toEqual([]);
  });

  it("has no extra policy on a school table but the two read-only sign-in ones, and those only work without a school", async () => {
    const ALLOWED = new Set(["memberships.own_memberships", "roles.own_roles"]);
    const { rows } = await c.query(
      `select c.relname || '.' || p.polname as name, p.polcmd as cmd, pg_get_expr(p.polqual, p.polrelid) as qual
       from pg_policy p join pg_class c on c.oid = p.polrelid
       where c.relname = any($1) and p.polname not in ('school_isolation', 'report_read_all', 'backup_read_all')`,
      [schoolTables],
    );
    expect(rows.filter((r) => !ALLOWED.has(r.name)).map((r) => r.name)).toEqual([]);
    for (const r of rows) {
      expect(r.cmd, r.name).toBe("r");
      expect(r.qual, r.name).toMatch(/erp_current_school\(\) IS NULL/);
    }
  });

  it("every school table has UNIQUE (school_id, id), so others can point at it with a composite key", async () => {
    const { rows } = await c.query(
      `select t.relname as t from pg_class t where t.relname = any($1) and not exists (
         select 1 from pg_index i where i.indrelid = t.oid and i.indisunique and
           (select array_agg(a.attname order by k.ord) from unnest(i.indkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum) = array['school_id','id']::name[])`,
      [schoolTables],
    );
    expect(rows.map((r) => r.t)).toEqual([]);
  });

  it("every index on a school table starts with school_id (the primary key aside)", async () => {
    const { rows } = await c.query(
      `select i.relname as idx from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
       join pg_attribute a on a.attrelid = t.oid and a.attnum = x.indkey[0]
       where t.relname = any($1) and not x.indisprimary and a.attname <> 'school_id'`,
      [schoolTables],
    );
    expect(rows.map((r) => r.idx)).toEqual([]);
  });

  it("a foreign key between two school tables includes school_id", async () => {
    const { rows } = await c.query(
      `select con.conname as fk from pg_constraint con
       join pg_class src on src.oid = con.conrelid join pg_class dst on dst.oid = con.confrelid
       where con.contype = 'f' and src.relname = any($1) and dst.relname = any($1)
         and not exists (select 1 from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k where a.attname = 'school_id')`,
      [schoolTables],
    );
    expect(rows.map((r) => r.fk)).toEqual([]);
  });

  it("a foreign key between two school tables cascades or waits for the commit, so a whole school can be deleted", async () => {
    // deleting a school cascades table by table; a link checked at once fails or not depending on Postgres's order
    const KNOWN = new Set(["memberships_school_id_role_id_fkey"]); // RESTRICT; the cascade from schools reaches memberships first
    const { rows } = await c.query(
      `select con.conname as fk from pg_constraint con
       join pg_class src on src.oid = con.conrelid join pg_class dst on dst.oid = con.confrelid
       where con.contype = 'f' and src.relname = any($1) and dst.relname = any($1)
         and con.confdeltype not in ('c', 'n', 'd') and not con.condeferred`,
      [schoolTables],
    );
    expect(rows.map((r) => r.fk).filter((fk) => !KNOWN.has(fk))).toEqual([]);
  });

  it("the app and report roles can't bypass row-level security or own tables", async () => {
    const { rows } = await c.query(
      `select r.rolname, r.rolsuper, r.rolbypassrls,
              (select count(*) from pg_class c where c.relowner = r.oid and c.relkind = 'r')::int as owned
       from pg_roles r where r.rolname in ('erp_app', 'erp_report') order by 1`,
    );
    expect(rows).toEqual([
      { rolname: "erp_app", rolsuper: false, rolbypassrls: false, owned: 0 },
      { rolname: "erp_report", rolsuper: false, rolbypassrls: false, owned: 0 },
    ]);
  });
});
