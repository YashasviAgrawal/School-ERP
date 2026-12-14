import { eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { users } from "@/server/core/identity/schema";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getSchoolById } from "@/server/core/platform/schools";
import { todayISO } from "@/lib/dates";

/** Shared by the family Fees endpoints: the module is on, and the school's today. */
export async function feesApi(tx: Tx, schoolId: string, userId: string) {
  if (!(await loadEnabledModules(tx, schoolId)).has("fees")) throw Errors.moduleDisabled("Fees");
  const school = await getSchoolById(schoolId);
  const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId));
  return { today: todayISO(school?.timeZone), timeZone: school?.timeZone ?? "Asia/Kolkata", name: u?.name ?? "Parent" };
}
