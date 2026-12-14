"use server";

import { revalidatePath } from "next/cache";
import type { Tx } from "@/server/db/client";
import { runAction } from "@/server/auth/run-action";
import { requestMeta } from "@/server/auth/web";
import { assertCan, withAdmin } from "@/server/context/admin";
import type { PermissionScope } from "./types";
import { createRole, deleteRole, setRolePermissions, setStaffRoles, updateRole, type Actor, type RoleInput } from "./manage";

/** Every roles action: signed-in admin with "Manage roles & permissions", in their school's tenant scope. */
function rolesAction<T>(fn: (tx: Tx, actor: Actor) => Promise<T>) {
  return runAction(async () => {
    const { ip } = await requestMeta();
    const out = await withAdmin((tx, ctx) => {
      assertCan(ctx, "roles.manage", "manage roles & permissions");
      return fn(tx, { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip });
    });
    revalidatePath("/admin", "layout");
    return out;
  });
}

export async function createRoleAction(input: RoleInput & { copyFromRoleId?: string | null }) {
  return rolesAction(async (tx, actor) => (await createRole(tx, actor, input)).id);
}

export async function updateRoleAction(roleId: string, input: RoleInput) {
  return rolesAction((tx, actor) => updateRole(tx, actor, roleId, input));
}

export async function setRolePermissionsAction(roleId: string, grants: Record<string, PermissionScope>) {
  return rolesAction((tx, actor) => setRolePermissions(tx, actor, roleId, grants));
}

export async function deleteRoleAction(roleId: string) {
  return rolesAction((tx, actor) => deleteRole(tx, actor, roleId));
}

export async function setStaffRolesAction(userId: string, roleIds: string[]) {
  return rolesAction((tx, actor) => setStaffRoles(tx, actor, userId, roleIds));
}
