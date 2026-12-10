import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { classes, sections, subjects, teacherAssignments } from "./schema";
import { ensureWritable, record, type AcademicActor } from "./common";

export type TeacherRef = { staffId: string; name: string; draft: boolean };

/** Everything the assignment board needs for one session. */
export async function assignmentBoard(tx: Tx, schoolId: string, sessionId: string) {
  const [classList, sectionList, subjectList, rows, teachers] = await Promise.all([
    tx.select().from(classes).where(eq(classes.schoolId, schoolId)).orderBy(asc(classes.displayOrder)),
    tx.select().from(sections).where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId))).orderBy(asc(sections.name)),
    tx.select().from(subjects).where(and(eq(subjects.schoolId, schoolId), eq(subjects.sessionId, sessionId))).orderBy(asc(subjects.displayOrder), asc(subjects.name)),
    tx
      .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, staffId: teacherAssignments.staffId, status: teacherAssignments.status, name: users.name })
      .from(teacherAssignments)
      .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, sessionId))),
    tx
      .select({ staffId: staff.id, name: users.name, designation: staff.designation, employeeNo: staff.employeeNo, photoUrl: staff.photoUrl })
      .from(staff)
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)))
      .orderBy(asc(users.name)),
  ]);

  const cell = new Map<string, TeacherRef>();
  for (const r of rows) {
    const key = `${r.sectionId}:${r.subjectId ?? "ct"}`;
    const prev = cell.get(key);
    if (!prev || (prev.draft && r.status === "active")) cell.set(key, { staffId: r.staffId, name: r.name, draft: r.status === "draft" });
  }

  const load = new Map<string, { classTeacherOf: string[]; subjects: { label: string; color: string }[] }>();
  const loadOf = (id: string) => load.get(id) ?? (load.set(id, { classTeacherOf: [], subjects: [] }), load.get(id)!);

  let cells = 0;
  let filled = 0;
  const board = classList
    .map((c) => {
      const classSubjects = subjectList.filter((s) => s.classId === c.id);
      const secs = sectionList
        .filter((s) => s.classId === c.id)
        .map((s) => {
          const label = `${c.shortName}-${s.name}`;
          const ct = cell.get(`${s.id}:ct`) ?? null;
          if (ct) loadOf(ct.staffId).classTeacherOf.push(label);
          const bySubject = Object.fromEntries(
            classSubjects.map((sub) => {
              const t = cell.get(`${s.id}:${sub.id}`) ?? null;
              if (t) loadOf(t.staffId).subjects.push({ label: `${sub.name} · ${label}`, color: sub.color });
              return [sub.id, t];
            }),
          );
          cells += 1 + classSubjects.length;
          filled += (ct ? 1 : 0) + Object.values(bySubject).filter(Boolean).length;
          return { id: s.id, name: s.name, label, classTeacher: ct, subjects: bySubject };
        });
      return { id: c.id, name: c.name, shortName: c.shortName, subjects: classSubjects.map((s) => ({ id: s.id, name: s.name, code: s.code, color: s.color })), sections: secs };
    })
    .filter((c) => c.sections.length > 0);

  return {
    board,
    teachers: teachers.map((t) => ({ ...t, ...(load.get(t.staffId) ?? { classTeacherOf: [], subjects: [] }) })),
    stats: {
      cells,
      filled,
      drafts: rows.filter((r) => r.status === "draft").length,
      sectionsWithoutClassTeacher: board.flatMap((c) => c.sections).filter((s) => !s.classTeacher).length,
    },
  };
}

export type AssignmentBoard = Awaited<ReturnType<typeof assignmentBoard>>;

async function loadSection(tx: Tx, actor: AcademicActor, sectionId: string) {
  const [sec] = await tx
    .select({ id: sections.id, name: sections.name, sessionId: sections.sessionId, classId: sections.classId, classShort: classes.shortName })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, actor.schoolId), eq(sections.id, sectionId)));
  if (!sec) throw Errors.notFound("Section");
  return sec;
}

async function loadTeacher(tx: Tx, actor: AcademicActor, staffId: string) {
  const [t] = await tx
    .select({ id: staff.id, name: users.name, status: staff.status })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, staffId), isNull(staff.deletedAt)));
  if (!t) throw Errors.notFound("Staff member");
  if (t.status !== "active") throw Errors.conflict("STAFF_INACTIVE", `${t.name} is marked inactive.`);
  return t;
}

/**
 * Set (or clear, with null) the class teacher or a subject teacher of a section.
 * Any draft copied by the rollover for that cell is replaced.
 */
export async function setTeacher(tx: Tx, actor: AcademicActor, input: { sectionId: string; subjectId: string | null; staffId: string | null }) {
  const sec = await loadSection(tx, actor, input.sectionId);
  const session = await ensureWritable(tx, actor, sec.sessionId);
  let subjectName: string | null = null;
  if (input.subjectId) {
    const [sub] = await tx.select().from(subjects).where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.id, input.subjectId)));
    if (!sub || sub.classId !== sec.classId || sub.sessionId !== sec.sessionId) throw Errors.validation("That subject isn't taught in this class.");
    subjectName = sub.name;
  }
  const teacher = input.staffId ? await loadTeacher(tx, actor, input.staffId) : null;

  const cellWhere = and(
    eq(teacherAssignments.sectionId, sec.id),
    input.subjectId ? eq(teacherAssignments.subjectId, input.subjectId) : isNull(teacherAssignments.subjectId),
  );
  const [before] = await tx
    .select({ staffId: teacherAssignments.staffId, name: users.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(cellWhere, eq(teacherAssignments.status, "active")));
  await tx.delete(teacherAssignments).where(cellWhere);
  if (teacher) await tx.insert(teacherAssignments).values({ schoolId: actor.schoolId, sessionId: sec.sessionId, staffId: teacher.id, sectionId: sec.id, subjectId: input.subjectId, status: "active" });

  const what = subjectName ? `${subjectName} teacher of ${sec.classShort}-${sec.name}` : `class teacher of ${sec.classShort}-${sec.name}`;
  await record(tx, actor, "assignment.changed", teacher ? `${teacher.name} is now ${what}` : `Removed the ${what}`, {
    entity: "section",
    entityId: sec.id,
    before: before ? { teacher: before.name } : null,
    after: teacher ? { teacher: teacher.name } : null,
    closed: session.status === "closed",
  });
}

/** Give one teacher a subject in several sections at once (e.g. Maths in 6-A, 6-B, 7-A). */
export async function assignSubjectAcrossSections(tx: Tx, actor: AcademicActor, input: { staffId: string; subjectName: string; sectionIds: string[] }) {
  for (const sectionId of input.sectionIds) {
    const sec = await loadSection(tx, actor, sectionId);
    const [sub] = await tx
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.sessionId, sec.sessionId), eq(subjects.classId, sec.classId), sql`lower(${subjects.name}) = lower(${input.subjectName})`));
    if (sub) await setTeacher(tx, actor, { sectionId, subjectId: sub.id, staffId: input.staffId });
  }
}

/** Accept every draft copied by the rollover as-is. */
export async function confirmDrafts(tx: Tx, actor: AcademicActor, sessionId: string) {
  const session = await ensureWritable(tx, actor, sessionId);
  await tx.execute(sql`
    delete from teacher_assignments d
    where d.session_id = ${sessionId} and d.status = 'draft'
      and exists (select 1 from teacher_assignments a where a.session_id = d.session_id and a.section_id = d.section_id
                  and a.subject_id is not distinct from d.subject_id and a.status = 'active')`);
  const done = await tx
    .update(teacherAssignments)
    .set({ status: "active" })
    .where(and(eq(teacherAssignments.sessionId, sessionId), eq(teacherAssignments.status, "draft")))
    .returning({ id: teacherAssignments.id });
  await record(tx, actor, "assignment.drafts_confirmed", `Confirmed ${done.length} teacher assignments copied for ${session.name}`, { entity: "session", entityId: sessionId });
  return done.length;
}

/** Sections a staff member is class teacher of, for a session (used by people screens). */
export async function classTeacherSections(tx: Tx, schoolId: string, sessionId: string, staffIds: string[]) {
  if (!staffIds.length) return [];
  return tx
    .select({ staffId: teacherAssignments.staffId, sectionId: sections.id, label: sql<string>`${classes.shortName} || '-' || ${sections.name}` })
    .from(teacherAssignments)
    .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(
      and(
        eq(teacherAssignments.schoolId, schoolId),
        eq(teacherAssignments.sessionId, sessionId),
        isNull(teacherAssignments.subjectId),
        eq(teacherAssignments.status, "active"),
        inArray(teacherAssignments.staffId, staffIds),
      ),
    );
}
