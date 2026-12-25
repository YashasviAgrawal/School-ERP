import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, MissingSchoolError, type Db } from "../src";
import { appUrl, connect, reportUrl, twoSchools } from "./helpers";

let db: Db;
let s: Awaited<ReturnType<typeof twoSchools>>;
let fileA: string;
let fileB: string;

const fileRow = (schoolId: string, purpose = "test") => ({
  id: randomUUID(),
  schoolId,
  key: `schools/${schoolId}/${purpose}/${randomUUID()}.pdf`,
  purpose,
  contentType: "application/pdf",
  size: 10,
});

beforeAll(async () => {
  db = createDb(appUrl(), { max: 3 });
  s = await twoSchools();
  fileA = (await db.school(s.a, (tx) => tx.file.create({ data: fileRow(s.a) }))).id;
  fileB = (await db.school(s.b, (tx) => tx.file.create({ data: fileRow(s.b) }))).id;
});

afterAll(async () => {
  await db?.disconnect();
  await s?.cleanup();
});

describe("lock 2: row-level security (app role, no BYPASSRLS)", () => {
  it("without a school in the transaction, school tables answer nothing", async () => {
    expect(await db.prisma.file.count()).toBe(0);
    expect(await db.platform((tx) => tx.file.findMany())).toEqual([]);
  });

  it("a school sees only its own rows, even when it asks for another school's", async () => {
    const seen = await db.school(s.a, (tx) => tx.file.findMany({ where: { id: { in: [fileA, fileB] } } }));
    expect(seen.map((f) => f.id)).toEqual([fileA]);
    // asking by the other school's id and school_id explicitly still finds nothing
    expect(await db.school(s.a, (tx) => tx.file.findFirst({ where: { id: fileB, schoolId: s.b } }))).toBeNull();
  });

  it("can't change or remove another school's rows", async () => {
    const upd = await db.school(s.a, (tx) => tx.file.updateMany({ where: { id: fileB }, data: { name: "hacked" } }));
    const del = await db.school(s.a, (tx) => tx.file.deleteMany({ where: { id: fileB } }));
    expect(upd.count).toBe(0);
    expect(del.count).toBe(0);
    const still = await db.school(s.b, (tx) => tx.file.findUnique({ where: { id: fileB } }));
    expect(still?.name).toBeNull();
  });

  it("can't write a row for another school", async () => {
    await expect(db.school(s.a, (tx) => tx.file.create({ data: fileRow(s.b) }))).rejects.toThrow(/row-level security|violates/i);
  });

  it("can't move a row to another school", async () => {
    await expect(db.school(s.a, (tx) => tx.file.update({ where: { id: fileA }, data: { schoolId: s.b } }))).rejects.toThrow();
  });

  it("a composite foreign key can't point at another school's row", async () => {
    // file A "replacing" school B's file: (school A, fileB) does not exist (checked at commit, so a school can be deleted in one go)
    await expect(db.school(s.a, (tx) => tx.file.create({ data: { ...fileRow(s.a), replacesId: fileB } }))).rejects.toThrow(/foreign ?key|violat/i);
    const ok = await db.school(s.a, (tx) => tx.file.create({ data: { ...fileRow(s.a), replacesId: fileA } }));
    expect(ok.replacesId).toBe(fileA);
  });

  it("the school context ends with the transaction (pooled connections don't carry it over)", async () => {
    await db.school(s.a, (tx) => tx.file.count());
    const rows = await db.prisma.$queryRaw<{ s: string | null }[]>`select current_setting('app.school_id', true) as s`;
    expect(rows[0]?.s ?? "").toBe("");
    expect(await db.prisma.file.count()).toBe(0);
  });

  it("refuses to start a school transaction without a valid school id", async () => {
    await expect(db.school("", async () => 1)).rejects.toBeInstanceOf(MissingSchoolError);
    await expect(db.school("x' or '1'='1", async () => 1)).rejects.toBeInstanceOf(MissingSchoolError);
  });
});

describe("the app role's limits", () => {
  it("adds and reads audit rows but can't change or delete them", async () => {
    await db.school(s.a, (tx) => tx.auditLog.create({ data: { schoolId: s.a, actorType: "system", action: "test.run", entity: "test" } }));
    expect(await db.school(s.a, (tx) => tx.auditLog.count())).toBe(1);
    await expect(db.school(s.a, (tx) => tx.auditLog.updateMany({ data: { action: "x" } }))).rejects.toThrow(/permission denied/i);
    await expect(db.school(s.a, (tx) => tx.auditLog.deleteMany({}))).rejects.toThrow(/permission denied/i);
  });

  it("can't switch row-level security off", async () => {
    const c = await connect(appUrl());
    try {
      await expect(c.query("alter table files disable row level security")).rejects.toThrow(/must be owner/i);
      await c.query("set row_security = off");
      await expect(c.query("select * from files")).rejects.toThrow(/row-level security/i);
      await expect(c.query("select * from _prisma_migrations")).rejects.toThrow(/permission denied/i);
    } finally {
      await c.end();
    }
  });
});

describe("the read-only report role", () => {
  it("reads every school's rows for all-schools reports, and writes nothing", async () => {
    const c = await connect(reportUrl());
    try {
      const { rows } = await c.query("select school_id from files where school_id = any($1)", [[s.a, s.b]]);
      expect(new Set(rows.map((r: { school_id: string }) => r.school_id))).toEqual(new Set([s.a, s.b]));
      await expect(c.query("update files set name = 'x' where id = $1", [fileA])).rejects.toThrow(/permission denied/i);
      await expect(c.query("select * from platform_users")).rejects.toThrow(/permission denied/i);
    } finally {
      await c.end();
    }
  });
});
