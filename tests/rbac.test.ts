/**
 * Roles & permissions — the permission matrix from the design doc and the
 * guards that keep a school from locking itself out.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { sqlClient } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools, schoolModules } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { staff } from "@/server/core/people/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { DEFAULT_ROLES, MODULES, TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { PermissionSet, loadPermissionSet, type Assignments } from "@/server/core/rbac/engine";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { createRole, deleteRole, effectiveAccess, setRolePermissions, setStaffRoles, type Actor } from "@/server/core/rbac/manage";

/* ------------------------------------------------------------ pure matrix */

type Key = (typeof DEFAULT_ROLES)[number]["systemKey"];
const grantsOf = (key: Key) => new Map(DEFAULT_ROLES.find((r) => r.systemKey === key)!.grants.map((g) => [g.key, g.scope]));
const allModules = new Set(MODULES.map((m) => m.key));
const none: Assignments = { staffId: null, classTeacherOf: new Set(), subjectsBySection: new Map() };

const S7B = "sec-7b";
const S6A = "sec-6a";
const S8A = "sec-8a";
const MATHS = "sub-maths";
const ENGLISH = "sub-english";

/** Class teacher of 7-B who also teaches Maths in 6-A and 7-B. */
const classTeacher: Assignments = { staffId: "neha", classTeacherOf: new Set([S7B]), subjectsBySection: new Map([[S6A, new Set([MATHS])], [S7B, new Set([MATHS])]]) };
/** Subject teacher only: English in 6-A. */
const subjectTeacher: Assignments = { staffId: "ravi", classTeacherOf: new Set(), subjectsBySection: new Map([[S6A, new Set([ENGLISH])]]) };

const principal = new PermissionSet(grantsOf("principal"), none, allModules);
const admin = new PermissionSet(grantsOf("school_admin"), none, allModules);
const ct = new PermissionSet(grantsOf("teacher"), classTeacher, allModules);
const st = new PermissionSet(grantsOf("teacher"), subjectTeacher, allModules);
const office = new PermissionSet(grantsOf("office_staff"), none, allModules);

describe("default permission matrix (doc: Roles & permissions)", () => {
  // [permission, target, principal, school admin, class teacher of 7-B, English teacher of 6-A, office staff]
  const matrix: [string, { sectionId?: string; subjectId?: string }, boolean, boolean, boolean, boolean, boolean][] = [
    ["settings.manage", {}, true, false, false, false, false],
    ["roles.manage", {}, true, false, false, false, false],
    ["students.manage", {}, true, true, false, false, true],
    ["students.view", { sectionId: S7B }, true, true, true, false, true],
    ["students.view", { sectionId: S6A }, true, true, true, true, true],
    ["students.view", { sectionId: S8A }, true, true, false, false, true],
    ["attendance.mark", { sectionId: S7B }, true, true, true, false, false],
    ["attendance.mark", { sectionId: S6A }, true, true, false, false, false],
    ["attendance.edit_past", { sectionId: S7B }, true, true, false, false, false],
    ["diary.post", { sectionId: S6A, subjectId: MATHS }, true, true, true, false, false],
    ["diary.post", { sectionId: S6A, subjectId: ENGLISH }, true, true, false, true, false],
    ["diary.post", { sectionId: S7B, subjectId: ENGLISH }, true, true, true, false, false],
    ["marks.enter", { sectionId: S6A, subjectId: ENGLISH }, true, true, false, true, false],
    ["marks.verify", { sectionId: S7B }, true, true, true, false, false],
    ["marks.verify", { sectionId: S6A }, true, true, false, false, false],
    ["marks.publish", {}, true, true, false, false, false],
    ["exams.manage", {}, true, true, false, false, false],
    ["timetable.manage", {}, true, true, false, false, false],
    ["timetable.view", {}, true, true, true, true, false],
    ["announcements.send_school", {}, true, true, false, false, false],
    ["announcements.send_own", { sectionId: S6A }, true, true, true, true, false],
    ["requests.act", { sectionId: S7B }, true, true, true, false, false],
    ["requests.act", { sectionId: S6A }, true, true, false, false, false],
    ["guardians.contact", { sectionId: S8A }, true, true, false, false, true],
  ];

  it.each(matrix)("%s on %j", (key, target, p, a, c, s, o) => {
    const t = Object.keys(target).length ? target : { sectionId: S7B };
    expect([principal.can(key, t), admin.can(key, t), ct.can(key, t), st.can(key, t), office.can(key, t)]).toEqual([p, a, c, s, o]);
  });

  it("class teacher and subject teacher are the same role; assignments make the difference", () => {
    expect(ct.grants).toEqual(st.grants);
    expect(ct.sections("attendance.mark")).toEqual([S7B]);
    expect(st.sections("attendance.mark")).toEqual([]);
    expect(new Set(ct.sections("students.view") as string[])).toEqual(new Set([S7B, S6A]));
    expect(admin.sections("attendance.mark")).toBe("all");
  });

  it("only people with school-wide work get the admin panel", () => {
    expect(principal.canUseAdminPanel()).toBe(true);
    expect(admin.canUseAdminPanel()).toBe(true);
    expect(office.canUseAdminPanel()).toBe(true);
    expect(ct.canUseAdminPanel()).toBe(false);
  });

  it("a module that is off denies its permissions, even to the principal", () => {
    const noAttendance = new Set([...allModules].filter((m) => m !== "attendance"));
    const p = new PermissionSet(grantsOf("principal"), none, noAttendance);
    expect(p.has("attendance.mark")).toBe(false);
    expect(p.can("attendance.view", { sectionId: S7B })).toBe(false);
    expect(p.has("students.view")).toBe(true);
  });
});

/* --------------------------------------------------- service + database */

const T = "cccccccc-0000-4000-8000-0000000000c3";
const MOBILES = ["9876500001", "9876500002", "9876500003"];
let ids: { principal: string; admin: string; teacher: string; roles: Record<string, string> };
const actor = (userId: string, name = "Test"): Actor => ({ schoolId: T, userId, name });
const inSchool = <R,>(fn: Parameters<typeof withTenant<R>>[1]) => withTenant<R>({ schoolId: T }, fn);

beforeAll(async () => {
  await withSystem(async (tx) => {
    await tx.delete(schools).where(eq(schools.id, T));
    await tx.delete(users).where(inArray(users.mobile, MOBILES));
    await tx.insert(schools).values({ id: T, code: "RBAC-T", name: "RBAC Test School" });
  });
  ids = await withSystem(async (tx) => {
    const [p, a, t] = await tx
      .insert(users)
      .values([
        { mobile: MOBILES[0], name: "Pooja Principal" },
        { mobile: MOBILES[1], name: "Amit Admin" },
        { mobile: MOBILES[2], name: "Tara Teacher" },
      ])
      .returning();
    await tx.insert(staff).values([
      { schoolId: T, userId: p.id, employeeNo: "T001", designation: "Principal" },
      { schoolId: T, userId: a.id, employeeNo: "T002", designation: "Administrator" },
      { schoolId: T, userId: t.id, employeeNo: "T003" },
    ]);
    await tx.insert(schoolModules).values(TOGGLEABLE_MODULES.map((m) => ({ schoolId: T, moduleKey: m.key, enabled: true })));
    const roles = await seedDefaultRoles(tx, T);
    await tx.insert(userRoles).values([
      { schoolId: T, userId: p.id, roleId: roles.principal },
      { schoolId: T, userId: a.id, roleId: roles.school_admin },
      { schoolId: T, userId: t.id, roleId: roles.teacher },
    ]);
    return { principal: p.id, admin: a.id, teacher: t.id, roles };
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.delete(schools).where(eq(schools.id, T));
    await tx.delete(users).where(inArray(users.mobile, MOBILES));
    await tx.delete(auditLogs).where(eq(auditLogs.schoolId, T));
  });
  await sqlClient.end();
});

describe("role management service", () => {
  it("a custom “Exam coordinator” role works immediately", async () => {
    const roleId = await inSchool(async (tx) => {
      const role = await createRole(tx, actor(ids.principal), { name: "Exam coordinator", description: "Exams and results", color: "#db2777" });
      await setRolePermissions(tx, actor(ids.principal), role.id, { "exams.manage": "school", "marks.publish": "school", "marks.verify": "school" });
      await setStaffRoles(tx, actor(ids.principal), ids.teacher, [ids.roles.teacher, role.id]);
      return role.id;
    });
    const perms = await inSchool((tx) => loadPermissionSet(tx, T, ids.teacher, null));
    expect(perms.has("exams.manage")).toBe(true);
    expect(perms.schoolWide("marks.verify")).toBe(true); // school scope from the new role beats assigned scope from Teacher
    expect(perms.has("roles.manage")).toBe(false);
    expect(perms.canUseAdminPanel()).toBe(true);

    const access = await inSchool((tx) => effectiveAccess(tx, T, ids.teacher, null));
    const verify = access.modules.flatMap((m) => m.permissions).find((p) => p.key === "marks.verify")!;
    expect(verify.via.map((v) => v.name).sort()).toEqual(["Exam coordinator", "Teacher"]);

    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, T), eq(auditLogs.entityId, roleId))));
    expect(logs.map((l) => l.action).sort()).toEqual(["role.created", "role.permissions_changed"]);
  });

  it("role names are unique per school, ignoring case", async () => {
    await expect(inSchool((tx) => createRole(tx, actor(ids.principal), { name: "teacher", color: "#2563eb" }))).rejects.toMatchObject({ code: "ROLE_NAME_TAKEN" });
  });

  it("the Principal role cannot be edited and built-in roles cannot be deleted", async () => {
    await expect(inSchool((tx) => setRolePermissions(tx, actor(ids.principal), ids.roles.principal, {}))).rejects.toMatchObject({ code: "ROLE_LOCKED" });
    await expect(inSchool((tx) => deleteRole(tx, actor(ids.principal), ids.roles.teacher))).rejects.toMatchObject({ code: "SYSTEM_ROLE" });
  });

  it("“Assigned only” is refused for permissions that are always school-wide", async () => {
    await expect(
      inSchool((tx) => setRolePermissions(tx, actor(ids.principal), ids.roles.office_staff, { "exams.manage": "assigned" })),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("the last person who can manage roles cannot lose that access", async () => {
    await expect(inSchool((tx) => setStaffRoles(tx, actor(ids.principal), ids.principal, [ids.roles.teacher]))).rejects.toMatchObject({
      code: "LAST_ROLE_MANAGER",
    });
    // nothing changed: the failed transaction rolled back
    const perms = await inSchool((tx) => loadPermissionSet(tx, T, ids.principal, null));
    expect(perms.has("roles.manage")).toBe(true);
  });

  it("you cannot remove your own access, but another principal can", async () => {
    await inSchool((tx) => setStaffRoles(tx, actor(ids.principal), ids.admin, [ids.roles.school_admin, ids.roles.principal]));
    await expect(inSchool((tx) => setStaffRoles(tx, actor(ids.principal), ids.principal, [ids.roles.school_admin]))).rejects.toMatchObject({
      code: "SELF_LOCKOUT",
    });
    await inSchool((tx) => setStaffRoles(tx, actor(ids.admin), ids.principal, [ids.roles.school_admin]));
    const perms = await inSchool((tx) => loadPermissionSet(tx, T, ids.principal, null));
    expect(perms.has("roles.manage")).toBe(false);
    expect(perms.has("students.manage")).toBe(true);
  });

  it("another school cannot see or change this school's roles", async () => {
    const other = "dddddddd-0000-4000-8000-0000000000d4";
    const rows = await withTenant({ schoolId: other }, (tx) => tx.execute(sql`select count(*)::int as n from roles where school_id = ${T}`));
    expect((rows as unknown as { n: number }[])[0].n).toBe(0);
    await expect(withTenant({ schoolId: other }, (tx) => setRolePermissions(tx, { ...actor(ids.admin), schoolId: other }, ids.roles.teacher, {}))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
