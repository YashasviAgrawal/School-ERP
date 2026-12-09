import { and, eq, max as maxOf } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { emit } from "@/server/core/events/emit";
import { addDays, fmtDate } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { act, sectionInfo, subjectOf, type MarksActor } from "./common";
import { assessments, marks } from "./schema";

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const score = z.coerce.number().positive("Maximum marks must be more than 0.").max(1000, "Maximum marks can be at most 1000.");

export const testInput = z.object({
  sectionId: z.string().uuid("Pick a class."),
  subjectId: z.string().uuid("Pick a subject."),
  title: z.string().trim().min(2, "Name the test, like “Unit Test 1”.").max(60),
  date: iso,
  maxMarks: score,
  passingMarks: z.coerce.number().min(0).nullish(),
  syllabus: z.string().trim().max(500, "Keep the syllabus note under 500 characters.").nullish(),
});
export type TestInput = z.input<typeof testInput>;

/** Tests can be recorded up to 60 days after they were held. */
const BACK_DAYS = 60;

async function checkTest(tx: Tx, actor: MarksActor, input: z.output<typeof testInput>, today: string) {
  const section = await sectionInfo(tx, actor.schoolId, input.sectionId);
  if (section.sessionStatus === "closed" && !actor.canEditClosed) throw Errors.sessionClosed();
  if (!actor.perms.can("tests.create", { sectionId: section.id, subjectId: input.subjectId })) throw Errors.forbidden(`create tests for Class ${section.label} in this subject`);
  const subject = await subjectOf(tx, actor.schoolId, input.subjectId, section);
  if (input.date < section.sessionStart || input.date > section.sessionEnd) throw Errors.validation("Pick a date inside this academic session.");
  if (input.date < addDays(today, -BACK_DAYS)) throw Errors.validation(`A test can be recorded up to ${BACK_DAYS} days after it was held.`);
  if (input.passingMarks != null && input.passingMarks > input.maxMarks) throw Errors.validation("Passing marks can't be more than the maximum.");
  return { section, subject };
}

/** Doc: "A class-level assessment a teacher creates for their own subject and section." */
export async function createTest(tx: Tx, actor: MarksActor, raw: TestInput, today: string) {
  const input = parseInput(testInput, raw);
  const { section, subject } = await checkTest(tx, actor, input, today);
  const [row] = await tx
    .insert(assessments)
    .values({
      schoolId: actor.schoolId,
      sessionId: section.sessionId,
      kind: "test",
      sectionId: section.id,
      subjectId: subject.id,
      title: input.title,
      date: input.date,
      maxMarks: input.maxMarks,
      passingMarks: input.passingMarks ?? null,
      syllabus: input.syllabus || null,
      createdBy: actor.userId,
    })
    .returning({ id: assessments.id });
  await emit(tx, actor.schoolId, "TestScheduled", { assessmentId: row.id, sectionId: section.id, date: input.date, title: `${subject.name}: ${input.title}` });
  await act(tx, actor, "tests.created", `${input.title} (${subject.name}) for Class ${section.label} on ${fmtDate(input.date, "dayMonth")}, out of ${fmtMarks(input.maxMarks)}`, "assessment", row.id, {
    after: { title: input.title, date: input.date, maxMarks: input.maxMarks },
  });
  return { id: row.id };
}

async function ownTest(tx: Tx, actor: MarksActor, id: string) {
  const [a] = await tx.select().from(assessments).where(and(eq(assessments.schoolId, actor.schoolId), eq(assessments.id, id)));
  if (!a || a.kind !== "test") throw Errors.notFound("Test");
  if (a.status === "published") throw Errors.conflict("PUBLISHED", "Results for this test are already out, so it can't be changed. Marks can still be corrected by the office.");
  return a;
}

export async function updateTest(tx: Tx, actor: MarksActor, id: string, raw: TestInput, today: string) {
  const before = await ownTest(tx, actor, id);
  const input = parseInput(testInput, raw);
  if (input.sectionId !== before.sectionId || input.subjectId !== before.subjectId) throw Errors.validation("A test can't move to another class or subject. Delete it and create a new one.");
  const { section, subject } = await checkTest(tx, actor, input, today);
  const [{ top }] = await tx.select({ top: maxOf(marks.value) }).from(marks).where(eq(marks.assessmentId, id));
  if (top != null && Number(top) > input.maxMarks) throw Errors.validation(`Someone already has ${fmtMarks(Number(top))}, which is more than ${fmtMarks(input.maxMarks)}.`);
  await tx
    .update(assessments)
    .set({ title: input.title, date: input.date, maxMarks: input.maxMarks, passingMarks: input.passingMarks ?? null, syllabus: input.syllabus || null })
    .where(eq(assessments.id, id));
  if (before.date !== input.date || before.title !== input.title)
    await emit(tx, actor.schoolId, "TestScheduled", { assessmentId: id, sectionId: section.id, date: input.date, title: `${subject.name}: ${input.title}` });
  await act(tx, actor, "tests.updated", `Changed ${input.title} (${subject.name}) for Class ${section.label}`, "assessment", id, {
    before: { title: before.title, date: before.date, maxMarks: before.maxMarks, passingMarks: before.passingMarks },
    after: { title: input.title, date: input.date, maxMarks: input.maxMarks, passingMarks: input.passingMarks ?? null },
  });
  return { id };
}

/** Removes the test and any marks entered for it (the audit log keeps the record). */
export async function deleteTest(tx: Tx, actor: MarksActor, id: string) {
  const a = await ownTest(tx, actor, id);
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  if (section.sessionStatus === "closed" && !actor.canEditClosed) throw Errors.sessionClosed();
  if (!actor.perms.can("tests.create", { sectionId: a.sectionId, subjectId: a.subjectId })) throw Errors.forbidden("delete this test");
  const entered = await tx.select({ id: marks.id }).from(marks).where(eq(marks.assessmentId, id));
  await tx.delete(assessments).where(eq(assessments.id, id));
  await emit(tx, actor.schoolId, "TestCancelled", { assessmentId: id });
  await act(tx, actor, "tests.deleted", `Deleted ${a.title} for Class ${section.label} (${fmtDate(a.date, "dayMonth")})${entered.length ? `, with ${entered.length} marks` : ""}`, "assessment", id, {
    before: { title: a.title, date: a.date, marks: entered.length },
  });
}
