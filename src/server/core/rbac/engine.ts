import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { rolePermissions, roles, userRoles } from "./schema";
import { ALL_PERMISSIONS, MODULES, PERMISSION_INDEX } from "./registry";
import type { PermissionScope } from "./types";
import { staff } from "@/server/core/people/schema";
import { teacherAssignments } from "@/server/core/academics/schema";
import { schoolModules } from "@/server/core/platform/schema";

export type Assignments = {
  staffId: string | null;
  /** sections where the person is class teacher */
  classTeacherOf: Set<string>;
  /** sectionId → subjectIds the person teaches there */
  subjectsBySection: Map<string, Set<string>>;
};

export type Target = { sectionId?: string | null; subjectId?: string | null };

/**
 * Every request passes two checks (doc "Roles & permissions"):
 *   1. Can this person do the action?  → role grants the permission key
 *   2. On which data?                  → "assigned" scope is narrowed by teacher assignments
 * Disabled modules deny all of their permissions.
 */
export class PermissionSet {
  constructor(
    readonly grants: Map<string, PermissionScope>,
    readonly assignments: Assignments,
    readonly enabledModules: Set<string>,
  ) {}

  moduleEnabled(moduleKey: string) {
    return this.enabledModules.has(moduleKey);
  }

  /** Has the permission in any scope (menu visibility, coarse checks). */
  has(key: string) {
    const mod = PERMISSION_INDEX.get(key)?.module;
    if (mod && !this.enabledModules.has(mod)) return false;
    return this.grants.has(key);
  }

  hasAny(...keys: string[]) {
    return keys.some((k) => this.has(k));
  }

  /** True when the person can act on every section in the school. */
  schoolWide(key: string) {
    return this.has(key) && this.grants.get(key) === "school";
  }

  /** Data-level check for a specific section (and subject). */
  can(key: string, target: Target = {}) {
    if (!this.has(key)) return false;
    if (this.grants.get(key) === "school") return true;
    const { sectionId, subjectId } = target;
    if (!sectionId) return false;
    const rule = PERMISSION_INDEX.get(key)?.assigned ?? "section";
    const isClassTeacher = this.assignments.classTeacherOf.has(sectionId);
    const subjects = this.assignments.subjectsBySection.get(sectionId);
    switch (rule) {
      case "class_teacher":
        return isClassTeacher;
      case "section":
        return isClassTeacher || !!subjects?.size;
      case "subject":
        return isClassTeacher || (!!subjectId && !!subjects?.has(subjectId));
    }
  }

  /** Sections this person may act on for a permission: "all" or a list. */
  sections(key: string): "all" | string[] {
    if (!this.has(key)) return [];
    if (this.grants.get(key) === "school") return "all";
    const rule = PERMISSION_INDEX.get(key)?.assigned ?? "section";
    const ids = new Set(this.assignments.classTeacherOf);
    if (rule !== "class_teacher") for (const s of this.assignments.subjectsBySection.keys()) ids.add(s);
    return [...ids];
  }

  /** Whether the admin panel is useful for this person (any school-wide grant beyond viewing). */
  canUseAdminPanel() {
    for (const [key, scope] of this.grants) {
      if (scope === "school" && !["calendar.view", "timetable.view"].includes(key)) return true;
    }
    return false;
  }

  toJSON() {
    return {
      grants: Object.fromEntries(this.grants),
      modules: [...this.enabledModules],
    };
  }
}

export async function loadEnabledModules(tx: Tx, schoolId: string) {
  const rows = await tx.select().from(schoolModules).where(eq(schoolModules.schoolId, schoolId));
  const set = new Set(MODULES.filter((m) => m.core).map((m) => m.key));
  for (const r of rows) if (r.enabled) set.add(r.moduleKey);
  return set;
}

export async function loadGrants(tx: Tx, schoolId: string, userId: string) {
  const grants = new Map<string, PermissionScope>();
  // Deactivated (or removed) staff hold nothing, even with an unexpired token.
  const [member] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.schoolId, schoolId), eq(staff.userId, userId), eq(staff.status, "active"), isNull(staff.deletedAt)));
  if (!member) return grants;
  // The Principal role always holds every permission (including ones added by
  // new modules later), so a school can never lock itself out.
  const principal = await tx
    .select({ id: roles.id })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, userId), eq(roles.systemKey, "principal")))
    .limit(1);
  if (principal.length) {
    for (const p of ALL_PERMISSIONS) grants.set(p.key, "school");
    return grants;
  }
  const rows = await tx
    .select({ key: rolePermissions.permissionKey, scope: rolePermissions.scope })
    .from(userRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
    .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, userId)));
  for (const r of rows) {
    if (!PERMISSION_INDEX.has(r.key)) continue; // permission retired from the registry
    // "school" beats "assigned" when two roles grant the same permission
    if (grants.get(r.key) !== "school") grants.set(r.key, r.scope);
  }
  return grants;
}

export async function loadAssignments(tx: Tx, schoolId: string, userId: string, sessionId: string | null): Promise<Assignments> {
  const [member] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.schoolId, schoolId), eq(staff.userId, userId)));
  const out: Assignments = { staffId: member?.id ?? null, classTeacherOf: new Set(), subjectsBySection: new Map() };
  if (!member || !sessionId) return out;
  const rows = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId })
    .from(teacherAssignments)
    .where(
      and(
        eq(teacherAssignments.schoolId, schoolId),
        eq(teacherAssignments.staffId, member.id),
        eq(teacherAssignments.sessionId, sessionId),
        eq(teacherAssignments.status, "active"),
      ),
    );
  for (const r of rows) {
    if (!r.subjectId) out.classTeacherOf.add(r.sectionId);
    else {
      const set = out.subjectsBySection.get(r.sectionId) ?? new Set<string>();
      set.add(r.subjectId);
      out.subjectsBySection.set(r.sectionId, set);
    }
  }
  return out;
}

export async function loadPermissionSet(tx: Tx, schoolId: string, userId: string, sessionId: string | null) {
  const [grants, assignments, modules] = await Promise.all([
    loadGrants(tx, schoolId, userId),
    loadAssignments(tx, schoolId, userId, sessionId),
    loadEnabledModules(tx, schoolId),
  ]);
  return new PermissionSet(grants, assignments, modules);
}

/**
 * Active staff who hold a permission for the whole school (the principal always does):
 * the "office" for routing and reminders. Empty when the module is switched off.
 */
export async function staffHolding(tx: Tx, schoolId: string, key: string): Promise<string[]> {
  const mod = PERMISSION_INDEX.get(key)?.module;
  if (mod && !(await loadEnabledModules(tx, schoolId)).has(mod)) return [];
  const rows = await tx.execute<{ user_id: string }>(sql`
    select distinct st.user_id
    from staff st
    join user_roles ur on ur.school_id = st.school_id and ur.user_id = st.user_id
    join roles r on r.id = ur.role_id
    left join role_permissions rp on rp.role_id = r.id and rp.permission_key = ${key} and rp.scope = 'school'
    where st.school_id = ${schoolId} and st.status = 'active' and st.deleted_at is null
      and (r.system_key = 'principal' or rp.role_id is not null)`);
  return rows.map((r) => r.user_id);
}
