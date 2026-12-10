import { boolean, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";

/** A role is a named set of permissions; every role belongs to one school. */
export const roles = pgTable(
  "roles",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text(),
    color: text().notNull().default("#6366f1"),
    isSystem: boolean().notNull().default(false),
    systemKey: text({ enum: ["principal", "school_admin", "teacher", "office_staff", "accountant"] }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("roles_school_id_uq").on(t.schoolId, t.id), unique("roles_name_uq").on(t.schoolId, t.name)],
);

/**
 * scope 'school'   = the action on any data in the school
 * scope 'assigned' = only data the person is assigned to (class/subject teacher)
 */
export const rolePermissions = pgTable(
  "role_permissions",
  {
    schoolId: uuid().notNull(),
    roleId: uuid().notNull(),
    permissionKey: text().notNull(),
    scope: text({ enum: ["school", "assigned"] }).notNull().default("school"),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionKey] }),
    tenantFk("fk_rp_role", t.schoolId, t.roleId, roles.schoolId, roles.id),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    schoolId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.schoolId, t.userId, t.roleId] }),
    tenantFk("fk_ur_role", t.schoolId, t.roleId, roles.schoolId, roles.id),
  ],
);
