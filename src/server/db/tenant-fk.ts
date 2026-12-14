import { foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Guard rail from the design doc: every foreign key between school-owned
 * tables includes school_id, so a row can never point at another school's row.
 * The parent table must declare `unique().on(t.schoolId, t.id)`.
 */
export function tenantFk(
  name: string,
  schoolId: AnyPgColumn,
  column: AnyPgColumn,
  parentSchoolId: AnyPgColumn,
  parentId: AnyPgColumn,
  onDelete: "cascade" | "restrict" | "set null" | "no action" = "cascade",
) {
  return foreignKey({
    name,
    columns: [schoolId, column],
    foreignColumns: [parentSchoolId, parentId],
  }).onDelete(onDelete);
}
