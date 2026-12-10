import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { emit } from "@/server/core/events/emit";
import { students } from "@/server/core/people/schema";
import { getSettings } from "@/server/core/settings";
import { academicSessions, classes, enrollments, sections, subjects, teacherAssignments } from "./schema";
import { ensureWritable, record, type AcademicActor } from "./common";
import { createSession, getCurrentSession, getNextSession, suggestSession } from "./sessions";

/* ------------------------------------------------------------------------ */
/* Other modules (timetable bell schedules, grading scales…) copy their own  */
/* per-session setup by registering here.                                     */
/* ------------------------------------------------------------------------ */

export type RolloverCopier = {
  key: string;
  label: string;
  copy: (tx: Tx, ctx: { schoolId: string; fromSessionId: string; toSessionId: string; sectionMap: Map<string, string> }) => Promise<number>;
};
const g = globalThis as unknown as { __vpsRolloverCopiers?: Map<string, RolloverCopier> };
const copiers = (g.__vpsRolloverCopiers ??= new Map());
export function registerRolloverCopier(c: RolloverCopier) {
  copiers.set(c.key, c);
}
export function rolloverCopiers() {
  return [...copiers.values()];
}

/* ------------------------------------------------------------------ state */

export async function rolloverState(tx: Tx, schoolId: string) {
  const current = await getCurrentSession(tx, schoolId);
  const next = await getNextSession(tx, schoolId);
  if (!current) return { current: null, next, suggestion: suggestSession(null), copied: null, sections: [], totals: null };

  const [fromSections, toCounts, enrollRows, nextEnrolled] = await Promise.all([
    tx
      .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name, classShort: classes.shortName, order: classes.displayOrder })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, current.id)))
      .orderBy(asc(classes.displayOrder), asc(sections.name)),
    next
      ? Promise.all([
          tx.select({ n: count() }).from(sections).where(eq(sections.sessionId, next.id)),
          tx.select({ n: count() }).from(subjects).where(eq(subjects.sessionId, next.id)),
          tx.select({ n: count() }).from(teacherAssignments).where(and(eq(teacherAssignments.sessionId, next.id), eq(teacherAssignments.status, "draft"))),
          tx.select({ n: count() }).from(teacherAssignments).where(and(eq(teacherAssignments.sessionId, next.id), eq(teacherAssignments.status, "active"))),
          tx.select({ n: count() }).from(enrollments).where(and(eq(enrollments.sessionId, next.id), eq(enrollments.status, "active"), isNull(enrollments.rollNumber))),
        ])
      : null,
    tx
      .select({ sectionId: enrollments.sectionId, outcome: enrollments.outcome, n: count() })
      .from(enrollments)
      .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, current.id), eq(enrollments.status, "active")))
      .groupBy(enrollments.sectionId, enrollments.outcome),
    next ? tx.select({ n: count() }).from(enrollments).where(and(eq(enrollments.sessionId, next.id), eq(enrollments.status, "active"))) : null,
  ]);

  const sectionsState = fromSections.map((s) => {
    const mine = enrollRows.filter((r) => r.sectionId === s.id);
    const total = mine.reduce((a, r) => a + r.n, 0);
    const by = (o: string | null) => mine.filter((r) => r.outcome === o).reduce((a, r) => a + r.n, 0);
    return {
      ...s,
      label: `${s.classShort}-${s.name}`,
      total,
      decided: total - by(null),
      promoted: by("promoted"),
      detained: by("detained"),
      left: by("left"),
      completed: by("completed"),
    };
  });
  const sum = (k: "total" | "decided" | "promoted" | "detained" | "left" | "completed") => sectionsState.reduce((a, s) => a + s[k], 0);

  return {
    current,
    next,
    suggestion: suggestSession(current),
    copied: toCounts
      ? {
          sections: toCounts[0][0].n,
          subjects: toCounts[1][0].n,
          draftAssignments: toCounts[2][0].n,
          activeAssignments: toCounts[3][0].n,
          withoutRollNumber: toCounts[4][0].n,
          enrolled: nextEnrolled?.[0].n ?? 0,
        }
      : null,
    sections: sectionsState,
    totals: { students: sum("total"), decided: sum("decided"), promoted: sum("promoted"), detained: sum("detained"), left: sum("left"), completed: sum("completed") },
  };
}

export type RolloverState = Awaited<ReturnType<typeof rolloverState>>;

/** Step 1: create next year's session with suggested dates. */
export async function createNextSession(tx: Tx, actor: AcademicActor, input?: { name: string; startDate: string; endDate: string }) {
  const current = await getCurrentSession(tx, actor.schoolId);
  if (!current) throw Errors.conflict("NO_CURRENT_SESSION", "Create the current session first.");
  const existing = await getNextSession(tx, actor.schoolId);
  if (existing) return existing;
  return createSession(tx, actor, input ?? suggestSession(current));
}

/**
 * Step 2: copy sections (with rooms and capacity), subjects and — as drafts —
 * teacher assignments into the next session. Safe to run again: anything that
 * already exists is left alone.
 */
export async function copyStructure(tx: Tx, actor: AcademicActor, opts: { sections: boolean; subjects: boolean; assignments: boolean; extras?: string[] }) {
  const current = await getCurrentSession(tx, actor.schoolId);
  const next = await getNextSession(tx, actor.schoolId);
  if (!current || !next) throw Errors.conflict("NO_NEXT_SESSION", "Create next year's session first.");
  await ensureWritable(tx, actor, next.id);

  const fromSections = await tx.select().from(sections).where(eq(sections.sessionId, current.id));
  const toSections = await tx.select().from(sections).where(eq(sections.sessionId, next.id));
  const key = (s: { classId: string; name: string }) => `${s.classId}:${s.name}`;
  const sectionMap = new Map<string, string>();
  const have = new Map(toSections.map((s) => [key(s), s.id]));
  let addedSections = 0;
  for (const s of fromSections) {
    let id = have.get(key(s));
    if (!id && opts.sections) {
      [{ id }] = await tx
        .insert(sections)
        .values({ schoolId: actor.schoolId, sessionId: next.id, classId: s.classId, name: s.name, room: s.room, capacity: s.capacity })
        .returning({ id: sections.id });
      addedSections++;
    }
    if (id) sectionMap.set(s.id, id);
  }

  const subjectMap = new Map<string, string>();
  let addedSubjects = 0;
  {
    const from = await tx.select().from(subjects).where(eq(subjects.sessionId, current.id));
    const to = await tx.select().from(subjects).where(eq(subjects.sessionId, next.id));
    const skey = (s: { classId: string; name: string }) => `${s.classId}:${s.name.toLowerCase()}`;
    const haveSub = new Map(to.map((s) => [skey(s), s.id]));
    for (const s of from) {
      let id = haveSub.get(skey(s));
      if (!id && opts.subjects) {
        [{ id }] = await tx
          .insert(subjects)
          .values({ schoolId: actor.schoolId, sessionId: next.id, classId: s.classId, name: s.name, code: s.code, color: s.color, isOptional: s.isOptional, displayOrder: s.displayOrder })
          .returning({ id: subjects.id });
        addedSubjects++;
      }
      if (id) subjectMap.set(s.id, id);
    }
  }

  let addedAssignments = 0;
  if (opts.assignments) {
    const from = await tx
      .select({ staffId: teacherAssignments.staffId, sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId })
      .from(teacherAssignments)
      .where(and(eq(teacherAssignments.sessionId, current.id), eq(teacherAssignments.status, "active")));
    const to = await tx.select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId }).from(teacherAssignments).where(eq(teacherAssignments.sessionId, next.id));
    const taken = new Set(to.map((a) => `${a.sectionId}:${a.subjectId ?? "ct"}`));
    const rows = from
      .map((a) => ({ staffId: a.staffId, sectionId: sectionMap.get(a.sectionId), subjectId: a.subjectId ? (subjectMap.get(a.subjectId) ?? undefined) : null }))
      .filter((a): a is { staffId: string; sectionId: string; subjectId: string | null } => !!a.sectionId && a.subjectId !== undefined)
      .filter((a) => !taken.has(`${a.sectionId}:${a.subjectId ?? "ct"}`));
    if (rows.length) await tx.insert(teacherAssignments).values(rows.map((r) => ({ ...r, schoolId: actor.schoolId, sessionId: next.id, status: "draft" as const })));
    addedAssignments = rows.length;
  }

  const extras: Record<string, number> = {};
  for (const c of rolloverCopiers()) {
    if (opts.extras && !opts.extras.includes(c.key)) continue;
    extras[c.key] = await c.copy(tx, { schoolId: actor.schoolId, fromSessionId: current.id, toSessionId: next.id, sectionMap });
  }

  await record(tx, actor, "rollover.copied", `Copied ${current.name} structure to ${next.name}: ${addedSections} sections, ${addedSubjects} subjects, ${addedAssignments} draft assignments`, {
    entity: "session",
    entityId: next.id,
    after: { sections: addedSections, subjects: addedSubjects, assignments: addedAssignments, ...extras },
  });
  return { sections: addedSections, subjects: addedSubjects, assignments: addedAssignments, extras };
}

/* ------------------------------------------------------------- promotions */

export type Decision = "promoted" | "detained" | "left";

/** Step 3 (per section): students, their decision so far, and where they would go. */
export async function promotionSheet(tx: Tx, schoolId: string, fromSectionId: string) {
  const current = await getCurrentSession(tx, schoolId);
  const next = await getNextSession(tx, schoolId);
  if (!current || !next) throw Errors.conflict("NO_NEXT_SESSION", "Create next year's session first.");
  const [from] = await tx
    .select({ id: sections.id, name: sections.name, sessionId: sections.sessionId, classId: classes.id, className: classes.name, classShort: classes.shortName, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, fromSectionId)));
  if (!from || from.sessionId !== current.id) throw Errors.notFound("Section");

  const classList = await tx.select().from(classes).where(eq(classes.schoolId, schoolId)).orderBy(asc(classes.displayOrder));
  const idx = classList.findIndex((c) => c.id === from.classId);
  const nextClass = classList[idx + 1] ?? null;
  const targets = await tx
    .select({ id: sections.id, name: sections.name, classId: classes.id, classShort: classes.shortName, className: classes.name })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.sessionId, next.id), inArray(sections.classId, [from.classId, ...(nextClass ? [nextClass.id] : [])])))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const pick = (classId: string) => targets.find((t) => t.classId === classId && t.name === from.name) ?? targets.find((t) => t.classId === classId) ?? null;

  const rows = await tx
    .select({
      enrollmentId: enrollments.id,
      studentId: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNo: students.admissionNo,
      photoUrl: students.photoUrl,
      rollNumber: enrollments.rollNumber,
      outcome: enrollments.outcome,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.sectionId, fromSectionId), eq(enrollments.status, "active")))
    .orderBy(sql`${enrollments.rollNumber} nulls last`, asc(students.firstName));
  const placed = rows.length
    ? await tx
        .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.sessionId, next.id), eq(enrollments.status, "active"), inArray(enrollments.studentId, rows.map((r) => r.studentId))))
    : [];
  const placedBy = new Map(placed.map((p) => [p.studentId, p.sectionId]));

  return {
    from: { ...from, label: `${from.classShort}-${from.name}` },
    current,
    next,
    /** No next class: promoting means finishing school (alumni). */
    finalClass: !nextClass,
    nextClassName: nextClass?.name ?? null,
    targets: targets.map((t) => ({ ...t, label: `${t.classShort}-${t.name}` })),
    defaults: { promoted: nextClass ? (pick(nextClass.id)?.id ?? null) : null, detained: pick(from.classId)?.id ?? null },
    students: rows.map((r) => ({
      ...r,
      decision: (r.outcome === "completed" ? "promoted" : r.outcome) as Decision | null,
      targetSectionId: placedBy.get(r.studentId) ?? null,
    })),
  };
}

export type PromotionSheet = Awaited<ReturnType<typeof promotionSheet>>;

/**
 * Save the decisions for one section. Promoted/detained students get an
 * enrollment in next year's section straight away (so roll numbers, timetable
 * and fees can be prepared); the current year's enrollment stays active until
 * the next session is made current. Saving again simply replaces the plan.
 */
export async function applyPromotions(tx: Tx, actor: AcademicActor, fromSectionId: string, decisions: { studentId: string; decision: Decision; targetSectionId?: string | null }[]) {
  const sheet = await promotionSheet(tx, actor.schoolId, fromSectionId);
  await ensureWritable(tx, actor, sheet.next.id);
  const known = new Map(sheet.students.map((s) => [s.studentId, s]));
  const validTargets = new Map(sheet.targets.map((t) => [t.id, t]));
  const targetClassOk = (decision: Decision, classId: string) => (decision === "detained" ? classId === sheet.from.classId : classId !== sheet.from.classId);

  let promoted = 0;
  let detained = 0;
  let left = 0;
  let graduated = 0;
  for (const d of decisions) {
    const s = known.get(d.studentId);
    if (!s) continue;
    const graduating = d.decision === "promoted" && sheet.finalClass;
    const outcome = graduating ? "completed" : d.decision;
    let target: string | null = null;
    if (d.decision !== "left" && !graduating) {
      target = d.targetSectionId ?? (d.decision === "promoted" ? sheet.defaults.promoted : sheet.defaults.detained);
      const t = target ? validTargets.get(target) : null;
      if (!t || !targetClassOk(d.decision, t.classId))
        throw Errors.validation(
          d.decision === "promoted"
            ? `Add a section for ${sheet.nextClassName ?? "the next class"} in ${sheet.next.name} first (step 2 copies them).`
            : `Add a section for ${sheet.from.className} in ${sheet.next.name} first.`,
        );
    }

    await tx.update(enrollments).set({ outcome }).where(eq(enrollments.id, s.enrollmentId));
    if (s.targetSectionId !== target) {
      await tx.delete(enrollments).where(and(eq(enrollments.studentId, s.studentId), eq(enrollments.sessionId, sheet.next.id)));
      if (target) {
        await tx.insert(enrollments).values({ schoolId: actor.schoolId, sessionId: sheet.next.id, studentId: s.studentId, sectionId: target, fromDate: sheet.next.startDate });
        await emit(tx, actor.schoolId, "StudentEnrolled", { studentId: s.studentId, sectionId: target, sessionId: sheet.next.id });
      }
    }
    if (graduating) graduated++;
    else if (d.decision === "promoted") promoted++;
    else if (d.decision === "detained") detained++;
    else left++;
  }
  await record(tx, actor, "rollover.promotions", `Year-end decisions for ${sheet.from.label}: ${[promoted && `${promoted} promoted`, graduated && `${graduated} completed school`, detained && `${detained} detained`, left && `${left} leaving`].filter(Boolean).join(", ") || "none"}`, {
    entity: "section",
    entityId: fromSectionId,
    after: { promoted, graduated, detained, left },
  });
  return { promoted, detained, left, graduated };
}

/** Default roll-number rule from school settings. */
export async function rollNumberRule(tx: Tx, schoolId: string) {
  const s = await getSettings(tx, schoolId);
  return s["rollover.rollNumberRule"];
}

/** Sessions for pickers that offer only the sessions a rollover can target. */
export async function upcomingSessions(tx: Tx, schoolId: string) {
  return tx.select().from(academicSessions).where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.status, "upcoming"))).orderBy(asc(academicSessions.startDate));
}
