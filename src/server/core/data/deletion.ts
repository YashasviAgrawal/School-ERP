import { and, eq, inArray, isNotNull, lte, notExists, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withSystem } from "@/server/db/tenant";
import { schools } from "@/server/core/platform/schema";
import { platformStaff, users } from "@/server/core/identity/schema";
import { guardianLinks, staff, studentLogins, students } from "@/server/core/people/schema";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { removeSchoolStorage } from "@/server/core/files";

/**
 * Deleting a school's data on its request (doc, DPDP: "export or deletion of a school's data
 * on request"). VPS processes the data for the school, so the school asks (in writing) and VPS
 * carries it out from the console: the school is suspended first, the deletion is scheduled
 * 30 days ahead so a mistake can still be undone, and the worker then removes every row and
 * file. Logins that belong to no other school go too; a parent or teacher who is also at
 * another school keeps their login there. What survives is one line in the platform audit log.
 */
export const DELETION_GRACE_DAYS = 30;

export type DeletionActor = { userId: string; name: string; ip?: string | null };

const platformNote = (tx: Tx, actor: DeletionActor, schoolId: string, action: string, summary: string, reason?: string) =>
  audit(tx, { schoolId, actorId: actor.userId, actorName: `${actor.name} (VPS)`, surface: "platform", action, entity: "school", entityId: schoolId, summary, reason, ip: actor.ip });

export async function scheduleDeletion(tx: Tx, actor: DeletionActor, schoolId: string, input: { reason: string; confirmCode: string }, now = new Date()) {
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId)).for("update");
  if (!school) throw Errors.notFound("School");
  if (school.status !== "suspended") throw Errors.conflict("SCHOOL_NOT_SUSPENDED", "Suspend the school first, so nobody is using it while its data is deleted.");
  if (school.deletionDueAt) throw Errors.conflict("DELETION_SCHEDULED", "This school's data is already being deleted.");
  const reason = input.reason.trim();
  if (reason.length < 10) throw Errors.validation("Say who asked and how (at least 10 characters), for example the principal's signed letter of 3 December.");
  if (input.confirmCode.trim().toUpperCase() !== school.code.toUpperCase()) throw Errors.validation(`Type the school code, ${school.code}, to confirm.`);
  const due = new Date(now.getTime() + DELETION_GRACE_DAYS * 86_400_000);
  await tx.update(schools).set({ deletionDueAt: due, deletionRequestedBy: actor.name, deletionReason: reason }).where(eq(schools.id, schoolId));
  await platformNote(tx, actor, schoolId, "school.deletion_scheduled", `All of ${school.name}'s data will be deleted on ${due.toISOString().slice(0, 10)}`, reason);
  return due;
}

export async function cancelDeletion(tx: Tx, actor: DeletionActor, schoolId: string) {
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId)).for("update");
  if (!school) throw Errors.notFound("School");
  if (!school.deletionDueAt) return;
  await tx.update(schools).set({ deletionDueAt: null, deletionRequestedBy: null, deletionReason: null }).where(eq(schools.id, schoolId));
  await platformNote(tx, actor, schoolId, "school.deletion_cancelled", `Deletion of ${school.name}'s data cancelled`);
}

/**
 * Deletes one school whose deletion is due: every row (through the school's foreign keys),
 * logins that belonged only to it, then its files. Returns what was removed, or null if the
 * school is not due (cancelled, reactivated or already gone).
 */
export async function purgeSchool(schoolId: string, now = new Date()) {
  const result = await withSystem(async (tx) => {
    const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId)).for("update");
    if (!school || !school.deletionDueAt || school.deletionDueAt > now || school.status !== "suspended") return null;
    const people = [
      ...new Set([
        ...(await tx.select({ id: staff.userId }).from(staff).where(eq(staff.schoolId, schoolId))).map((r) => r.id),
        ...(await tx.select({ id: guardianLinks.userId }).from(guardianLinks).where(eq(guardianLinks.schoolId, schoolId))).map((r) => r.id),
        // students' own logins belong to nothing else
        ...(await tx.select({ id: studentLogins.userId }).from(studentLogins).where(eq(studentLogins.schoolId, schoolId))).map((r) => r.id),
      ]),
    ];
    const [{ n: studentCount }] = await tx.select({ n: sql<number>`count(*)::int` }).from(students).where(eq(students.schoolId, schoolId));

    await tx.delete(schools).where(eq(schools.id, schoolId));

    // logins with nothing left anywhere: no school, no child, not VPS staff
    let removed: string[] = [];
    if (people.length) {
      removed = (
        await tx
          .delete(users)
          .where(
            and(
              inArray(users.id, people),
              notExists(tx.select({ x: sql`1` }).from(staff).where(eq(staff.userId, users.id))),
              notExists(tx.select({ x: sql`1` }).from(guardianLinks).where(eq(guardianLinks.userId, users.id))),
              notExists(tx.select({ x: sql`1` }).from(platformStaff).where(eq(platformStaff.userId, users.id))),
            ),
          )
          .returning({ id: users.id })
      ).map((r) => r.id);
      if (removed.length) await tx.execute(sql`delete from idempotency_keys where user_id in (${sql.join(removed.map((id) => sql`${id}`), sql`, `)})`);
    }

    const counts = { students: studentCount, logins: people.length, loginsRemoved: removed.length, loginsKept: people.length - removed.length };
    // the one record that outlives the school: in the platform log, not the school's own
    await audit(tx, {
      schoolId: null,
      actorName: "VPS (scheduled deletion)",
      surface: "platform",
      action: "school.deleted",
      entity: "school",
      entityId: schoolId,
      summary: `Deleted all data of ${school.name} (${school.code}) as the school asked`,
      reason: school.deletionReason ?? undefined,
      after: { code: school.code, name: school.name, scheduledBy: school.deletionRequestedBy, scheduledFor: school.deletionDueAt.toISOString(), ...counts },
    });
    return { code: school.code, name: school.name, ...counts };
  });
  if (result) await removeSchoolStorage(schoolId);
  return result;
}

/** The worker's pass: carries out deletions that are due. */
export async function runDeletions(now = new Date()) {
  const due = await withSystem((tx) =>
    tx
      .select({ id: schools.id })
      .from(schools)
      .where(and(isNotNull(schools.deletionDueAt), lte(schools.deletionDueAt, now), eq(schools.status, "suspended"))),
  );
  const done = [];
  for (const s of due) {
    const r = await purgeSchool(s.id, now);
    if (r) {
      console.log(`[deletions] deleted ${r.code}: ${r.students} students, ${r.loginsRemoved} logins removed, ${r.loginsKept} kept`);
      done.push(r);
    }
  }
  return done;
}
