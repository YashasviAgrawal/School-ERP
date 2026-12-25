import { Inject, Injectable } from "@nestjs/common";
import {
  type RolloverAction,
  type RolloverMoves,
  type RolloverPlan,
  type RolloverResult,
  type RolloverSection,
  type SessionView,
  academicYearOf,
  sectionLabel,
} from "@erp/contracts";
import { Prisma } from "@erp/db";
import { can } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, auditBy, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { syncParentAccess } from "../people/guardians";
import { switchOffSignIn } from "../people/student-sign-in";
import { currentSession } from "./academics.service";

type Year = { id: string; name: string; startsOn: Date; endsOn: Date; status: "upcoming" | "current" | "closed" };

/** The same day a year later (29 February becomes 1 March), kept inside next year's dates. */
export function aYearOn(day: Date, to: { startsOn: Date; endsOn: Date }): Date {
  const d = new Date(day);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  if (d < to.startsOn) return new Date(to.startsOn);
  if (d > to.endsOn) return new Date(to.endsOn);
  return d;
}
type Ref = { sectionId: string; label: string };

/**
 * The end of the year: next year's classes copied from this one, a decision
 * for every student (promote, keep in the same class, or leave), then the
 * year closed and the next one made current. Decisions are kept on this
 * year's enrolments (promoted / detained / left, with next year's place made
 * ahead), so they can be changed until the year is closed. Students who
 * leave stay active until then.
 */
@Injectable()
export class RolloverService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>, timeoutMs?: number) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId, timeoutMs });
  }

  private async yearView(tx: Tx, s: Year): Promise<SessionView> {
    const [classes, students] = await Promise.all([
      tx.schoolClass.count({ where: { sessionId: s.id } }),
      tx.enrolment.count({ where: { sessionId: s.id, status: { not: "left" } } }),
    ]);
    return { id: s.id, name: s.name, startsOn: isoDay(s.startsOn)!, endsOn: isoDay(s.endsOn)!, status: s.status, classes, students };
  }

  /** The year after the current one: an upcoming year already made, or none yet. */
  private async nextYear(tx: Tx, schoolId: string, from: Year): Promise<Year | null> {
    return tx.academicSession.findFirst({ where: { schoolId, status: "upcoming", startsOn: { gt: from.startsOn } }, orderBy: { startsOn: "asc" } });
  }

  /**
   * Where each of this year's sections goes: "promote" to the next class
   * (by order) in next year, in the section of the same name (else the
   * first); "detain" to the same class next year. Matched by name, as next
   * year's classes are copies.
   */
  private async mapping(tx: Tx, schoolId: string, from: Year, to: Year | null) {
    const classes = await tx.schoolClass.findMany({
      where: { schoolId, sessionId: from.id },
      include: { sections: { orderBy: { name: "asc" } } },
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });
    const next = to
      ? await tx.schoolClass.findMany({
          where: { schoolId, sessionId: to.id },
          include: { sections: { orderBy: { name: "asc" } } },
          orderBy: [{ position: "asc" }, { name: "asc" }],
        })
      : [];
    const byName = new Map(next.map((k) => [k.name.toLowerCase(), k]));
    const pick = (className: string | undefined, sectionName: string): Ref | null => {
      const k = className ? byName.get(className.toLowerCase()) : undefined;
      const s = k ? (k.sections.find((x) => x.name === sectionName) ?? k.sections[0]) : undefined;
      return k && s ? { sectionId: s.id, label: sectionLabel(k.name, s.name) } : null;
    };
    const sections = classes.flatMap((k, i) =>
      k.sections.map((s) => ({
        sectionId: s.id,
        label: sectionLabel(k.name, s.name),
        className: k.name,
        last: i === classes.length - 1,
        promoteTo: i < classes.length - 1 ? pick(classes[i + 1]!.name, s.name) : null,
        detainTo: pick(k.name, s.name),
      })),
    );
    const nextSections = next.flatMap((k) => k.sections.map((s) => ({ sectionId: s.id, label: sectionLabel(k.name, s.name), className: k.name })));
    return { sections, nextSections };
  }

  /* ---------------------------------------------------------------- plan */

  plan(c: SchoolCtx): Promise<RolloverPlan> {
    return this.run(c, (tx) => this.planIn(tx, c.who.schoolId));
  }

  private async planIn(tx: Tx, schoolId: string): Promise<RolloverPlan> {
    const from = await currentSession(tx, schoolId);
    const to = await this.nextYear(tx, schoolId, from);
    const { sections, nextSections } = await this.mapping(tx, schoolId, from, to);
    // the students still here this year (mid-year leavers are done with)
    const enrolments = await tx.enrolment.findMany({
      where: { schoolId, sessionId: from.id, student: { status: "active" } },
      include: { student: { select: { id: true, name: true, admissionNo: true } } },
      orderBy: [{ rollNo: "asc" }, { student: { name: "asc" } }],
    });
    const ahead = to
      ? await tx.enrolment.findMany({
          where: { schoolId, sessionId: to.id, studentId: { in: enrolments.map((e) => e.studentId) } },
          include: { section: { include: { class: { select: { name: true } } } } },
        })
      : [];
    const placed = new Map(ahead.map((e) => [e.studentId, { sectionId: e.sectionId, label: sectionLabel(e.section.class.name, e.section.name) }]));
    const decision = (status: string): RolloverAction | null =>
      status === "promoted" ? "promote" : status === "detained" ? "detain" : status === "left" ? "leave" : null;
    const counts = { students: 0, promote: 0, detain: 0, leave: 0, pending: 0 };
    const out: RolloverSection[] = sections.map((s) => ({
      sectionId: s.sectionId,
      label: s.label,
      className: s.className,
      promoteTo: s.promoteTo,
      detainTo: s.detainTo,
      students: enrolments
        .filter((e) => e.sectionId === s.sectionId)
        .map((e) => {
          const d = decision(e.status);
          counts.students++;
          counts[d ?? "pending"]++;
          return {
            studentId: e.student.id,
            name: e.student.name,
            admissionNo: e.student.admissionNo,
            rollNo: e.rollNo,
            decision: d,
            to: placed.get(e.studentId) ?? null,
          };
        }),
    }));
    return { from: await this.yearView(tx, from), to: to ? await this.yearView(tx, to) : null, nextSections, sections: out, counts };
  }

  /* ------------------------------------------------------------- step 1 */

  /**
   * Make next year (if needed) and copy this year's classes, sections, subjects and, if wanted, teachers and
   * fee plans into it (fee plans as drafts, a year on, for the accounts office to check and publish). Anything
   * already there is kept.
   */
  prepare(c: SchoolCtx, input: { copyTeachers: boolean; copyFees: boolean; copyTeaching: boolean }): Promise<RolloverPlan> {
    return this.run(
      c,
      async (tx) => {
        const schoolId = c.who.schoolId;
        const from = await currentSession(tx, schoolId);
        let to = await this.nextYear(tx, schoolId, from);
        if (!to) {
          const y = academicYearOf(new Date(from.endsOn.getTime() + 86_400_000));
          const clash = await tx.academicSession.findFirst({ where: { schoolId, name: y.name } });
          if (clash) throw Errors.conflict("YEAR_EXISTS", `${y.name} is already there, but not as next year. Check Academic years.`);
          to = await tx.academicSession.create({
            data: { schoolId, name: y.name, startsOn: new Date(`${y.startsOn}T00:00:00Z`), endsOn: new Date(`${y.endsOn}T00:00:00Z`), status: "upcoming" },
          });
        }
        const copyFees = input.copyFees && can(c.who, "fees.manage");
        const teaching = { syllabi: input.copyTeaching && can(c.who, "syllabus.manage"), papers: input.copyTeaching && can(c.who, "papers.manage") };
        const classes = await tx.schoolClass.findMany({
          where: { schoolId, sessionId: from.id },
          include: {
            sections: { include: { assignments: { include: { membership: { select: { status: true } } } } } },
            subjects: true,
            feePlan: {
              include: { instalments: { orderBy: { position: "asc" }, include: { amounts: { include: { head: { select: { archivedAt: true } } } } } } },
            },
          },
        });
        if (!classes.length) throw Errors.validation(`${from.name} has no classes to copy. Set up classes first.`);
        const existing = await tx.schoolClass.findMany({
          where: { schoolId, sessionId: to.id },
          include: { sections: true, subjects: true, feePlan: { select: { id: true } } },
        });
        const copied = { classes: 0, sections: 0, subjects: 0, teachers: 0, feePlans: 0, syllabi: 0, questions: 0, blueprints: 0 };
        for (const k of classes) {
          let target = existing.find((x) => x.name.toLowerCase() === k.name.toLowerCase());
          if (!target) {
            target = {
              ...(await tx.schoolClass.create({
                data: { schoolId, sessionId: to.id, name: k.name, position: k.position, periodAttendance: k.periodAttendance },
              })),
              sections: [],
              subjects: [],
              feePlan: null,
            };
            copied.classes++;
          }
          if (teaching.syllabi || teaching.papers) await this.copyTeaching(tx, schoolId, k.id, target.id, to, teaching, copied);
          if (copyFees && k.feePlan && !target.feePlan) {
            // a draft for next year: the same instalments and amounts, due a year later (archived fees left out)
            const plan = await tx.feePlan.create({ data: { schoolId, classId: target.id, status: "draft", note: k.feePlan.note } });
            for (const [position, i] of k.feePlan.instalments.entries()) {
              const row = await tx.feeInstalment.create({ data: { schoolId, planId: plan.id, name: i.name, dueOn: aYearOn(i.dueOn, to), position } });
              const amounts = i.amounts.filter((a) => !a.head.archivedAt && a.amount > 0);
              if (amounts.length) {
                await tx.feeAmount.createMany({ data: amounts.map((a) => ({ schoolId, instalmentId: row.id, headId: a.headId, amount: a.amount })) });
              }
            }
            copied.feePlans++;
          }
          for (const cs of k.subjects) {
            if (target.subjects.some((x) => x.subjectId === cs.subjectId)) continue;
            await tx.classSubject.create({ data: { schoolId, classId: target.id, subjectId: cs.subjectId, periodsPerWeek: cs.periodsPerWeek } });
            copied.subjects++;
          }
          for (const s of k.sections) {
            let section = target.sections.find((x) => x.name === s.name);
            if (!section) {
              section = await tx.section.create({ data: { schoolId, classId: target.id, name: s.name, room: s.room, capacity: s.capacity } });
              copied.sections++;
            }
            if (!input.copyTeachers) continue;
            const already = await tx.teacherAssignment.findMany({ where: { schoolId, sectionId: section.id } });
            for (const a of s.assignments) {
              if (a.membership.status !== "active") continue;
              const taken = already.some((x) => x.kind === a.kind && (a.kind === "class_teacher" || x.subjectId === a.subjectId));
              if (taken) continue;
              await tx.teacherAssignment.create({
                data: { schoolId, sectionId: section.id, membershipId: a.membershipId, kind: a.kind, subjectId: a.subjectId },
              });
              copied.teachers++;
            }
          }
        }
        await auditBy(tx, c, {
          action: "session.prepare",
          entity: "academic_session",
          entityId: to.id,
          subject: to.name,
          after: { from: from.name, ...copied },
        });
        return this.planIn(tx, schoolId);
      },
      60_000,
    );
  }

  /**
   * A class's syllabi (chapters, weeks and topics), question bank and paper blueprints, into next year's class.
   * Questions and blueprints point at next year's chapters: the copy's, or a chapter of the same title in a
   * syllabus already set up there. What's already there is kept: a subject that has questions gets none.
   */
  private async copyTeaching(
    tx: Tx,
    schoolId: string,
    fromId: string,
    toId: string,
    to: Year,
    what: { syllabi: boolean; papers: boolean },
    copied: { syllabi: number; questions: number; blueprints: number },
  ) {
    const [syllabi, have] = await Promise.all([
      tx.syllabus.findMany({
        where: { schoolId, classId: fromId },
        include: { chapters: { orderBy: { position: "asc" }, include: { topics: { orderBy: { position: "asc" } } } } },
      }),
      tx.syllabus.findMany({ where: { schoolId, classId: toId }, include: { chapters: { select: { id: true, title: true } } } }),
    ]);
    const chapters = new Map<string, string>();
    const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    for (const s of syllabi) {
      const there = have.find((h) => h.subjectId === s.subjectId);
      if (there) {
        for (const ch of s.chapters) {
          const same = there.chapters.find((x) => sameTitle(x.title, ch.title));
          if (same) chapters.set(ch.id, same.id);
        }
        continue;
      }
      if (!what.syllabi) continue;
      const copy = await tx.syllabus.create({
        data: { schoolId, classId: toId, subjectId: s.subjectId, templateId: s.templateId, startsOn: s.startsOn ? aYearOn(s.startsOn, to) : null },
      });
      for (const ch of s.chapters) {
        const made = await tx.syllabusChapter.create({
          data: { schoolId, syllabusId: copy.id, position: ch.position, unit: ch.unit, title: ch.title, weeks: ch.weeks },
        });
        chapters.set(ch.id, made.id);
        if (ch.topics.length)
          await tx.syllabusTopic.createMany({ data: ch.topics.map((t) => ({ schoolId, chapterId: made.id, position: t.position, title: t.title })) });
      }
      copied.syllabi++;
    }
    if (!what.papers) return;

    const [questions, asked, blueprints, planned] = await Promise.all([
      tx.question.findMany({ where: { schoolId, classId: fromId }, orderBy: { createdAt: "asc" } }),
      tx.question.findMany({ where: { schoolId, classId: toId }, select: { subjectId: true }, distinct: ["subjectId"] }),
      tx.paperBlueprint.findMany({ where: { schoolId, classId: fromId } }),
      tx.paperBlueprint.findMany({ where: { schoolId, classId: toId }, select: { subjectId: true, name: true } }),
    ]);
    const hasQuestions = new Set(asked.map((q) => q.subjectId));
    const fresh = questions.filter((q) => !hasQuestions.has(q.subjectId));
    if (fresh.length) {
      await tx.question.createMany({
        data: fresh.map((q) => ({
          schoolId,
          classId: toId,
          subjectId: q.subjectId,
          chapterId: q.chapterId ? (chapters.get(q.chapterId) ?? null) : null,
          type: q.type,
          marks: q.marks,
          difficulty: q.difficulty,
          text: q.text,
          options: q.options,
          answer: q.answer,
          createdBy: q.createdBy,
          createdByName: q.createdByName,
        })),
      });
      copied.questions += fresh.length;
    }
    for (const b of blueprints) {
      if (planned.some((x) => x.subjectId === b.subjectId && sameTitle(x.name, b.name))) continue;
      await tx.paperBlueprint.create({
        data: {
          schoolId,
          classId: toId,
          subjectId: b.subjectId,
          name: b.name,
          minutes: b.minutes,
          instructions: b.instructions,
          sections: b.sections as Prisma.InputJsonValue,
          chapterIds: b.chapterIds.flatMap((id) => chapters.get(id) ?? []),
          mix: b.mix as Prisma.InputJsonValue,
        },
      });
      copied.blueprints++;
    }
  }

  /* ------------------------------------------------------------- step 2 */

  /** Decide for students: next year's place is made now (promote, keep), or they're marked to leave at the close. A new decision replaces an earlier one. */
  decide(c: SchoolCtx, input: RolloverMoves): Promise<RolloverPlan> {
    return this.run(
      c,
      async (tx) => {
        const schoolId = c.who.schoolId;
        const from = await currentSession(tx, schoolId);
        const ids = [...new Set(input.moves.map((m) => m.studentId))];
        const current = await tx.enrolment.findMany({
          where: { schoolId, sessionId: from.id, studentId: { in: ids }, student: { status: "active" } },
          include: { student: { select: { name: true } } },
        });
        const byStudent = new Map(current.map((e) => [e.studentId, e]));
        if (ids.some((id) => !byStudent.has(id))) throw Errors.notFound("Student");
        const to = await this.nextYear(tx, schoolId, from);
        if (!to) throw Errors.conflict("NEXT_YEAR_MISSING", "Set up next year's classes first.");
        const { sections, nextSections } = await this.mapping(tx, schoolId, from, to);
        const valid = new Map(nextSections.map((s) => [s.sectionId, s]));
        // undo earlier decisions, then place everyone in name order (roll numbers follow)
        await this.undoIn(tx, schoolId, from.id, to.id, ids);
        const counts = { promote: 0, detain: 0, leave: 0 };
        const going = new Map<string, { studentId: string }[]>();
        for (const m of input.moves) {
          const e = byStudent.get(m.studentId)!;
          counts[m.action]++;
          if (m.action === "leave") {
            await tx.enrolment.update({ where: { id: e.id }, data: { status: "left" } });
            continue;
          }
          const map = sections.find((s) => s.sectionId === e.sectionId)!;
          if (m.sectionId && !valid.has(m.sectionId)) throw Errors.notFound("Section");
          const target = m.sectionId ?? (m.action === "promote" ? map.promoteTo?.sectionId : map.detainTo?.sectionId);
          if (!target)
            throw Errors.validation(
              m.action === "promote" && map.last
                ? `${e.student.name} is in the last class. Mark them as leaving, or pick a section.`
                : `There's no section for ${e.student.name} next year. Set up ${to.name}'s classes first.`,
            );
          await tx.enrolment.update({ where: { id: e.id }, data: { status: m.action === "promote" ? "promoted" : "detained" } });
          going.set(target, [...(going.get(target) ?? []), { studentId: e.studentId }]);
        }
        for (const [sectionId, list] of going) {
          const s = await tx.section.findFirstOrThrow({ where: { id: sectionId, schoolId } });
          const label = valid.get(sectionId)!.label;
          if (s.capacity) {
            const n = await tx.enrolment.count({ where: { schoolId, sectionId, status: "studying" } });
            if (n + list.length > s.capacity)
              throw new AppError(
                "SECTION_FULL",
                `${label} next year would have ${n + list.length} students; its capacity is ${s.capacity}. Raise it, or send some to another section.`,
                409,
              );
          }
          // roll numbers are given at the close, in name order, so changed decisions leave no gaps
          for (const x of list) await tx.enrolment.create({ data: { schoolId, studentId: x.studentId, sessionId: to.id, sectionId, rollNo: null } });
        }
        await auditBy(tx, c, {
          action: "session.rollover_decide",
          entity: "academic_session",
          entityId: from.id,
          subject: from.name,
          after: { to: to.name, ...counts },
        });
        return this.planIn(tx, schoolId);
      },
      120_000,
    );
  }

  /** Take decisions back: next year's places are removed and the students are "to decide" again. */
  undo(c: SchoolCtx, studentIds: string[]): Promise<RolloverPlan> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const from = await currentSession(tx, schoolId);
      const found = await tx.enrolment.count({ where: { schoolId, sessionId: from.id, studentId: { in: studentIds }, student: { status: "active" } } });
      if (found !== new Set(studentIds).size) throw Errors.notFound("Student");
      const to = await this.nextYear(tx, schoolId, from);
      if (!to) throw Errors.conflict("NEXT_YEAR_MISSING", "Set up next year's classes first.");
      await this.undoIn(tx, schoolId, from.id, to.id, studentIds);
      return this.planIn(tx, schoolId);
    });
  }

  private async undoIn(tx: Tx, schoolId: string, fromId: string, toId: string, studentIds: string[]) {
    await tx.enrolment.deleteMany({ where: { schoolId, sessionId: toId, studentId: { in: studentIds } } });
    await tx.enrolment.updateMany({
      where: { schoolId, sessionId: fromId, studentId: { in: studentIds }, status: { in: ["promoted", "detained", "left"] }, student: { status: "active" } },
      data: { status: "studying" },
    });
  }

  /* ------------------------------------------------------------- step 3 */

  /** Close this year and make next year current. Every student still here needs a decision; those leaving are marked as left. */
  close(c: SchoolCtx): Promise<RolloverResult> {
    return this.run(
      c,
      async (tx) => {
        const schoolId = c.who.schoolId;
        const from = await currentSession(tx, schoolId);
        const to = await this.nextYear(tx, schoolId, from);
        if (!to) throw Errors.conflict("NEXT_YEAR_MISSING", "Set up next year's classes first.");
        const pending = await tx.enrolment.findMany({
          where: { schoolId, sessionId: from.id, status: "studying", student: { status: "active" } },
          include: { section: { include: { class: { select: { name: true } } } } },
        });
        if (pending.length) {
          const where = [...new Set(pending.map((e) => sectionLabel(e.section.class.name, e.section.name)))];
          throw new AppError(
            "STUDENTS_PENDING",
            `${pending.length} student${pending.length === 1 ? " still needs" : "s still need"} a decision (${where.slice(0, 6).join(", ")}${where.length > 6 ? "…" : ""}).`,
            409,
          );
        }
        const leaving = await tx.enrolment.findMany({
          where: { schoolId, sessionId: from.id, status: "left", student: { status: "active" } },
          include: { section: { include: { class: true } }, student: { include: { guardians: { select: { userId: true } } } } },
        });
        const lastClass = await tx.schoolClass.findFirst({ where: { schoolId, sessionId: from.id }, orderBy: [{ position: "desc" }, { name: "desc" }] });
        const parents = new Set<string>();
        for (const e of leaving) {
          const reason = e.section.classId === lastClass?.id ? `Completed ${e.section.class.name}` : `Left at the end of ${from.name}`;
          await tx.student.update({ where: { id: e.studentId }, data: { status: "left", leftOn: from.endsOn, leftReason: reason } });
          await switchOffSignIn(tx, schoolId, e.student.admissionNo, "student_left");
          for (const g of e.student.guardians) parents.add(g.userId);
        }
        // next year's roll numbers, in name order in each section (the promoted and those admitted ahead
        // together), after any a section already has
        const placed = await tx.enrolment.findMany({ where: { schoolId, sessionId: to.id }, include: { student: { select: { name: true } } } });
        const bySection = new Map<string, typeof placed>();
        for (const e of placed) bySection.set(e.sectionId, [...(bySection.get(e.sectionId) ?? []), e]);
        for (const list of bySection.values()) {
          const from = Math.max(0, ...list.map((e) => e.rollNo ?? 0));
          const sorted = list.filter((e) => e.rollNo == null).sort((a, b) => a.student.name.localeCompare(b.student.name));
          for (const [i, e] of sorted.entries()) await tx.enrolment.update({ where: { id: e.id }, data: { rollNo: from + i + 1 } });
        }
        await tx.academicSession.update({ where: { id: from.id }, data: { status: "closed" } });
        await tx.academicSession.update({ where: { id: to.id }, data: { status: "current" } });
        for (const p of parents) await syncParentAccess(tx, schoolId, p);
        const [promoted, detained] = await Promise.all([
          tx.enrolment.count({ where: { schoolId, sessionId: from.id, status: "promoted" } }),
          tx.enrolment.count({ where: { schoolId, sessionId: from.id, status: "detained" } }),
        ]);
        const result = { promoted, detained, left: leaving.length };
        await auditBy(tx, c, {
          action: "session.rollover",
          entity: "academic_session",
          entityId: to.id,
          subject: to.name,
          before: { current: from.name },
          after: { current: to.name, ...result },
        });
        const closed = await tx.academicSession.findUniqueOrThrow({ where: { id: from.id } });
        const current = await tx.academicSession.findUniqueOrThrow({ where: { id: to.id } });
        return { closed: await this.yearView(tx, closed), current: await this.yearView(tx, current), ...result };
      },
      120_000,
    );
  }
}
