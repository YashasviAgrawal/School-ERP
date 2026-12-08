import { and, desc, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { academicSessions } from "./schema";

export type AcademicSession = typeof academicSessions.$inferSelect;

export async function getCurrentSession(tx: Tx, schoolId: string) {
  const [s] = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.status, "current")));
  return s ?? null;
}

export async function listSessions(tx: Tx, schoolId: string) {
  return tx.select().from(academicSessions).where(eq(academicSessions.schoolId, schoolId)).orderBy(desc(academicSessions.startDate));
}
