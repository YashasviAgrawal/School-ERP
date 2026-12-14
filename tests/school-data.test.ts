/**
 * A school's data on request (doc, Security: "a full export of one school on request";
 * DPDP: "export or deletion of a school's data on request"; audit log for data exports).
 * School A asks for its export; School B asks VPS to delete everything.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { guardianLinks } from "@/server/core/people/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { saveFile, schoolStorageDir } from "@/server/core/files";
import { setSchoolStatus } from "@/server/core/platform/console";
import { dataExports } from "@/server/core/data/schema";
import { listExports, openExport, requestExport, runExports, schoolTables } from "@/server/core/data/export";
import { cancelDeletion, purgeSchool, runDeletions, scheduleDeletion } from "@/server/core/data/deletion";
import { csvRows, unzip } from "./helpers/unzip";
import { twoSchools } from "./helpers/two-schools";

const { w, m, SHARED, setup, cleanup } = twoSchools({ hex: "eaea", code: "DATA", prefix: "9876545" });
const vps = { userId: "", name: "Ravi from VPS" };
let principalA = { userId: "", name: "Asha Principal" };

beforeAll(async () => {
  await setup();
  principalA = { userId: w.A.principal, name: "Asha Principal" };
  // each school has an uploaded file
  for (const s of [w.A, w.B])
    await withTenant({ schoolId: s.id, userId: s.principal }, (tx) =>
      saveFile(tx, { schoolId: s.id, name: `${s === w.A ? "Asha" : "Zeta"} TC.pdf`, mimeType: "application/pdf", data: Buffer.from(`%PDF-1.4 ${s === w.A ? "Asha" : "Zeta"} certificate`) }),
    );
  const [p] = await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, m(1))));
  vps.userId = p.id;
}, 60_000);

afterAll(async () => {
  await withSystem((tx) => tx.delete(auditLogs).where(and(isNull(auditLogs.schoolId), eq(auditLogs.entityId, w.B.id))));
  await cleanup();
  await sqlClient.end();
});

const asA = <T,>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant({ schoolId: w.A.id, userId: w.A.principal }, fn);
const logOf = (schoolId: string, action: string) =>
  withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, schoolId), eq(auditLogs.action, action))));

describe("a school's full export", () => {
  let exportId = "";
  let zip = new Map<string, Buffer>();

  it("is asked for once at a time, and the request is in the school's audit log", async () => {
    const first = await asA((tx) => requestExport(tx, principalA, w.A.id, "admin"));
    const again = await asA((tx) => requestExport(tx, principalA, w.A.id, "admin"));
    expect(first.status).toBe("pending");
    expect(again.id).toBe(first.id);
    exportId = first.id;
    expect(await logOf(w.A.id, "data.export_requested")).toHaveLength(1);
  });

  it("the worker builds a ZIP with every table, the school's people and its files", async () => {
    expect(await runExports()).toBeGreaterThanOrEqual(1);
    const [row] = await asA((tx) => listExports(tx, w.A.id, 1));
    expect(row).toMatchObject({ id: exportId, status: "ready", error: null });
    expect(row.expiresAt!.getTime() - row.readyAt!.getTime()).toBe(7 * 86_400_000);
    const file = await asA((tx) => openExport(tx, principalA, w.A.id, exportId, "admin"));
    expect(file.filename).toMatch(/^DATA-A-data-\d{4}-\d{2}-\d{2}\.zip$/);
    zip = unzip(await readFile(file.path));

    const tables = await schoolTables();
    for (const { table } of tables) expect(zip.has(`tables/${table}.csv`), table).toBe(true);
    for (const skipped of ["outbox_events", "refresh_tokens", "data_exports"]) expect(zip.has(`tables/${skipped}.csv`)).toBe(false);
    const manifest = JSON.parse(zip.get("manifest.json")!.toString());
    expect(manifest).toMatchObject({ format: "vps-school-export/1", school: { id: w.A.id, code: "DATA-A" }, files: 1, missingFiles: 0 });
    // every CSV has as many rows as the manifest says
    for (const [table, n] of Object.entries(manifest.tables as Record<string, number>)) {
      const rows = csvRows(zip.get(table === "users" ? "people/users.csv" : `tables/${table}.csv`)!);
      expect(rows.length - 1, table).toBe(n);
    }
    const students = csvRows(zip.get("tables/students.csv")!);
    expect(students[1][students[0].indexOf("first_name")]).toBe("Asha");
    const people = csvRows(zip.get("people/users.csv")!).map((r) => r[1]);
    expect(people).toEqual(expect.arrayContaining(["Asha Father", "Asha Principal", "Asha Teacher", "Shared Mother"]));
    expect(zip.get("README.txt")!.toString()).toContain("Full export of Asha Public School (DATA-A)");
    expect([...zip.keys()].filter((k) => k.startsWith("files/"))).toEqual([expect.stringMatching(/^files\/\d{4}\/\d{2}\/.+-Asha-TC\.pdf$/)]);
  });

  it("holds nothing of another school, and no password or token", async () => {
    for (const [name, data] of zip) {
      expect(data.toString("utf8"), name).not.toContain("Zeta");
      expect(data.toString("utf8"), name).not.toContain(w.B.id);
      if (name.endsWith(".csv")) expect(csvRows(data)[0].filter((h) => /hash|token|secret|password/.test(h)), name).toEqual([]);
    }
  });

  it("each download is counted and audited; another school can't open it", async () => {
    await asA((tx) => openExport(tx, principalA, w.A.id, exportId, "admin"));
    const [row] = await asA((tx) => listExports(tx, w.A.id, 1));
    expect(row.downloads).toBe(2);
    expect(await logOf(w.A.id, "data.export_downloaded")).toHaveLength(2);
    await expect(withTenant({ schoolId: w.B.id, userId: w.B.principal }, (tx) => openExport(tx, { userId: w.B.principal, name: "Zeta Principal" }, w.B.id, exportId, "admin"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    // under School B's scope the row isn't even visible, whatever school is asked for
    await expect(withTenant({ schoolId: w.B.id, userId: w.B.principal }, (tx) => openExport(tx, { userId: w.B.principal, name: "Zeta Principal" }, w.A.id, exportId, "admin"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("expires after 7 days: the file is removed and it can't be downloaded", async () => {
    const path = (await asA((tx) => openExport(tx, principalA, w.A.id, exportId, "admin"))).path;
    expect(existsSync(path)).toBe(true);
    // 7 days on, for this export only (the worker's pass covers every school)
    await withSystem((tx) => tx.update(dataExports).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(dataExports.id, exportId)));
    await runExports();
    const [after] = await asA((tx) => listExports(tx, w.A.id, 1));
    expect(after.status).toBe("expired");
    expect(existsSync(path)).toBe(false);
    await expect(asA((tx) => openExport(tx, principalA, w.A.id, exportId, "admin"))).rejects.toMatchObject({ code: "EXPORT_NOT_READY" });
  });

  it("VPS can make one for the school, with a reason, and the school sees it in its log", async () => {
    const row = await withSystem((tx) => requestExport(tx, vps, w.A.id, "platform", "Principal's email of 9 December"));
    expect(row.surface).toBe("platform");
    const [entry] = (await logOf(w.A.id, "data.export_requested")).filter((e) => e.surface === "platform");
    expect(entry).toMatchObject({ actorName: "Ravi from VPS (VPS)", reason: "Principal's email of 9 December" });
    await runExports();
    const [built] = await withSystem((tx) => tx.select().from(dataExports).where(eq(dataExports.id, row.id)));
    expect(built.status).toBe("ready");
  });
});

describe("deleting a school's data on request", () => {
  const ask = { reason: "Principal's signed letter of 1 December", confirmCode: "data-b" };

  it("only a suspended school, with a reason and its code typed", async () => {
    await expect(withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, ask))).rejects.toMatchObject({ code: "SCHOOL_NOT_SUSPENDED" });
    await withSystem((tx) => setSchoolStatus(tx, vps, w.B.id, "suspended", "Leaving VPS at their request"));
    await expect(withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, { ...ask, confirmCode: "DATA-A" }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, { ...ask, reason: "asked" }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("is scheduled 30 days ahead, can't be reactivated meanwhile, and can be cancelled", async () => {
    const now = new Date();
    const due = await withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, ask, now));
    expect(due.getTime() - now.getTime()).toBe(30 * 86_400_000);
    await expect(withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, ask))).rejects.toMatchObject({ code: "DELETION_SCHEDULED" });
    await expect(withSystem((tx) => setSchoolStatus(tx, vps, w.B.id, "active", "Changed our mind"))).rejects.toMatchObject({ code: "DELETION_SCHEDULED" });
    // not due yet
    expect(await purgeSchool(w.B.id)).toBeNull();
    await withSystem((tx) => cancelDeletion(tx, vps, w.B.id));
    const [s] = await withSystem((tx) => tx.select().from(schools).where(eq(schools.id, w.B.id)));
    expect(s.deletionDueAt).toBeNull();
    expect((await logOf(w.B.id, "school.deletion_scheduled")).length).toBe(1);
    expect((await logOf(w.B.id, "school.deletion_cancelled")).length).toBe(1);
  });

  it("when due, every row and file goes, and logins only this school had", async () => {
    await withSystem((tx) => scheduleDeletion(tx, vps, w.B.id, ask));
    const folder = schoolStorageDir(w.B.id);
    expect(existsSync(folder)).toBe(true);
    // not due yet: the worker's pass leaves it
    expect((await runDeletions()).filter((d) => d.code === "DATA-B")).toEqual([]);
    // 30 days on, for this school only (the worker's pass covers every school)
    await withSystem((tx) => tx.update(schools).set({ deletionDueAt: new Date(Date.now() - 1000) }).where(eq(schools.id, w.B.id)));
    const done = await runDeletions();
    expect(done.filter((d) => d.code === "DATA-B")).toEqual([expect.objectContaining({ code: "DATA-B", students: 1, loginsKept: 1 })]);

    expect(await withSystem((tx) => tx.select().from(schools).where(eq(schools.id, w.B.id)))).toEqual([]);
    for (const { table } of await schoolTables()) {
      const [{ n }] = await withSystem((tx) => tx.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)} where school_id = ${w.B.id}`));
      expect(n, table).toBe(0);
    }
    expect(existsSync(folder)).toBe(false);
    // Zeta's own people are gone; the mother with a child at School A keeps her login and that child
    const left = await withSystem((tx) => tx.select({ mobile: users.mobile }).from(users).where(sql`${users.mobile} like ${`${m(0).slice(0, -3)}%`}`));
    const mobiles = left.map((u) => u.mobile);
    expect(mobiles).not.toContain(m(110)); // Zeta father
    expect(mobiles).not.toContain(m(101)); // Zeta principal
    expect(mobiles).toContain(SHARED);
    expect(mobiles).toContain(m(10)); // Asha father
    const [mother] = await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, SHARED)));
    const links = await withSystem((tx) => tx.select().from(guardianLinks).where(eq(guardianLinks.userId, mother.id)));
    expect(links.map((l) => l.studentId)).toEqual([w.A.kid]);
    // School A is untouched
    expect(existsSync(schoolStorageDir(w.A.id))).toBe(true);
  });

  it("leaves one line in the platform log", async () => {
    const rows = await withSystem((tx) => tx.select().from(auditLogs).where(and(isNull(auditLogs.schoolId), eq(auditLogs.entityId, w.B.id))));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "school.deleted", reason: ask.reason, summary: "Deleted all data of Zeta Public School (DATA-B) as the school asked" });
    expect(rows[0].after).toMatchObject({ code: "DATA-B", scheduledBy: "Ravi from VPS", students: 1 });
  });
});
