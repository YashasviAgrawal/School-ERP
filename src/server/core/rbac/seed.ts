import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { rolePermissions, roles } from "./schema";
import { DEFAULT_ROLES } from "./registry";

/** On onboarding, the default roles from the permission matrix are created for the school. */
export async function seedDefaultRoles(tx: Tx, schoolId: string) {
  const out: Record<string, string> = {};
  for (const def of DEFAULT_ROLES) {
    const [existing] = await tx.select().from(roles).where(and(eq(roles.schoolId, schoolId), eq(roles.systemKey, def.systemKey)));
    const role =
      existing ??
      (
        await tx
          .insert(roles)
          .values({ schoolId, name: def.name, description: def.description, color: def.color, isSystem: true, systemKey: def.systemKey })
          .returning()
      )[0];
    if (!existing) {
      await tx.insert(rolePermissions).values(def.grants.map((g) => ({ schoolId, roleId: role.id, permissionKey: g.key, scope: g.scope })));
    }
    out[def.systemKey] = role.id;
  }
  return out as Record<(typeof DEFAULT_ROLES)[number]["systemKey"], string>;
}
