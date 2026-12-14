import { and, asc, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { academicSessions, classes, enrollments, sections, subjects, teacherAssignments } from "./schema";
import { STANDARD_CLASSES, SUBJECT_PRESETS, ensureWritable, friendlyDbError, heldInSection, record, type AcademicActor, type Wing } from "./common";

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw Errors.validation(r.error.issues[0]?.message ?? "Some fields are invalid.", r.error.flatten().fieldErrors);
  return r.data;
}

/* ================================================================ classes */

export async function listClasses(tx: Tx, schoolId: string) {
  return tx.select().from(classes).where(eq(classes.schoolId, schoolId)).orderBy(asc(classes.displayOrder), asc(classes.name));
}

const classInput = z.object({
  name: z.string().trim().min(1, "Name the class, e.g. Class 6.").max(40),
  shortName: z.string().trim().min(1, "Add a short name, e.g. 6.").max(8, "Keep the short name to 8 characters."),
  wing: z.enum(["pre_primary", "primary", "middle", "secondary", "senior_secondary"]).nullable().optional(),
});
export type ClassInput = z.input<typeof classInput>;

/** One tap: add the standard Nursery → Class 12 list (skips any the school already has). */
export async function addStandardClasses(tx: Tx, actor: AcademicActor, names: string[]) {
  const existing = new Set((await listClasses(tx, actor.schoolId)).map((c) => c.name.toLowerCase()));
  const picked = STANDARD_CLASSES.filter((c) => names.includes(c.name) && !existing.has(c.name.toLowerCase()));
  if (!picked.length) return 0;
  await tx.insert(classes).values(picked.map((c) => ({ schoolId: actor.schoolId, name: c.name, shortName: c.shortName, wing: c.wing, displayOrder: c.order * 10 })));
  await record(tx, actor, "class.created", `Added ${picked.length} classes (${picked[0].name}${picked.length > 1 ? ` – ${picked.at(-1)!.name}` : ""})`, { entity: "class" });
  return picked.length;
}

export async function createClass(tx: Tx, actor: AcademicActor, raw: ClassInput) {
  const input = parse(classInput, raw);
  const [{ top }] = await tx.select({ top: max(classes.displayOrder) }).from(classes).where(eq(classes.schoolId, actor.schoolId));
  try {
    const [c] = await tx
      .insert(classes)
      .values({ schoolId: actor.schoolId, name: input.name, shortName: input.shortName, wing: input.wing ?? null, displayOrder: (top ?? 0) + 10 })
      .returning();
    await record(tx, actor, "class.created", `Added ${c.name}`, { entity: "class", entityId: c.id });
    return c;
  } catch (e) {
    friendlyDbError(e, { duplicate: `There is already a class called ${input.name}.` });
  }
}

export async function updateClass(tx: Tx, actor: AcademicActor, classId: string, raw: ClassInput) {
  const input = parse(classInput, raw);
  const [before] = await tx.select().from(classes).where(and(eq(classes.schoolId, actor.schoolId), eq(classes.id, classId)));
  if (!before) throw Errors.notFound("Class");
  try {
    await tx.update(classes).set({ name: input.name, shortName: input.shortName, wing: input.wing ?? null }).where(eq(classes.id, classId));
  } catch (e) {
    friendlyDbError(e, { duplicate: `There is already a class called ${input.name}.` });
  }
  await record(tx, actor, "class.updated", `Renamed ${before.name}${before.name !== input.name ? ` to ${input.name}` : ""}`, {
    entity: "class",
    entityId: classId,
    before: { name: before.name, shortName: before.shortName, wing: before.wing },
    after: input,
  });
}

/** Swap a class with its neighbour in the display order. */
export async function moveClass(tx: Tx, actor: AcademicActor, classId: string, direction: "up" | "down") {
  const list = await listClasses(tx, actor.schoolId);
  const i = list.findIndex((c) => c.id === classId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  // Re-space the whole list so equal orders can never get stuck.
  const order = list.map((c) => c.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (let k = 0; k < order.length; k++) await tx.update(classes).set({ displayOrder: (k + 1) * 10 }).where(eq(classes.id, order[k]));
}

export async function deleteClass(tx: Tx, actor: AcademicActor, classId: string) {
  const [c] = await tx.select().from(classes).where(and(eq(classes.schoolId, actor.schoolId), eq(classes.id, classId)));
  if (!c) throw Errors.notFound("Class");
  const [{ n }] = await tx.select({ n: count() }).from(sections).where(eq(sections.classId, classId));
  if (n > 0) throw Errors.conflict("CLASS_IN_USE", `${c.name} has sections in some session. Remove those first — past sessions keep their history.`);
  await tx.execute(sql`delete from subjects where class_id = ${classId}`);
  await tx.delete(classes).where(eq(classes.id, classId));
  await record(tx, actor, "class.deleted", `Removed ${c.name}`, { entity: "class", entityId: classId });
}

/* =============================================================== sections */

export type SectionRow = {
  id: string;
  name: string;
  room: string | null;
  capacity: number | null;
  students: number;
  classTeacher: { staffId: string; name: string; photoUrl: string | null; draft: boolean } | null;
};

/** Classes with their sections for one session: counts, class teachers, subject counts. */
export async function structureOverview(tx: Tx, schoolId: string, sessionId: string) {
  const [classList, sectionRows, counts, teachers, subjectCounts] = await Promise.all([
    listClasses(tx, schoolId),
    tx.select().from(sections).where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId))).orderBy(asc(sections.name)),
    tx
      .select({ sectionId: enrollments.sectionId, n: count() })
      .from(enrollments)
      .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
      .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, sessionId), heldInSection(enrollments, academicSessions.endDate)))
      .groupBy(enrollments.sectionId),
    tx
      .select({ sectionId: teacherAssignments.sectionId, staffId: staff.id, name: users.name, photoUrl: staff.photoUrl, status: teacherAssignments.status })
      .from(teacherAssignments)
      .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, sessionId), isNull(teacherAssignments.subjectId))),
    tx
      .select({ classId: subjects.classId, n: count() })
      .from(subjects)
      .where(and(eq(subjects.schoolId, schoolId), eq(subjects.sessionId, sessionId)))
      .groupBy(subjects.classId),
  ]);
  const countBy = new Map(counts.map((c) => [c.sectionId, c.n]));
  const teacherBy = new Map<string, SectionRow["classTeacher"]>();
  for (const t of teachers) {
    // An active class teacher wins over a draft copied by the rollover.
    if (!teacherBy.has(t.sectionId) || t.status === "active") teacherBy.set(t.sectionId, { staffId: t.staffId, name: t.name, photoUrl: t.photoUrl, draft: t.status === "draft" });
  }
  const subjBy = new Map(subjectCounts.map((s) => [s.classId, s.n]));
  return classList.map((c) => {
    const secs: SectionRow[] = sectionRows
      .filter((s) => s.classId === c.id)
      .map((s) => ({ id: s.id, name: s.name, room: s.room, capacity: s.capacity, students: countBy.get(s.id) ?? 0, classTeacher: teacherBy.get(s.id) ?? null }));
    return { ...c, sections: secs, students: secs.reduce((a, s) => a + s.students, 0), subjects: subjBy.get(c.id) ?? 0 };
  });
}

export type StructureClass = Awaited<ReturnType<typeof structureOverview>>[number];

const sectionInput = z.object({
  name: z.string().trim().toUpperCase().min(1, "Name the section, e.g. A.").max(12),
  room: z.string().trim().max(20).nullable().optional(),
  capacity: z.number().int().min(1).max(200).nullable().optional(),
});
export type SectionInput = z.input<typeof sectionInput>;

export async function createSections(tx: Tx, actor: AcademicActor, sessionId: string, classId: string, names: string[], extra: { room?: string | null; capacity?: number | null } = {}) {
  const session = await ensureWritable(tx, actor, sessionId);
  const [c] = await tx.select().from(classes).where(and(eq(classes.schoolId, actor.schoolId), eq(classes.id, classId)));
  if (!c) throw Errors.notFound("Class");
  const clean = [...new Set(names.map((n) => n.trim().toUpperCase()).filter(Boolean))];
  if (!clean.length) throw Errors.validation("Add at least one section name.");
  const existing = new Set(
    (await tx.select({ name: sections.name }).from(sections).where(and(eq(sections.sessionId, sessionId), eq(sections.classId, classId)))).map((s) => s.name),
  );
  const fresh = clean.filter((n) => !existing.has(n));
  if (!fresh.length) throw Errors.conflict("DUPLICATE", `${c.name} already has section${clean.length > 1 ? "s" : ""} ${clean.join(", ")}.`);
  const rows = await tx
    .insert(sections)
    .values(fresh.map((name) => ({ schoolId: actor.schoolId, sessionId, classId, name, room: extra.room ?? null, capacity: extra.capacity ?? null })))
    .returning();
  await record(tx, actor, "section.created", `Added ${fresh.map((n) => `${c.shortName}-${n}`).join(", ")} for ${session.name}`, {
    entity: "section",
    entityId: rows[0].id,
    closed: session.status === "closed",
  });
  return rows;
}

export async function updateSection(tx: Tx, actor: AcademicActor, sectionId: string, raw: SectionInput) {
  const input = parse(sectionInput, raw);
  const [before] = await tx.select().from(sections).where(and(eq(sections.schoolId, actor.schoolId), eq(sections.id, sectionId)));
  if (!before) throw Errors.notFound("Section");
  const session = await ensureWritable(tx, actor, before.sessionId);
  try {
    await tx.update(sections).set({ name: input.name, room: input.room ?? null, capacity: input.capacity ?? null }).where(eq(sections.id, sectionId));
  } catch (e) {
    friendlyDbError(e, { duplicate: `Section ${input.name} already exists in this class.` });
  }
  await record(tx, actor, "section.updated", `Updated section ${before.name}`, {
    entity: "section",
    entityId: sectionId,
    before: { name: before.name, room: before.room, capacity: before.capacity },
    after: input,
    closed: session.status === "closed",
  });
}

export async function deleteSection(tx: Tx, actor: AcademicActor, sectionId: string) {
  const [sec] = await tx.select().from(sections).where(and(eq(sections.schoolId, actor.schoolId), eq(sections.id, sectionId)));
  if (!sec) throw Errors.notFound("Section");
  const session = await ensureWritable(tx, actor, sec.sessionId);
  const [{ n }] = await tx.select({ n: count() }).from(enrollments).where(eq(enrollments.sectionId, sectionId));
  if (n > 0) throw Errors.conflict("SECTION_HAS_STUDENTS", `Section ${sec.name} has ${n} student record${n === 1 ? "" : "s"}. Move them to another section first.`);
  try {
    await tx.delete(teacherAssignments).where(eq(teacherAssignments.sectionId, sectionId));
    await tx.delete(sections).where(eq(sections.id, sectionId));
  } catch (e) {
    friendlyDbError(e, { inUse: `Section ${sec.name} is used by the timetable, attendance or exams, so it can't be removed.` });
  }
  await record(tx, actor, "section.deleted", `Removed section ${sec.name}`, { entity: "section", entityId: sectionId, closed: session.status === "closed" });
}

/* =============================================================== subjects */

const subjectInput = z.object({
  name: z.string().trim().min(2, "Name the subject.").max(40),
  code: z.string().trim().toUpperCase().max(10).nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour."),
  isOptional: z.boolean().optional(),
});
export type SubjectInput = z.input<typeof subjectInput>;

export async function listSubjects(tx: Tx, schoolId: string, sessionId: string) {
  return tx
    .select()
    .from(subjects)
    .where(and(eq(subjects.schoolId, schoolId), eq(subjects.sessionId, sessionId)))
    .orderBy(asc(subjects.displayOrder), asc(subjects.name));
}

export function presetsFor(wing: Wing | null) {
  return SUBJECT_PRESETS.filter((p) => !wing || p.wings.includes(wing));
}

export async function createSubjects(tx: Tx, actor: AcademicActor, sessionId: string, classId: string, raws: SubjectInput[]) {
  const session = await ensureWritable(tx, actor, sessionId);
  const [c] = await tx.select().from(classes).where(and(eq(classes.schoolId, actor.schoolId), eq(classes.id, classId)));
  if (!c) throw Errors.notFound("Class");
  const inputs = raws.map((r) => parse(subjectInput, r));
  const existing = await tx.select().from(subjects).where(and(eq(subjects.sessionId, sessionId), eq(subjects.classId, classId)));
  const taken = new Set(existing.map((s) => s.name.toLowerCase()));
  const fresh = inputs.filter((i, idx) => !taken.has(i.name.toLowerCase()) && inputs.findIndex((x) => x.name.toLowerCase() === i.name.toLowerCase()) === idx);
  if (!fresh.length) throw Errors.conflict("DUPLICATE", inputs.length === 1 ? `${c.name} already has ${inputs[0].name}.` : `${c.name} already has these subjects.`);
  const start = existing.reduce((m, s) => Math.max(m, s.displayOrder), -1) + 1;
  const rows = await tx
    .insert(subjects)
    .values(fresh.map((i, k) => ({ schoolId: actor.schoolId, sessionId, classId, name: i.name, code: i.code || null, color: i.color, isOptional: i.isOptional ?? false, displayOrder: start + k })))
    .returning();
  await record(tx, actor, "subject.created", `Added ${fresh.map((f) => f.name).join(", ")} to ${c.name} (${session.name})`, {
    entity: "subject",
    entityId: rows[0].id,
    closed: session.status === "closed",
  });
  return rows;
}

export async function updateSubject(tx: Tx, actor: AcademicActor, subjectId: string, raw: SubjectInput) {
  const input = parse(subjectInput, raw);
  const [before] = await tx.select().from(subjects).where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.id, subjectId)));
  if (!before) throw Errors.notFound("Subject");
  const session = await ensureWritable(tx, actor, before.sessionId);
  try {
    await tx.update(subjects).set({ name: input.name, code: input.code || null, color: input.color, isOptional: input.isOptional ?? false }).where(eq(subjects.id, subjectId));
  } catch (e) {
    friendlyDbError(e, { duplicate: `This class already has ${input.name}.` });
  }
  await record(tx, actor, "subject.updated", `Updated ${before.name}`, {
    entity: "subject",
    entityId: subjectId,
    before: { name: before.name, code: before.code, color: before.color, isOptional: before.isOptional },
    after: input,
    closed: session.status === "closed",
  });
}

export async function deleteSubject(tx: Tx, actor: AcademicActor, subjectId: string) {
  const [sub] = await tx.select().from(subjects).where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.id, subjectId)));
  if (!sub) throw Errors.notFound("Subject");
  const session = await ensureWritable(tx, actor, sub.sessionId);
  try {
    await tx.delete(teacherAssignments).where(eq(teacherAssignments.subjectId, subjectId));
    await tx.delete(subjects).where(eq(subjects.id, subjectId));
  } catch (e) {
    friendlyDbError(e, { inUse: `${sub.name} already has homework, tests or marks, so it can't be removed.` });
  }
  await record(tx, actor, "subject.deleted", `Removed ${sub.name}`, { entity: "subject", entityId: subjectId, closed: session.status === "closed" });
}

/** Copy one class's subjects to other classes (same session), skipping names they already have. */
export async function copySubjects(tx: Tx, actor: AcademicActor, sessionId: string, fromClassId: string, toClassIds: string[]) {
  const session = await ensureWritable(tx, actor, sessionId);
  const source = await tx.select().from(subjects).where(and(eq(subjects.sessionId, sessionId), eq(subjects.classId, fromClassId))).orderBy(asc(subjects.displayOrder));
  if (!source.length) throw Errors.validation("That class has no subjects to copy yet.");
  const targets = toClassIds.filter((id) => id !== fromClassId);
  if (!targets.length) return 0;
  const existing = await tx.select({ classId: subjects.classId, name: subjects.name, order: subjects.displayOrder }).from(subjects).where(and(eq(subjects.sessionId, sessionId), inArray(subjects.classId, targets)));
  let added = 0;
  for (const classId of targets) {
    const mine = existing.filter((e) => e.classId === classId);
    const have = new Set(mine.map((e) => e.name.toLowerCase()));
    let next = mine.reduce((m, e) => Math.max(m, e.order), -1) + 1;
    const rows = source.filter((s) => !have.has(s.name.toLowerCase())).map((s) => ({ schoolId: actor.schoolId, sessionId, classId, name: s.name, code: s.code, color: s.color, isOptional: s.isOptional, displayOrder: next++ }));
    if (rows.length) await tx.insert(subjects).values(rows);
    added += rows.length;
  }
  await record(tx, actor, "subject.copied", `Copied ${source.length} subjects to ${targets.length} class${targets.length === 1 ? "" : "es"} (${added} added)`, {
    entity: "subject",
    closed: session.status === "closed",
  });
  return added;
}
