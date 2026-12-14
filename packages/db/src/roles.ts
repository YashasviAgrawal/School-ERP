import { DEFAULT_ROLES, inPlan } from "@erp/contracts";
import type { Tx } from "./client.js";

/**
 * Give a school its default roles (School admin, Principal, Accountant,
 * Front office, Teacher, Student, Parent) with their permissions. Safe to run
 * again: roles are matched by their key, and a role the school already has
 * keeps its name, colour and permissions. Run inside db.school(schoolId).
 *
 * Permissions of modules outside the school's plan are still stored on the
 * role (so they come back if the plan is upgraded) but are never in effect.
 */
export async function ensureDefaultRoles(tx: Tx, schoolId: string) {
  const existing = await tx.role.findMany({ where: { schoolId, key: { not: null } }, select: { key: true, id: true } });
  const have = new Map(existing.map((r) => [r.key!, r.id]));
  const ids: Record<string, string> = {};
  for (const r of DEFAULT_ROLES) {
    const found = have.get(r.key);
    if (found) {
      ids[r.key] = found;
      continue;
    }
    const role = await tx.role.create({
      data: { schoolId, key: r.key, name: r.name, description: r.description, audience: r.audience, color: r.color, editable: r.editable },
    });
    if (r.grants.length) {
      await tx.rolePermission.createMany({ data: r.grants.map((g) => ({ schoolId, roleId: role.id, permission: g.key, scope: g.scope })) });
    }
    ids[r.key] = role.id;
  }
  return ids as Record<(typeof DEFAULT_ROLES)[number]["key"], string>;
}

/** The permissions a role really has in a school: its grants that the plan includes. */
export function effectivePermissions(grants: { permission: string; scope: "all" | "assigned" }[], planModules: readonly string[]) {
  const out: Record<string, "all" | "assigned"> = {};
  for (const g of grants) if (inPlan(g.permission, planModules)) out[g.permission] = g.scope;
  return out;
}
