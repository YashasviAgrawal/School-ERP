import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { emit } from "@/server/core/events/emit";
import { students } from "@/server/core/people/schema";
import { academicSessions, enrollments, teacherAssignments } from "./schema";
import { addYears, ensureWritable, nextSessionName, record, shiftDate, type AcademicActor } from "./common";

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

export async function getSession(tx: Tx, schoolId: string, sessionId: string) {
  const [s] = await tx.select().from(academicSessions).where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.id, sessionId)));
  return s ?? null;
}

/** The session the rollover is heading into: the earliest upcoming one after the current session. */
export async function getNextSession(tx: Tx, schoolId: string) {
  const [s] = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.status, "upcoming")))
    .orderBy(academicSessions.startDate)
    .limit(1);
  return s ?? null;
}

/** Name and dates for the session after `from` (or for a first session starting this April). */
export function suggestSession(from: Pick<AcademicSession, "name" | "startDate" | "endDate"> | null, today = new Date()) {
  if (!from) {
    const y = today.getUTCMonth() >= 2 ? today.getUTCFullYear() : today.getUTCFullYear() - 1; // Indian session starts in April
    return { name: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, startDate: `${y}-04-01`, endDate: `${y + 1}-03-31` };
  }
  const startDate = shiftDate(from.endDate, 1);
  return { name: nextSessionName(from.name, Number(startDate.slice(0, 4))), startDate, endDate: shiftDate(addYears(startDate, 1), -1) };
}

const sessionInput = z
  .object({
    name: z.string().trim().min(4, "Name the session, e.g. 2027-28.").max(20),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date."),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date."),
  })
  .refine((v) => v.startDate < v.endDate, { message: "The session must end after it starts.", path: ["endDate"] })
  .refine((v) => (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86_400_000 <= 400, { message: "A session can be at most about one year long.", path: ["endDate"] });

export type SessionInput = z.input<typeof sessionInput>;

function parse(raw: unknown) {
  const r = sessionInput.safeParse(raw);
  if (!r.success) throw Errors.validation(r.error.issues[0]?.message ?? "Check the session details.", r.error.flatten().fieldErrors);
  return r.data;
}

async function assertNoOverlap(tx: Tx, schoolId: string, input: { name: string; startDate: string; endDate: string }, exceptId?: string) {
  const others = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, schoolId), exceptId ? ne(academicSessions.id, exceptId) : sql`true`));
  const dupe = others.find((s) => s.name.toLowerCase() === input.name.toLowerCase());
  if (dupe) throw Errors.conflict("SESSION_NAME_TAKEN", `There is already a session called ${dupe.name}.`);
  const overlap = others.find((s) => s.startDate <= input.endDate && input.startDate <= s.endDate);
  if (overlap) throw Errors.conflict("SESSION_OVERLAP", `These dates overlap ${overlap.name} (${overlap.startDate} to ${overlap.endDate}).`);
}

/** A new session is "upcoming" — or "current" straight away when the school has no current session yet. */
export async function createSession(tx: Tx, actor: AcademicActor, raw: SessionInput) {
  const input = parse(raw);
  await assertNoOverlap(tx, actor.schoolId, input);
  const current = await getCurrentSession(tx, actor.schoolId);
  const [session] = await tx
    .insert(academicSessions)
    .values({ schoolId: actor.schoolId, ...input, status: current ? "upcoming" : "current" })
    .returning();
  if (!current) await emit(tx, actor.schoolId, "SessionMadeCurrent", { sessionId: session.id, previousSessionId: null });
  await record(tx, actor, "session.created", `Created session ${session.name}${current ? "" : " (current)"}`, { entity: "session", entityId: session.id, after: input });
  return session;
}

export async function updateSession(tx: Tx, actor: AcademicActor, sessionId: string, raw: SessionInput) {
  const before = await ensureWritable(tx, actor, sessionId);
  const input = parse(raw);
  await assertNoOverlap(tx, actor.schoolId, input, sessionId);
  await tx.update(academicSessions).set(input).where(eq(academicSessions.id, sessionId));
  await record(tx, actor, "session.updated", `Updated session ${input.name}`, {
    entity: "session",
    entityId: sessionId,
    before: { name: before.name, startDate: before.startDate, endDate: before.endDate },
    after: input,
    closed: before.status === "closed",
  });
}

export async function deleteSession(tx: Tx, actor: AcademicActor, sessionId: string) {
  const session = await ensureWritable(tx, actor, sessionId);
  if (session.status !== "upcoming") throw Errors.conflict("SESSION_IN_USE", "Only an upcoming session can be deleted.");
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(enrollments).where(eq(enrollments.sessionId, sessionId));
  if (n > 0) throw Errors.conflict("SESSION_IN_USE", `${n} students are already placed in ${session.name}. Undo the promotions first.`);
  // Sections, subjects and draft assignments copied into it go with it.
  await tx.delete(teacherAssignments).where(eq(teacherAssignments.sessionId, sessionId));
  await tx.execute(sql`delete from subjects where session_id = ${sessionId}`);
  await tx.execute(sql`delete from sections where session_id = ${sessionId}`);
  await tx.delete(academicSessions).where(eq(academicSessions.id, sessionId));
  await record(tx, actor, "session.deleted", `Deleted upcoming session ${session.name}`, { entity: "session", entityId: sessionId });
}

/**
 * Make an upcoming session current. The old current session closes (read-only),
 * the year-end decisions recorded during rollover take effect, draft teacher
 * assignments become active, and `SessionMadeCurrent` is raised.
 */
export async function makeCurrent(tx: Tx, actor: AcademicActor, sessionId: string) {
  const target = await getSession(tx, actor.schoolId, sessionId);
  if (!target) throw Errors.notFound("Academic session");
  if (target.status === "current") return { closed: null, applied: 0 };
  if (target.status === "closed") throw Errors.conflict("SESSION_CLOSED", "A closed session cannot be made current again.");
  const previous = await getCurrentSession(tx, actor.schoolId);
  if (previous && target.startDate <= previous.startDate)
    throw Errors.conflict("SESSION_ORDER", `${target.name} starts before the current session ${previous.name}.`);

  let applied = 0;
  if (previous) {
    applied = await applyYearEndOutcomes(tx, actor.schoolId, previous);
    await tx.update(academicSessions).set({ status: "closed" }).where(eq(academicSessions.id, previous.id));
  }
  await tx.update(academicSessions).set({ status: "current" }).where(eq(academicSessions.id, sessionId));

  // Drafts copied by the rollover become real; where someone already set an active teacher, the draft is dropped.
  await tx.execute(sql`
    delete from teacher_assignments d
    where d.session_id = ${sessionId} and d.status = 'draft'
      and exists (select 1 from teacher_assignments a where a.session_id = d.session_id and a.section_id = d.section_id
                  and a.subject_id is not distinct from d.subject_id and a.status = 'active')`);
  await tx.update(teacherAssignments).set({ status: "active" }).where(and(eq(teacherAssignments.sessionId, sessionId), eq(teacherAssignments.status, "draft")));

  await emit(tx, actor.schoolId, "SessionMadeCurrent", { sessionId, previousSessionId: previous?.id ?? null });
  await record(tx, actor, "session.made_current", `${target.name} is now the current session${previous ? ` · ${previous.name} closed` : ""}`, {
    entity: "session",
    entityId: sessionId,
    after: { closed: previous?.name ?? null, yearEndOutcomesApplied: applied },
  });
  return { closed: previous?.name ?? null, applied };
}

/** Close every still-active enrollment of the finished session with the decision taken at rollover. */
async function applyYearEndOutcomes(tx: Tx, schoolId: string, session: AcademicSession) {
  const rows = await tx
    .select({ id: enrollments.id, studentId: enrollments.studentId, outcome: enrollments.outcome })
    .from(enrollments)
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, session.id), eq(enrollments.status, "active")));
  for (const outcome of ["promoted", "detained", "left", "completed"] as const) {
    const ids = rows.filter((r) => (r.outcome ?? "completed") === outcome).map((r) => r.id);
    if (ids.length) await tx.update(enrollments).set({ status: outcome, toDate: session.endDate }).where(inArray(enrollments.id, ids));
  }
  const leaving = rows.filter((r) => r.outcome === "left").map((r) => r.studentId);
  if (leaving.length) {
    await tx
      .update(students)
      .set({ status: "left", leftAt: session.endDate, leftReason: "Left at the end of the session" })
      .where(and(eq(students.schoolId, schoolId), inArray(students.id, leaving), isNull(students.leftAt)));
    for (const studentId of leaving) await emit(tx, schoolId, "StudentLeft", { studentId, date: session.endDate });
  }
  const graduates = rows.filter((r) => r.outcome === "completed").map((r) => r.studentId);
  if (graduates.length) await tx.update(students).set({ status: "alumni", leftAt: session.endDate }).where(and(eq(students.schoolId, schoolId), inArray(students.id, graduates)));
  return rows.length;
}

/** Sessions with the numbers a school checks before making one current. */
export async function sessionsOverview(tx: Tx, schoolId: string) {
  const list = await listSessions(tx, schoolId);
  const stats = await tx.execute<{ session_id: string; sections: number; subjects: number; students: number; drafts: number }>(sql`
    select s.id as session_id,
      (select count(*)::int from sections x where x.session_id = s.id) as sections,
      (select count(*)::int from subjects x where x.session_id = s.id) as subjects,
      (select count(distinct x.student_id)::int from enrollments x where x.session_id = s.id) as students,
      (select count(*)::int from teacher_assignments x where x.session_id = s.id and x.status = 'draft') as drafts
    from academic_sessions s where s.school_id = ${schoolId}`);
  const by = new Map([...stats].map((r) => [r.session_id, r]));
  return list.map((s) => ({ ...s, sections: by.get(s.id)?.sections ?? 0, subjects: by.get(s.id)?.subjects ?? 0, students: by.get(s.id)?.students ?? 0, drafts: by.get(s.id)?.drafts ?? 0 }));
}
