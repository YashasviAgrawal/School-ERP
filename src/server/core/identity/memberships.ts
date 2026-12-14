import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { guardianLinks, staff } from "@/server/core/people/schema";

/**
 * Identity core: does this person also belong to another school (as a parent
 * or as staff)? Returns a count only — never which schools — so a school can
 * decide whether it may change a shared login without seeing anything else.
 */
export async function otherSchoolCount(userId: string, schoolId: string) {
  return withSystem(async (tx) => {
    const [r] = await tx.execute<{ n: number }>(sql`
      select count(distinct school_id)::int as n from (
        select ${guardianLinks.schoolId} as school_id from ${guardianLinks}
          where ${and(eq(guardianLinks.userId, userId), eq(guardianLinks.active, true), ne(guardianLinks.schoolId, schoolId))}
        union
        select ${staff.schoolId} from ${staff}
          where ${and(eq(staff.userId, userId), isNull(staff.deletedAt), eq(staff.status, "active"), ne(staff.schoolId, schoolId))}
      ) s`);
    return Number(r?.n ?? 0);
  });
}
