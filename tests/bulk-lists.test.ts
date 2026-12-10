/**
 * Bulk actions and Excel export on admin lists (doc, admin panel: "Bulk actions and Excel import
 * and export on every list"). School A's office gives a role to several staff at once and approves
 * a batch of parent requests; School B's rows can't be reached from A.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { and, eq, inArray } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient, type Tx } from "@/server/db/client";
import { auditLogs } from "@/server/core/audit/schema";
import { staff } from "@/server/core/people/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { addRoleToStaff, listRoles } from "@/server/core/rbac/manage";
import { listStaff } from "@/server/core/people/staff";
import { requests } from "@/server/modules/requests/schema";
import { approveMany, familyActorFor, listTypes, raiseRequest, schoolList, type SchoolActor } from "@/server/modules/requests/service";
import { listWorkbook } from "@/server/core/excel";
import { addDays } from "@/lib/dates";
import { TODAY, TZ, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup } = twoSchools({ hex: "ebeb", code: "BULK", prefix: "9876546" });

beforeAll(setup, 60_000);
afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

const asA = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: w.A.id, userId: w.A.principal }, fn);
const actorA = () => ({ schoolId: w.A.id, userId: w.A.principal, name: "Asha Principal" });
const staffOf = (schoolId: string) => withSystem((tx) => tx.select({ id: staff.id, userId: staff.userId }).from(staff).where(eq(staff.schoolId, schoolId)));
const rolesOfUser = (schoolId: string, userId: string) =>
  withSystem((tx) => tx.select({ roleId: userRoles.roleId }).from(userRoles).where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, userId)))).then((r) => r.map((x) => x.roleId));

describe("the Excel file of a list", () => {
  it("has a coloured, frozen header with filters, real dates, and times in the school's zone", async () => {
    const buf = await listWorkbook({
      sheet: "Staff",
      columns: [{ header: "Name" }, { header: "Joined", type: "date" }, { header: "Last signed in", type: "datetime" }, { header: "Periods", type: "number" }],
      rows: [
        ["Asha", "2024-06-01", "2026-12-09T04:30:00.000Z", 28],
        ["Bina", null, null, 0],
      ],
      timeZone: TZ,
      note: "Only the newest entries.",
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Staff")!;
    expect(ws.getRow(1).values).toEqual([undefined, "Name", "Joined", "Last signed in", "Periods"]);
    expect(ws.getCell("A1").font?.bold).toBe(true);
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(ws.autoFilter).toBeTruthy();
    // a calendar date stays that day; 04:30 UTC is 10:00 in India
    expect((ws.getCell("B2").value as Date).toISOString()).toBe("2024-06-01T00:00:00.000Z");
    expect((ws.getCell("C2").value as Date).toISOString().slice(11, 16)).toBe("10:00");
    expect(ws.getCell("D2").value).toBe(28);
    expect(ws.getCell("B3").value).toBeNull();
    expect(ws.getCell("A5").value).toBe("Only the newest entries.");
  });
});

describe("giving a role to several staff at once", () => {
  it("adds the role and keeps the roles they already had", async () => {
    const roles = await asA((tx) => listRoles(tx, w.A.id));
    const office = roles.find((r) => r.systemKey === "office_staff")!;
    const teacherRole = roles.find((r) => r.systemKey === "teacher")!;
    const people = await staffOf(w.A.id);
    expect(people).toHaveLength(2);
    const teacherBefore = await rolesOfUser(w.A.id, w.A.teacher);

    const out = await asA((tx) => addRoleToStaff(tx, actorA(), people.map((p) => p.id), office.id));
    expect(out).toEqual({ role: office.name, added: 2, already: 0 });
    const teacherAfter = await rolesOfUser(w.A.id, w.A.teacher);
    expect(teacherAfter).toEqual(expect.arrayContaining([...teacherBefore, office.id]));
    expect(teacherAfter).toContain(teacherRole.id);
    const list = await asA((tx) => listStaff(tx, w.A.id, w.A.sessionId, { roleId: office.id }));
    expect(list).toHaveLength(2);

    // asking again changes nothing
    expect(await asA((tx) => addRoleToStaff(tx, actorA(), people.map((p) => p.id), office.id))).toMatchObject({ added: 0, already: 2 });
    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, w.A.id), eq(auditLogs.action, "staff.roles_changed"))));
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => l.summary)).toEqual(expect.arrayContaining([expect.stringContaining(`also has the ${office.name} role`)]));
  });

  it("can't reach another school's staff or roles", async () => {
    const roles = await asA((tx) => listRoles(tx, w.A.id));
    const office = roles.find((r) => r.systemKey === "office_staff")!;
    const [b] = await staffOf(w.B.id);
    await expect(asA((tx) => addRoleToStaff(tx, actorA(), [b.id], office.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const rolesB = await withTenant({ schoolId: w.B.id, userId: w.B.principal }, (tx) => listRoles(tx, w.B.id));
    const [a] = await staffOf(w.A.id);
    await expect(asA((tx) => addRoleToStaff(tx, actorA(), [a.id], rolesB[0].id))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(asA((tx) => addRoleToStaff(tx, actorA(), [], office.id))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("approving several parent requests at once", () => {
  const ids = { leave: "", meeting: "", cert: "", leave2: "" };
  let office: SchoolActor;
  let classTeacher: SchoolActor;

  beforeAll(async () => {
    const perms = (userId: string) => withTenant({ schoolId: w.A.id, userId }, (tx) => loadPermissionSet(tx, w.A.id, userId, w.A.sessionId));
    office = { ...actorA(), perms: await perms(w.A.principal), surface: "admin" };
    classTeacher = { schoolId: w.A.id, userId: w.A.teacher, name: "Asha Teacher", perms: await perms(w.A.teacher), surface: "teacher" };
    await withTenant({ schoolId: w.A.id, userId: w.A.parent }, async (tx) => {
      const dad = await familyActorFor(tx, w.A.id, w.A.parent, w.A.kid);
      const type = async (k: string) => (await listTypes(tx, w.A.id)).find((t) => t.kind === k)!.id;
      ids.leave = (await raiseRequest(tx, dad, { typeId: await type("leave"), fromDate: TODAY, toDate: addDays(TODAY, 1), reason: "Fever" }, null, TODAY)).id;
      ids.leave2 = (await raiseRequest(tx, dad, { typeId: await type("leave"), fromDate: addDays(TODAY, 5), toDate: addDays(TODAY, 5), reason: "Family wedding" }, null, TODAY)).id;
      ids.meeting = (await raiseRequest(tx, dad, { typeId: await type("meeting"), topic: "About the maths test" }, null, TODAY)).id;
      ids.cert = (await raiseRequest(tx, dad, { typeId: await type("certificate"), certificate: "bonafide", purpose: "Passport application" }, null, TODAY)).id;
    });
  });

  const statusOf = (list: string[]) => withSystem((tx) => tx.select({ id: requests.id, status: requests.status }).from(requests).where(inArray(requests.id, list))).then((r) => Object.fromEntries(r.map((x) => [x.id, x.status])));

  it("lets a class teacher approve their class's requests, and skips what goes to the office", async () => {
    const out = await asA((tx) => approveMany(tx, classTeacher, [ids.leave, ids.cert], TODAY));
    expect(out.approved).toEqual([ids.leave]);
    expect(out.skipped).toEqual([{ id: ids.cert, reason: expect.any(String) }]);
    expect(await statusOf([ids.leave, ids.cert])).toEqual({ [ids.leave]: "approved", [ids.cert]: "submitted" });
  });

  it("approves the rest for the office, and leaves questions, closed requests and other schools alone", async () => {
    const out = await asA((tx) => approveMany(tx, office, [ids.meeting, ids.cert, ids.leave2, ids.leave, w.A.request, w.B.request, ids.cert], TODAY));
    expect(out.approved).toEqual([ids.meeting, ids.cert, ids.leave2]);
    expect(out.skipped).toEqual([
      { id: ids.leave, reason: "Already approved" },
      { id: w.A.request, reason: "Questions need an answer" },
      { id: w.B.request, reason: "Not found" },
    ]);
    expect(await statusOf([ids.meeting, ids.cert, ids.leave2, w.A.request])).toEqual({ [ids.meeting]: "approved", [ids.cert]: "approved", [ids.leave2]: "approved", [w.A.request]: "submitted" });
    const [bReq] = await withSystem((tx) => tx.select({ status: requests.status }).from(requests).where(eq(requests.id, w.B.request)));
    expect(bReq.status).toBe("submitted");
    // what the Excel export lists for "closed"
    const closed = await asA((tx) => schoolList(tx, w.A.id, office.perms, { view: "closed" }, 5000));
    expect(closed.map((r) => r.id).sort()).toEqual([ids.leave, ids.leave2, ids.meeting, ids.cert].sort());
  });

  it("refuses an empty or oversized batch", async () => {
    await expect(asA((tx) => approveMany(tx, office, [], TODAY))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    await expect(asA((tx) => approveMany(tx, office, many, TODAY))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
