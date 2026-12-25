import type { TeacherOption } from "@erp/contracts";

/** Staff grouped by role for a picker, keeping the API's order (teachers come first). */
export function byRole(teachers: TeacherOption[]): { role: string; list: TeacherOption[] }[] {
  const groups = new Map<string, TeacherOption[]>();
  for (const t of teachers) groups.set(t.role, [...(groups.get(t.role) ?? []), t]);
  return [...groups].map(([role, list]) => ({ role, list }));
}
