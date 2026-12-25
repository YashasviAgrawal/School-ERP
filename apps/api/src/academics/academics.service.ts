import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type ClassView,
  type CreateClass,
  type CreateSection,
  type CreateSession,
  type CreateSubject,
  type MyClass,
  type QuickSetup,
  type QuickSetupResult,
  type SessionView,
  type SetClassSubjects,
  type Structure,
  type SubjectView,
  type TeacherOption,
  type UpdateClass,
  type UpdateSection,
  type UpdateSubject,
  sectionLabel,
} from "@erp/contracts";
import { ensureCurrentSession } from "@erp/db";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";

type SessionRow = { id: string; name: string; startsOn: Date; endsOn: Date; status: "upcoming" | "current" | "closed" };

/** The school's current academic year (made from today's date if it has none). */
export function currentSession(tx: Tx, schoolId: string): Promise<SessionRow> {
  return ensureCurrentSession(tx, schoolId);
}

/**
 * Lock 2's partner for "own classes only": the sections a member teaches
 * in the current year (as class teacher or for any subject).
 */
export async function assignedSectionIds(tx: Tx, schoolId: string, membershipId: string): Promise<string[]> {
  const session = await currentSession(tx, schoolId);
  const rows = await tx.teacherAssignment.findMany({
    where: { schoolId, membershipId, section: { class: { sessionId: session.id } } },
    select: { sectionId: true },
  });
  return [...new Set(rows.map((r) => r.sectionId))];
}

/** Class names sort by the school's order, then naturally ("Class 2" before "Class 10"). */
const byOrder = (a: { position: number; name: string }, b: { position: number; name: string }) =>
  a.position - b.position || a.name.localeCompare(b.name, "en", { numeric: true });

const sectionsInUse = () => new AppError("SECTION_IN_USE", "Students are enrolled here. Move them to another section first.", HttpStatus.CONFLICT);

@Injectable()
export class AcademicsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private async session(tx: Tx, schoolId: string, id?: string | null) {
    if (!id) return currentSession(tx, schoolId);
    if (!UUID.test(id)) throw Errors.notFound("Academic year");
    const s = await tx.academicSession.findFirst({ where: { id, schoolId } });
    if (!s) throw Errors.notFound("Academic year");
    return s;
  }

  private async findClass(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Class");
    const k = await tx.schoolClass.findFirst({ where: { id, schoolId }, include: { session: true } });
    if (!k) throw Errors.notFound("Class");
    if (k.session.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${k.session.name} is closed. Change next year's classes instead.`);
    return k;
  }

  private async findSection(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Section");
    const s = await tx.section.findFirst({ where: { id, schoolId }, include: { class: { include: { session: true } } } });
    if (!s) throw Errors.notFound("Section");
    if (s.class.session.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${s.class.session.name} is closed.`);
    return s;
  }

  private async findSubject(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Subject");
    const s = await tx.subject.findFirst({ where: { id, schoolId } });
    if (!s) throw Errors.notFound("Subject");
    return s;
  }

  /** A staff member of this school who can be given a class (active, with a staff role). */
  private async findTeacher(tx: Tx, schoolId: string, membershipId: string) {
    if (!UUID.test(membershipId)) throw Errors.notFound("Teacher");
    const m = await tx.membership.findFirst({
      where: { id: membershipId, schoolId },
      include: { user: { select: { name: true, active: true } }, role: { select: { audience: true } } },
    });
    if (!m || m.role.audience !== "staff") throw Errors.notFound("Teacher");
    if (m.status !== "active" || !m.user.active) throw Errors.conflict("TEACHER_INACTIVE", `${m.user.name} is suspended. Restore them in Team access first.`);
    return m;
  }

  private async sessionView(tx: Tx, s: SessionRow): Promise<SessionView> {
    const [classes, students] = await Promise.all([
      tx.schoolClass.count({ where: { sessionId: s.id } }),
      tx.enrolment.count({ where: { sessionId: s.id, status: { not: "left" } } }),
    ]);
    return { id: s.id, name: s.name, startsOn: isoDay(s.startsOn)!, endsOn: isoDay(s.endsOn)!, status: s.status, classes, students };
  }

  /* -------------------------------------------------------------- years */

  sessions(c: SchoolCtx): Promise<SessionView[]> {
    return this.run(c, async (tx) => {
      await currentSession(tx, c.who.schoolId);
      const rows = await tx.academicSession.findMany({ where: { schoolId: c.who.schoolId }, orderBy: { startsOn: "desc" } });
      return Promise.all(rows.map((s) => this.sessionView(tx, s)));
    });
  }

  /** Next year, made ahead of the rollover so its classes can be set up early. */
  createSession(c: SchoolCtx, input: CreateSession): Promise<SessionView> {
    return this.run(c, async (tx) => {
      const clash = await tx.academicSession.findFirst({ where: { schoolId: c.who.schoolId, name: input.name } });
      if (clash) throw Errors.conflict("YEAR_EXISTS", `${input.name} is already there.`);
      const s = await tx.academicSession.create({
        data: { schoolId: c.who.schoolId, name: input.name, startsOn: dayDate(input.startsOn)!, endsOn: dayDate(input.endsOn)!, status: "upcoming" },
      });
      await auditBy(tx, c, {
        action: "session.create",
        entity: "academic_session",
        entityId: s.id,
        subject: s.name,
        after: { name: s.name, startsOn: input.startsOn, endsOn: input.endsOn },
      });
      return this.sessionView(tx, s);
    });
  }

  /* ---------------------------------------------------------- structure */

  structure(c: SchoolCtx, sessionId?: string): Promise<Structure> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await this.session(tx, schoolId, sessionId);
      const [classes, subjects, counts, assignments, subjectUse] = await Promise.all([
        tx.schoolClass.findMany({
          where: { schoolId, sessionId: session.id },
          include: {
            sections: { orderBy: { name: "asc" } },
            subjects: { include: { subject: { select: { name: true, kind: true } } } },
          },
        }),
        tx.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
        tx.enrolment.groupBy({ by: ["sectionId"], where: { schoolId, sessionId: session.id, status: { not: "left" } }, _count: { _all: true } }),
        tx.teacherAssignment.findMany({
          where: { schoolId, section: { class: { sessionId: session.id } } },
          include: { membership: { select: { user: { select: { name: true } } } } },
        }),
        tx.classSubject.groupBy({ by: ["subjectId"], where: { schoolId, class: { sessionId: session.id } }, _count: { _all: true } }),
      ]);
      const students = new Map(counts.map((r) => [r.sectionId, r._count._all]));
      const uses = new Map(subjectUse.map((r) => [r.subjectId, r._count._all]));
      const views: ClassView[] = classes.sort(byOrder).map((k) => ({
        id: k.id,
        name: k.name,
        position: k.position,
        periodAttendance: k.periodAttendance,
        sections: k.sections.map((s) => {
          const mine = assignments.filter((a) => a.sectionId === s.id);
          const ct = mine.find((a) => a.kind === "class_teacher");
          return {
            id: s.id,
            name: s.name,
            room: s.room,
            capacity: s.capacity,
            students: students.get(s.id) ?? 0,
            classTeacher: ct ? { membershipId: ct.membershipId, name: ct.membership.user.name } : null,
            subjectTeachers: Object.fromEntries(
              mine
                .filter((a) => a.kind === "subject_teacher" && a.subjectId)
                .map((a) => [a.subjectId!, { membershipId: a.membershipId, name: a.membership.user.name }]),
            ),
          };
        }),
        subjects: k.subjects
          .map((cs) => ({ subjectId: cs.subjectId, name: cs.subject.name, kind: cs.subject.kind, periodsPerWeek: cs.periodsPerWeek }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }));
      return {
        session: await this.sessionView(tx, session),
        classes: views,
        subjects: subjects.map((s) => this.subjectView(s, uses.get(s.id) ?? 0)),
      };
    });
  }

  /** A new school's classes, sections and subjects in one go; names already there are skipped. */
  quickSetup(c: SchoolCtx, input: QuickSetup & { subjects: string[] }): Promise<QuickSetupResult> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await this.session(tx, schoolId, input.sessionId);
      if (session.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${session.name} is closed.`);
      const skipped: string[] = [];
      const subjectIds: string[] = [];
      let newSubjects = 0;
      for (const name of new Set(input.subjects)) {
        const found = await tx.subject.findFirst({ where: { schoolId, name: { equals: name, mode: "insensitive" } } });
        if (found) subjectIds.push(found.id);
        else {
          const s = await tx.subject.create({
            data: { schoolId, name, kind: /^(art|music|physical education|general knowledge)$/i.test(name) ? "co_scholastic" : "scholastic" },
          });
          subjectIds.push(s.id);
          newSubjects++;
        }
      }
      const existing = await tx.schoolClass.findMany({ where: { schoolId, sessionId: session.id }, select: { name: true, position: true } });
      const have = new Set(existing.map((k) => k.name.toLowerCase()));
      let position = existing.reduce((m, k) => Math.max(m, k.position), 0);
      let classes = 0;
      let sections = 0;
      for (const name of input.classes) {
        if (have.has(name.toLowerCase())) {
          skipped.push(name);
          continue;
        }
        have.add(name.toLowerCase());
        const k = await tx.schoolClass.create({ data: { schoolId, sessionId: session.id, name, position: ++position } });
        await tx.section.createMany({ data: [...new Set(input.sections)].map((s) => ({ schoolId, classId: k.id, name: s })) });
        if (subjectIds.length) await tx.classSubject.createMany({ data: subjectIds.map((subjectId) => ({ schoolId, classId: k.id, subjectId })) });
        classes++;
        sections += new Set(input.sections).size;
      }
      await auditBy(tx, c, {
        action: "class.quick_setup",
        entity: "class",
        subject: session.name,
        after: { classes: input.classes.filter((n) => !skipped.includes(n)), sections: input.sections, subjects: input.subjects },
      });
      return { classes, sections, subjects: newSubjects, skipped };
    });
  }

  /* ------------------------------------------------------------ classes */

  createClass(c: SchoolCtx, input: CreateClass & { sections: string[]; subjectIds: string[] }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await this.session(tx, schoolId, input.sessionId);
      if (session.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${session.name} is closed.`);
      const clash = await tx.schoolClass.findFirst({ where: { schoolId, sessionId: session.id, name: { equals: input.name, mode: "insensitive" } } });
      if (clash) throw Errors.conflict("CLASS_EXISTS", `${clash.name} is already there in ${session.name}.`);
      for (const id of input.subjectIds) await this.findSubject(tx, schoolId, id);
      const last = await tx.schoolClass.aggregate({ where: { schoolId, sessionId: session.id }, _max: { position: true } });
      const k = await tx.schoolClass.create({ data: { schoolId, sessionId: session.id, name: input.name, position: (last._max.position ?? 0) + 1 } });
      const sections = [...new Set(input.sections)];
      if (sections.length) await tx.section.createMany({ data: sections.map((name) => ({ schoolId, classId: k.id, name })) });
      if (input.subjectIds.length)
        await tx.classSubject.createMany({ data: [...new Set(input.subjectIds)].map((subjectId) => ({ schoolId, classId: k.id, subjectId })) });
      await auditBy(tx, c, { action: "class.create", entity: "class", entityId: k.id, subject: k.name, after: { name: k.name, year: session.name, sections } });
      return { id: k.id };
    });
  }

  updateClass(c: SchoolCtx, id: string, input: UpdateClass) {
    return this.run(c, async (tx) => {
      const k = await this.findClass(tx, c.who.schoolId, id);
      if (input.name && input.name.toLowerCase() !== k.name.toLowerCase()) {
        const clash = await tx.schoolClass.findFirst({
          where: { schoolId: c.who.schoolId, sessionId: k.sessionId, name: { equals: input.name, mode: "insensitive" }, id: { not: k.id } },
        });
        if (clash) throw Errors.conflict("CLASS_EXISTS", `${clash.name} is already there.`);
      }
      const after = await tx.schoolClass.update({
        where: { id: k.id },
        data: { name: input.name, position: input.position, periodAttendance: input.periodAttendance },
      });
      await auditBy(tx, c, {
        action: "class.update",
        entity: "class",
        entityId: k.id,
        subject: after.name,
        before: { name: k.name, position: k.position, periodAttendance: k.periodAttendance },
        after: { name: after.name, position: after.position, periodAttendance: after.periodAttendance },
      });
      return { id: k.id };
    });
  }

  /** Puts the year's classes in the order given (the rest keep theirs, after them). */
  reorderClasses(c: SchoolCtx, classIds: string[]) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const rows = await tx.schoolClass.findMany({ where: { schoolId, id: { in: classIds } }, select: { id: true, sessionId: true } });
      if (rows.length !== new Set(classIds).size) throw Errors.notFound("Class");
      if (new Set(rows.map((r) => r.sessionId)).size > 1) throw Errors.validation("Those classes are in different years.");
      for (const [i, id] of classIds.entries()) await tx.schoolClass.update({ where: { id }, data: { position: i + 1 } });
      await auditBy(tx, c, { action: "class.reorder", entity: "class", subject: `${classIds.length} classes` });
      return { ok: true };
    });
  }

  deleteClass(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const k = await this.findClass(tx, c.who.schoolId, id);
      const enrolled = await tx.enrolment.count({ where: { schoolId: c.who.schoolId, section: { classId: k.id } } });
      if (enrolled) throw new AppError("CLASS_IN_USE", `${k.name} has students. Move them to another class first.`, HttpStatus.CONFLICT);
      await tx.schoolClass.delete({ where: { id: k.id } });
      await auditBy(tx, c, { action: "class.delete", entity: "class", entityId: k.id, subject: k.name, before: { name: k.name, year: k.session.name } });
    });
  }

  setClassSubjects(c: SchoolCtx, id: string, input: SetClassSubjects) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const k = await this.findClass(tx, schoolId, id);
      const wanted = new Map(input.subjects.map((s) => [s.subjectId, s.periodsPerWeek ?? null]));
      for (const sid of wanted.keys()) await this.findSubject(tx, schoolId, sid);
      const before = await tx.classSubject.findMany({ where: { schoolId, classId: k.id }, include: { subject: { select: { name: true } } } });
      const removed = before.filter((b) => !wanted.has(b.subjectId));
      if (removed.length) {
        await tx.classSubject.deleteMany({ where: { schoolId, classId: k.id, subjectId: { in: removed.map((r) => r.subjectId) } } });
        // their teachers in this class's sections go with them
        await tx.teacherAssignment.deleteMany({
          where: { schoolId, kind: "subject_teacher", subjectId: { in: removed.map((r) => r.subjectId) }, section: { classId: k.id } },
        });
      }
      for (const [subjectId, periodsPerWeek] of wanted) {
        await tx.classSubject.upsert({
          where: { schoolId_classId_subjectId: { schoolId, classId: k.id, subjectId } },
          create: { schoolId, classId: k.id, subjectId, periodsPerWeek },
          update: { periodsPerWeek },
        });
      }
      const names = await tx.subject.findMany({ where: { schoolId, id: { in: [...wanted.keys()] } }, select: { name: true } });
      await auditBy(tx, c, {
        action: "class.subjects",
        entity: "class",
        entityId: k.id,
        subject: k.name,
        before: { subjects: before.map((b) => b.subject.name).sort() },
        after: { subjects: names.map((n) => n.name).sort() },
      });
      return { id: k.id };
    });
  }

  /* ----------------------------------------------------------- sections */

  createSection(c: SchoolCtx, classId: string, input: CreateSection & { name: string }) {
    return this.run(c, async (tx) => {
      const k = await this.findClass(tx, c.who.schoolId, classId);
      const clash = await tx.section.findFirst({ where: { schoolId: c.who.schoolId, classId: k.id, name: { equals: input.name, mode: "insensitive" } } });
      if (clash) throw Errors.conflict("SECTION_EXISTS", `${sectionLabel(k.name, clash.name)} is already there.`);
      const s = await tx.section.create({
        data: { schoolId: c.who.schoolId, classId: k.id, name: input.name, room: input.room ?? null, capacity: input.capacity ?? null },
      });
      await auditBy(tx, c, {
        action: "section.create",
        entity: "section",
        entityId: s.id,
        subject: sectionLabel(k.name, s.name),
        after: { name: s.name, room: s.room, capacity: s.capacity },
      });
      return { id: s.id };
    });
  }

  updateSection(c: SchoolCtx, id: string, input: UpdateSection) {
    return this.run(c, async (tx) => {
      const s = await this.findSection(tx, c.who.schoolId, id);
      if (input.name && input.name.toLowerCase() !== s.name.toLowerCase()) {
        const clash = await tx.section.findFirst({
          where: { schoolId: c.who.schoolId, classId: s.classId, name: { equals: input.name, mode: "insensitive" }, id: { not: s.id } },
        });
        if (clash) throw Errors.conflict("SECTION_EXISTS", `${sectionLabel(s.class.name, clash.name)} is already there.`);
      }
      if (input.capacity) {
        const n = await tx.enrolment.count({ where: { schoolId: c.who.schoolId, sectionId: s.id, status: { not: "left" } } });
        if (n > input.capacity) throw Errors.validation(`${n} students are already in ${sectionLabel(s.class.name, s.name)}.`);
      }
      const after = await tx.section.update({ where: { id: s.id }, data: { name: input.name, room: input.room, capacity: input.capacity } });
      await auditBy(tx, c, {
        action: "section.update",
        entity: "section",
        entityId: s.id,
        subject: sectionLabel(s.class.name, after.name),
        before: { name: s.name, room: s.room, capacity: s.capacity },
        after: { name: after.name, room: after.room, capacity: after.capacity },
      });
      return { id: s.id };
    });
  }

  deleteSection(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const s = await this.findSection(tx, c.who.schoolId, id);
      const enrolled = await tx.enrolment.count({ where: { schoolId: c.who.schoolId, sectionId: s.id } });
      if (enrolled) throw sectionsInUse();
      await tx.section.delete({ where: { id: s.id } });
      await auditBy(tx, c, {
        action: "section.delete",
        entity: "section",
        entityId: s.id,
        subject: sectionLabel(s.class.name, s.name),
        before: { name: s.name },
      });
    });
  }

  /* ----------------------------------------------------------- subjects */

  private subjectView(
    s: { id: string; name: string; code: string | null; kind: "scholastic" | "co_scholastic"; active: boolean },
    classes: number,
  ): SubjectView {
    return { id: s.id, name: s.name, code: s.code, kind: s.kind, active: s.active, classes };
  }

  createSubject(c: SchoolCtx, input: CreateSubject & { kind: "scholastic" | "co_scholastic" }) {
    return this.run(c, async (tx) => {
      const clash = await tx.subject.findFirst({ where: { schoolId: c.who.schoolId, name: { equals: input.name, mode: "insensitive" } } });
      if (clash) throw Errors.conflict("SUBJECT_EXISTS", `${clash.name} is already there.`);
      const s = await tx.subject.create({ data: { schoolId: c.who.schoolId, name: input.name, code: input.code ?? null, kind: input.kind } });
      await auditBy(tx, c, {
        action: "subject.create",
        entity: "subject",
        entityId: s.id,
        subject: s.name,
        after: { name: s.name, code: s.code, kind: s.kind },
      });
      return this.subjectView(s, 0);
    });
  }

  updateSubject(c: SchoolCtx, id: string, input: UpdateSubject) {
    return this.run(c, async (tx) => {
      const s = await this.findSubject(tx, c.who.schoolId, id);
      if (input.name && input.name.toLowerCase() !== s.name.toLowerCase()) {
        const clash = await tx.subject.findFirst({ where: { schoolId: c.who.schoolId, name: { equals: input.name, mode: "insensitive" }, id: { not: s.id } } });
        if (clash) throw Errors.conflict("SUBJECT_EXISTS", `${clash.name} is already there.`);
      }
      const after = await tx.subject.update({
        where: { id: s.id },
        data: { name: input.name, code: input.code === undefined ? undefined : input.code, kind: input.kind, active: input.active },
      });
      await auditBy(tx, c, {
        action: "subject.update",
        entity: "subject",
        entityId: s.id,
        subject: after.name,
        before: { name: s.name, code: s.code, kind: s.kind, active: s.active },
        after: { name: after.name, code: after.code, kind: after.kind, active: after.active },
      });
      const uses = await tx.classSubject.count({ where: { schoolId: c.who.schoolId, subjectId: s.id } });
      return this.subjectView(after, uses);
    });
  }

  /** A subject no class has ever taught can go; one with history is switched off instead. */
  deleteSubject(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const s = await this.findSubject(tx, c.who.schoolId, id);
      const uses = await tx.classSubject.count({ where: { schoolId: c.who.schoolId, subjectId: s.id } });
      if (uses)
        throw Errors.conflict(
          "SUBJECT_IN_USE",
          `${s.name} is taught in ${uses} ${uses === 1 ? "class" : "classes"}. Take it out of them, or switch it off to keep its history.`,
        );
      await tx.subject.delete({ where: { id: s.id } });
      await auditBy(tx, c, { action: "subject.delete", entity: "subject", entityId: s.id, subject: s.name, before: { name: s.name } });
    });
  }

  /* --------------------------------------------------------- assignments */

  /** Staff to pick from, with what they already teach in that year (this year unless another is named). */
  teachers(c: SchoolCtx, sessionId?: string): Promise<TeacherOption[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await this.session(tx, schoolId, sessionId);
      const members = await tx.membership.findMany({
        where: { schoolId, status: "active", user: { active: true }, role: { audience: "staff" } },
        include: {
          user: { select: { name: true } },
          role: { select: { name: true, color: true, key: true } },
          assignments: { where: { section: { class: { sessionId: session.id } } }, include: { section: { include: { class: { select: { name: true } } } } } },
        },
      });
      return members
        .map((m) => ({
          membershipId: m.id,
          name: m.user.name,
          role: m.role.name,
          roleColor: m.role.color,
          classTeacherOf: m.assignments.filter((a) => a.kind === "class_teacher").map((a) => sectionLabel(a.section.class.name, a.section.name)),
          subjects: m.assignments.filter((a) => a.kind === "subject_teacher").length,
          teacherFirst: m.role.key === "teacher" ? 0 : 1,
        }))
        .sort((a, b) => a.teacherFirst - b.teacherFirst || a.name.localeCompare(b.name))
        .map(({ teacherFirst: _, ...t }) => t);
    });
  }

  setClassTeacher(c: SchoolCtx, sectionId: string, membershipId: string | null) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findSection(tx, schoolId, sectionId);
      const label = sectionLabel(s.class.name, s.name);
      const before = await tx.teacherAssignment.findFirst({
        where: { schoolId, sectionId: s.id, kind: "class_teacher" },
        include: { membership: { select: { user: { select: { name: true } } } } },
      });
      const teacher = membershipId ? await this.findTeacher(tx, schoolId, membershipId) : null;
      if (before?.membershipId === teacher?.id) return { ok: true };
      if (before) await tx.teacherAssignment.delete({ where: { id: before.id } });
      if (teacher) await tx.teacherAssignment.create({ data: { schoolId, sectionId: s.id, membershipId: teacher.id, kind: "class_teacher" } });
      await auditBy(tx, c, {
        action: "assignment.class_teacher",
        entity: "section",
        entityId: s.id,
        subject: label,
        before: { classTeacher: before?.membership.user.name ?? null },
        after: { classTeacher: teacher?.user.name ?? null },
      });
      return { ok: true };
    });
  }

  setSubjectTeacher(c: SchoolCtx, sectionId: string, subjectId: string, membershipId: string | null) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findSection(tx, schoolId, sectionId);
      const subject = await this.findSubject(tx, schoolId, subjectId);
      const taught = await tx.classSubject.findFirst({ where: { schoolId, classId: s.classId, subjectId: subject.id } });
      if (!taught) throw Errors.validation(`${subject.name} isn't taught in ${s.class.name}. Add it to the class's subjects first.`);
      const label = sectionLabel(s.class.name, s.name);
      const before = await tx.teacherAssignment.findFirst({
        where: { schoolId, sectionId: s.id, kind: "subject_teacher", subjectId: subject.id },
        include: { membership: { select: { user: { select: { name: true } } } } },
      });
      const teacher = membershipId ? await this.findTeacher(tx, schoolId, membershipId) : null;
      if (before?.membershipId === teacher?.id) return { ok: true };
      if (before) await tx.teacherAssignment.delete({ where: { id: before.id } });
      if (teacher)
        await tx.teacherAssignment.create({ data: { schoolId, sectionId: s.id, membershipId: teacher.id, kind: "subject_teacher", subjectId: subject.id } });
      await auditBy(tx, c, {
        action: "assignment.subject_teacher",
        entity: "section",
        entityId: s.id,
        subject: `${subject.name} in ${label}`,
        before: { teacher: before?.membership.user.name ?? null },
        after: { teacher: teacher?.user.name ?? null },
      });
      return { ok: true };
    });
  }

  /** The signed-in teacher's classes this year (the app's home and every "own classes" screen). */
  myClasses(c: SchoolCtx): Promise<MyClass[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const rows = await tx.teacherAssignment.findMany({
        where: { schoolId, membershipId: c.who.membershipId, section: { class: { sessionId: session.id } } },
        include: { section: { include: { class: true } }, subject: { select: { id: true, name: true } } },
      });
      const counts = await tx.enrolment.groupBy({
        by: ["sectionId"],
        where: { schoolId, sessionId: session.id, status: { not: "left" }, sectionId: { in: rows.map((r) => r.sectionId) } },
        _count: { _all: true },
      });
      const n = new Map(counts.map((r) => [r.sectionId, r._count._all]));
      return rows
        .sort((a, b) => byOrder(a.section.class, b.section.class) || a.section.name.localeCompare(b.section.name) || (a.kind === "class_teacher" ? -1 : 1))
        .map((r) => ({
          sectionId: r.sectionId,
          classId: r.section.classId,
          label: sectionLabel(r.section.class.name, r.section.name),
          kind: r.kind,
          subject: r.subject,
          students: n.get(r.sectionId) ?? 0,
        }));
    });
  }
}
