import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wallClock } from "../src/people/excel";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * Data exports in the audit log (the design: "Audit log for logins, data
 * exports, ..."): every list downloaded as Excel is an entry with the list, the
 * filters, the file and the rows, and the audit log itself downloads as Excel
 * with the page's filters. Times in a sheet are the school's clock.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let adminB: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

/** A workbook from an export route: rows of cell values (header first), dates as their wall-clock ISO text. */
const sheet = async (path: string, token: string) => {
  const r = await api
    .get(path)
    .set(auth(token))
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  if (r.status !== 200) return { status: r.status, rows: [] as string[][], name: "" };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body as never);
  const rows: string[][] = [];
  wb.worksheets[0]!.eachRow((row) =>
    rows.push((row.values as unknown[]).slice(1).map((v) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)))),
  );
  return { status: r.status, rows, name: String(r.headers["content-disposition"] ?? "") };
};

type Entry = { id: string; at: string; action: string; subject: string | null; actor: { name: string }; after: Record<string, unknown> | null };
const log = async (token: string, query = "") => {
  const r = await api.get(`/api/v2/audit${query}`).set(auth(token));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.items as Entry[];
};

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("a list downloaded as Excel", () => {
  it("is an entry in the audit log: which list, the filters, the file and how many rows", async () => {
    const staff = await sheet("/api/v2/staff/export", admin);
    expect(staff.status).toBe(200);
    const parents = await sheet("/api/v2/parents/export?q=sharma&app=never", admin);
    expect(parents.status).toBe(200);

    const [p, s] = await log(admin, "?action=data.");
    expect(s).toMatchObject({ action: "data.export", subject: "Staff", actor: { name: "Admin A" } });
    // the sheet's own rows: everyone on the staff list, under the header
    expect(s!.after).toMatchObject({ list: "Staff", rows: staff.rows.length - 1, filters: null });
    expect(String(s!.after!.file)).toMatch(/\.xlsx$/);
    expect(p).toMatchObject({ subject: "Parents", after: { list: "Parents", rows: 0, filters: { q: "sharma", app: "never" } } });
  });

  it("is recorded only when the file is made: a refused or failed download leaves no entry", async () => {
    const before = (await log(admin, "?action=data.")).length;
    expect((await sheet("/api/v2/parents/export?app=nope", admin)).status).toBe(422);
    expect((await sheet("/api/v2/audit/export", teacher)).status).toBe(403);
    expect((await sheet(`/api/v2/attendance/sections/${crypto.randomUUID()}/month/export?month=2026-12`, admin)).status).toBe(404);
    expect((await log(admin, "?action=data.")).length).toBe(before);
  });
});

describe("the audit log as Excel", () => {
  it("has every entry with its time on the school's clock, the change field by field, and logs its own download", async () => {
    // a change with a before and after: a new role, then renamed
    const role = await api.post("/api/v2/roles").set(auth(admin)).send({ name: "Exam cell", color: "#7c3aed" });
    expect(role.status, JSON.stringify(role.body)).toBe(201);
    expect((await api.patch(`/api/v2/roles/${role.body.id}`).set(auth(admin)).send({ name: "Exam office" })).status).toBe(200);
    const entries = await log(admin, "?limit=100");

    const all = await sheet("/api/v2/audit/export", admin);
    expect(all.status).toBe(200);
    expect(all.name).toMatch(/Audit log \d{4}-\d{2}-\d{2}\.xlsx/);
    expect(all.rows[0]).toEqual(["When", "Who", "What", "About", "Changes", "From (IP address)"]);
    // the same entries as the page, newest first, then the note
    const body = all.rows.slice(1, entries.length + 1);
    expect(body.map((r) => r[1])).toEqual(entries.map((e) => e.actor.name));
    expect(all.rows.at(-1)![0]).toBe(`${entries.length} entries, newest first, times in the school's time zone.`);

    const renamed = entries.findIndex((e) => e.action === "role.update");
    expect(body[renamed]!.slice(1, 5)).toEqual(["Admin A", "Renamed or changed a role", "Exam office", "Name: Exam cell → Exam office"]);
    // 10:00 in India is 10:00 in the sheet, not 04:30
    expect(body[renamed]![0]).toBe(
      wallClock(new Date(entries[renamed]!.at), "Asia/Kolkata")
        .toISOString()
        .replace(/\.\d{3}Z$/, ".000Z"),
    );
    expect(body[renamed]![0]).not.toBe(new Date(entries[renamed]!.at).toISOString());
    const downloads = body.filter((r) => r[2] === "Downloaded a list to Excel").map((r) => r[3]);
    expect(downloads).toEqual(["Parents", "Staff"]);

    // its own download is now the newest entry
    const [own] = await log(admin);
    expect(own).toMatchObject({ action: "data.export", subject: "Audit log", after: { list: "Audit log", rows: entries.length } });
  });

  it("takes the page's filters, which the note and the file name repeat", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const roles = await sheet(`/api/v2/audit/export?action=role.&from=${today}&to=${today}`, admin);
    expect(roles.name).toContain(`Audit log ${today}.xlsx`);
    expect(roles.rows.slice(1, -1).map((r) => r[2])).toEqual(["Renamed or changed a role", "Created a role"]);
    expect(roles.rows.at(-1)![0]).toBe(`2 entries, newest first, times in the school's time zone. Filters: from ${today} to ${today}, Roles and permissions.`);

    const mine = await sheet(`/api/v2/audit/export?actorId=${w.people.adminA.id}&q=exam`, admin);
    expect(mine.rows.at(-1)![0]).toContain('Filters: by Admin A, matching "exam".');
    expect((await sheet("/api/v2/audit/export?from=yesterday", admin)).status).toBe(422);
  });

  it("is the school's own log: another school's download has none of these entries", async () => {
    const b = await sheet("/api/v2/audit/export", adminB);
    expect(b.status).toBe(200);
    expect(b.rows.flat().join(" ")).not.toContain("Admin A");
    expect(b.rows.flat().join(" ")).not.toContain("Exam office");
    // filtering School A's log on someone from School B names no one
    const probe = await sheet(`/api/v2/audit/export?actorId=${w.people.adminB.id}`, admin);
    expect(probe.rows.flat().join(" ")).not.toContain("Admin B");
    expect(probe.rows.at(-1)![0]).toBe("0 entries, newest first, times in the school's time zone. Filters: by the person chosen.");
  });
});

describe("times in every Excel download", () => {
  it("are the school's clock (Excel keeps no time zone)", () => {
    expect(wallClock(new Date("2026-12-23T04:30:00Z"), "Asia/Kolkata").toISOString()).toBe("2026-12-23T10:00:00.000Z");
    expect(wallClock(new Date("2026-12-23T20:00:00Z"), "Asia/Kolkata").toISOString()).toBe("2026-12-24T01:30:00.000Z");
  });
});
