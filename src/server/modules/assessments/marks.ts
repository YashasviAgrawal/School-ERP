import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { emit } from "@/server/core/events/emit";
import { getSettings } from "@/server/core/settings";
import { notify } from "@/server/core/notifications";
import { classes, sections, subjects } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { fmtDate } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { act, checkValue, fullName, rosterOn, sectionInfo, type MarksActor } from "./common";
import { assessments, exams, marks, type MarkFlag, type SheetStatus } from "./schema";

export type MarkEntry = { studentId: string; value: number | null; flag: MarkFlag | null };
export type SheetLock = "not_held" | "submitted_check" | "submitted" | "verified" | "published_edit" | "published" | "not_yours";
export const entriesInput = z
  .array(
    z.object({
      studentId: z.string().uuid(),
      value: z.number().nullable(),
      flag: z.enum(["AB", "EX"]).nullable(),
    }),
  )
  .max(300);

type Assessment = typeof assessments.$inferSelect;

async function load(tx: Tx, schoolId: string, id: string) {
  const [a] = await tx.select().from(assessments).where(and(eq(assessments.schoolId, schoolId), eq(assessments.id, id)));
  if (!a) throw Errors.notFound("Marks sheet");
  return a;
}

/** What this person may do with this sheet, given the school's settings. */
export async function rights(tx: Tx, actor: MarksActor, a: Assessment, today: string) {
  const settings = await getSettings(tx, actor.schoolId);
  const target = { sectionId: a.sectionId, subjectId: a.subjectId };
  const enter = actor.perms.can("marks.enter", target);
  const verifier =
    settings["marks.verifyBy"] === "exam_coordinator" ? actor.perms.sections("marks.verify") === "all" : actor.perms.can("marks.verify", { sectionId: a.sectionId });
  const publisher = a.kind === "test" && settings["marks.testResultsPublishedBy"] === "teacher" ? enter || actor.perms.has("marks.publish") : actor.perms.has("marks.publish");
  const ready: SheetStatus = settings["marks.verifyStep"] ? "verified" : "submitted";
  const held = a.date <= today;
  return {
    // other teachers of the class see marks once they're out (as on the report card), not drafts
    view:
      enter ||
      verifier ||
      actor.perms.has("marks.publish") ||
      actor.perms.has("marks.edit_published") ||
      (a.status === "published" && actor.perms.can("reportcards.view", { sectionId: a.sectionId })),
    edit: a.status === "open" && held && enter,
    editPublished: a.status === "published" && actor.perms.has("marks.edit_published"),
    submit: a.status === "open" && held && enter,
    verify: settings["marks.verifyStep"] && a.status === "submitted" && verifier,
    sendBack: (a.status === "submitted" || a.status === "verified") && (verifier || actor.perms.has("marks.publish")),
    /** exam papers are published together from the exam screen */
    publish: a.kind === "test" && a.status === ready && publisher,
    verifyStep: settings["marks.verifyStep"],
    ready,
    held,
  };
}

/** The marks screen: who is in the class that day, what's been entered and what can happen next. */
export async function marksSheet(tx: Tx, actor: MarksActor, id: string, today: string) {
  const a = await load(tx, actor.schoolId, id);
  const r = await rights(tx, actor, a, today);
  if (!r.view) throw Errors.forbidden("see these marks");
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  const [subject] = await tx.select({ id: subjects.id, name: subjects.name, color: subjects.color }).from(subjects).where(eq(subjects.id, a.subjectId));
  const [exam] = a.examId ? await tx.select({ id: exams.id, name: exams.name }).from(exams).where(eq(exams.id, a.examId)) : [];
  const roster = await rosterOn(tx, actor.schoolId, a.sectionId, a.date);
  const rows = await tx.select().from(marks).where(eq(marks.assessmentId, a.id));
  const byStudent = new Map(rows.map((m) => [m.studentId, m]));
  const people = await tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, [a.submittedBy, a.verifiedBy, a.publishedBy, a.createdBy].filter((x): x is string => !!x).concat("00000000-0000-0000-0000-000000000000")));
  const nameOf = (u: string | null) => people.find((p) => p.id === u)?.name ?? null;
  const students = roster.map((s) => {
    const m = byStudent.get(s.id);
    return { id: s.id, name: fullName(s), rollNumber: s.rollNumber, admissionNo: s.admissionNo, photoUrl: s.photoUrl, value: m?.value ?? null, flag: m?.flag ?? null };
  });
  const scored = students.filter((s) => s.value != null).map((s) => s.value!);
  let reason: string | null = null;
  // the same note as a code, so the teacher app can say it in the reader's language
  let reasonCode: SheetLock | null = null;
  const lock = (code: SheetLock, text: string) => ((reasonCode = code), (reason = text));
  if (!r.held) lock("not_held", `Marks can be entered from ${fmtDate(a.date, "dayMonth")}, the day of the ${a.kind === "test" ? "test" : "paper"}.`);
  else if (a.status === "submitted") lock(r.verifyStep ? "submitted_check" : "submitted", r.verifyStep ? "Submitted. Waiting for the check before results go out." : "Submitted. Waiting to be published.");
  else if (a.status === "verified") lock("verified", "Checked. Waiting to be published.");
  else if (a.status === "published") lock(r.editPublished ? "published_edit" : "published", r.editPublished ? "Results are out. Any change needs a reason and is recorded." : "Results are out.");
  else if (!r.edit) lock("not_yours", "Only the subject teacher enters these marks.");
  return {
    assessment: { ...a, sectionLabel: section.label, className: section.className, subject: subject!, exam: exam ?? null },
    students,
    rights: r,
    reason,
    reasonCode: reasonCode as SheetLock | null,
    returned: a.status === "open" && a.returnNote ? a.returnNote : null,
    people: { createdBy: nameOf(a.createdBy), submittedBy: nameOf(a.submittedBy), verifiedBy: nameOf(a.verifiedBy), publishedBy: nameOf(a.publishedBy) },
    counts: {
      total: students.length,
      entered: students.filter((s) => s.value != null || s.flag).length,
      absent: students.filter((s) => s.flag === "AB").length,
      exempt: students.filter((s) => s.flag === "EX").length,
    },
    stats: scored.length
      ? {
          average: Math.round((scored.reduce((x, y) => x + y, 0) / scored.length) * 10) / 10,
          highest: Math.max(...scored),
          lowest: Math.min(...scored),
          belowPassing: a.passingMarks != null ? students.filter((s) => s.flag === "AB" || (s.value != null && s.value < a.passingMarks!)).length : null,
        }
      : null,
  };
}
export type MarksSheet = Awaited<ReturnType<typeof marksSheet>>;

/**
 * Save some or all of a sheet. While it's open this is ordinary work (autosave, no audit
 * entry). After results are out, a change needs `marks.edit_published` and a reason,
 * and is audited with each student's old and new mark.
 */
export async function saveMarks(tx: Tx, actor: MarksActor, id: string, raw: MarkEntry[], today: string, opts: { reason?: string | null } = {}) {
  const entries = entriesInput.parse(raw);
  const a = await load(tx, actor.schoolId, id);
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  if (section.sessionStatus === "closed" && !actor.canEditClosed) throw Errors.sessionClosed();
  const r = await rights(tx, actor, a, today);
  const afterPublish = a.status === "published";
  if (afterPublish) {
    if (!r.editPublished) throw Errors.forbidden("change marks after results are published");
    if (!opts.reason || opts.reason.trim().length < 5) throw Errors.validation("Say why the marks are changing (at least a few words).");
  } else if (!r.edit) {
    if (!r.held) throw Errors.validation(`Marks can be entered from ${fmtDate(a.date, "dayMonth")}.`);
    if (a.status !== "open") throw Errors.conflict("NOT_OPEN", "These marks were submitted. Ask for them to be sent back to make changes.");
    throw Errors.forbidden(`enter marks for Class ${section.label} in this subject`);
  }
  const roster = await rosterOn(tx, actor.schoolId, a.sectionId, a.date);
  const inClass = new Map(roster.map((s) => [s.id, s]));
  const current = await tx.select().from(marks).where(eq(marks.assessmentId, a.id));
  const old = new Map(current.map((m) => [m.studentId, m]));
  const changes: string[] = [];
  const changed: string[] = [];
  for (const e of entries) {
    const s = inClass.get(e.studentId);
    if (!s) throw Errors.validation("One of the students isn't in this class on the day of the test.");
    const who = fullName(s);
    if (e.value != null && e.flag) throw Errors.validation(`${who}: enter marks or AB/EX, not both.`);
    if (e.value != null) checkValue(e.value, a.maxMarks, who);
    const prev = old.get(e.studentId);
    const before = prev ? (prev.flag ?? fmtMarks(prev.value)) : "–";
    const after = e.flag ?? (e.value != null ? fmtMarks(e.value) : "–");
    if (before === after) continue;
    if (e.value == null && !e.flag) await tx.delete(marks).where(and(eq(marks.assessmentId, a.id), eq(marks.studentId, e.studentId)));
    else
      await tx
        .insert(marks)
        .values({ schoolId: actor.schoolId, assessmentId: a.id, studentId: e.studentId, value: e.value, flag: e.flag, enteredBy: actor.userId })
        .onConflictDoUpdate({ target: [marks.assessmentId, marks.studentId], set: { value: e.value, flag: e.flag, enteredBy: actor.userId, updatedAt: new Date() } });
    changes.push(`${who} ${before} → ${after}`);
    changed.push(e.studentId);
  }
  if (afterPublish && changes.length) {
    await act(tx, actor, "marks.changed_after_publish", `${a.title} · Class ${section.label}: ${changes.join(", ")}`, "assessment", a.id, { reason: opts.reason!.trim(), after: { changes } });
    // only the families concerned hear about it
    await emit(tx, actor.schoolId, "ResultsPublished", { examId: a.examId ?? undefined, assessmentIds: [a.id], sectionIds: [a.sectionId], corrected: { studentIds: changed } });
  }
  return { saved: changed.length };
}

/** Doc: "Saves as a draft; submits when every student has a value." */
export async function submitSheet(tx: Tx, actor: MarksActor, id: string, today: string) {
  const a = await load(tx, actor.schoolId, id);
  const r = await rights(tx, actor, a, today);
  if (!r.submit) {
    if (a.status !== "open") throw Errors.conflict("NOT_OPEN", "These marks are already submitted.");
    if (!r.held) throw Errors.validation(`Marks can be entered from ${fmtDate(a.date, "dayMonth")}.`);
    throw Errors.forbidden("submit these marks");
  }
  const roster = await rosterOn(tx, actor.schoolId, a.sectionId, a.date);
  const done = new Set((await tx.select({ studentId: marks.studentId }).from(marks).where(eq(marks.assessmentId, a.id))).map((m) => m.studentId));
  const missing = roster.filter((s) => !done.has(s.id));
  if (missing.length)
    throw Errors.validation(
      `${missing.length} ${missing.length === 1 ? "student has" : "students have"} no marks yet: ${missing
        .slice(0, 5)
        .map(fullName)
        .join(", ")}${missing.length > 5 ? "…" : ""}. Enter marks, or AB / EX.`,
    );
  await tx.update(assessments).set({ status: "submitted", submittedBy: actor.userId, submittedAt: new Date(), returnNote: null }).where(eq(assessments.id, a.id));
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  await act(tx, actor, "marks.submitted", `Submitted ${a.title} marks for Class ${section.label} (${roster.length} students)`, "assessment", a.id);
  return { status: "submitted" as const, next: r.verifyStep ? "verify" : a.kind === "test" ? "publish" : "exam" };
}

/** Doc: "Optional check by the class teacher or exam coordinator (school setting)." */
export async function verifySheet(tx: Tx, actor: MarksActor, id: string, today: string) {
  const a = await load(tx, actor.schoolId, id);
  const r = await rights(tx, actor, a, today);
  if (!r.verifyStep) throw Errors.conflict("NO_CHECK_STEP", "This school publishes without a check step.");
  if (!r.verify) throw a.status !== "submitted" ? Errors.conflict("NOT_SUBMITTED", "Only submitted marks can be checked.") : Errors.forbidden("check these marks");
  await tx.update(assessments).set({ status: "verified", verifiedBy: actor.userId, verifiedAt: new Date() }).where(eq(assessments.id, a.id));
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  await act(tx, actor, "marks.verified", `Checked ${a.title} marks for Class ${section.label}`, "assessment", a.id);
}

/** A checker or the office returns a sheet to the teacher with a note. */
export async function sendBack(tx: Tx, actor: MarksActor, id: string, note: string, today: string) {
  const a = await load(tx, actor.schoolId, id);
  const r = await rights(tx, actor, a, today);
  if (!r.sendBack) throw Errors.forbidden("send these marks back");
  const text = note.trim();
  if (text.length < 3) throw Errors.validation("Tell the teacher what to fix.");
  await tx.update(assessments).set({ status: "open", returnNote: text.slice(0, 300), verifiedBy: null, verifiedAt: null }).where(eq(assessments.id, a.id));
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  await act(tx, actor, "marks.sent_back", `Sent ${a.title} marks for Class ${section.label} back: ${text}`, "assessment", a.id);
  if (a.submittedBy && a.submittedBy !== actor.userId)
    await notify(tx, actor.schoolId, [{ userId: a.submittedBy }], {
      audience: "teacher",
      type: "marks.sent_back",
      title: `${a.title} · ${section.label}: marks sent back`,
      body: text,
      link: `/teacher/marks/${a.id}`,
      tone: "warning",
    });
}

/** Publish test results (exam papers are published from the exam, a section at a time). */
export async function publishTest(tx: Tx, actor: MarksActor, id: string, today: string) {
  const a = await load(tx, actor.schoolId, id);
  if (a.kind !== "test") throw Errors.validation("Exam results are published together from the exam screen.");
  const r = await rights(tx, actor, a, today);
  if (!r.publish) {
    if (a.status === "published") throw Errors.conflict("PUBLISHED", "These results are already out.");
    if (a.status !== r.ready) throw Errors.conflict("NOT_READY", r.verifyStep ? "Results go out after the marks are checked." : "Submit the marks first.");
    throw Errors.forbidden("publish these results");
  }
  await tx.update(assessments).set({ status: "published", publishedBy: actor.userId, publishedAt: new Date() }).where(eq(assessments.id, a.id));
  const section = await sectionInfo(tx, actor.schoolId, a.sectionId);
  await emit(tx, actor.schoolId, "ResultsPublished", { assessmentIds: [a.id], sectionIds: [a.sectionId] });
  await act(tx, actor, "marks.published", `Published ${a.title} results for Class ${section.label}`, "assessment", a.id);
  return { published: true };
}

/* --------------------------------------------------------- exam results */

/** Which sections of an exam are ready to publish, and what each is still waiting for. */
export async function publishReadiness(tx: Tx, schoolId: string, examId: string) {
  const [e] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!e) throw Errors.notFound("Exam");
  const settings = await getSettings(tx, schoolId);
  const ready: SheetStatus = settings["marks.verifyStep"] ? "verified" : "submitted";
  const rows = await tx
    .select({ id: assessments.id, sectionId: assessments.sectionId, status: assessments.status, subject: subjects.name, section: sections.name, short: classes.shortName, order: classes.displayOrder })
    .from(assessments)
    .innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .innerJoin(sections, eq(sections.id, assessments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(assessments.schoolId, schoolId), eq(assessments.examId, e.id)))
    .orderBy(asc(classes.displayOrder), asc(sections.name), asc(subjects.displayOrder));
  const bySection = new Map<string, { sectionId: string; label: string; sheets: typeof rows }>();
  for (const r of rows) {
    const s = bySection.get(r.sectionId) ?? { sectionId: r.sectionId, label: `${r.short}-${r.section}`, sheets: [] };
    s.sheets.push(r);
    bySection.set(r.sectionId, s);
  }
  const list = [...bySection.values()].map((s) => {
    const published = s.sheets.every((x) => x.status === "published");
    const waiting = s.sheets.filter((x) => x.status !== "published" && x.status !== ready && !(ready === "submitted" && x.status === "verified"));
    return {
      sectionId: s.sectionId,
      label: s.label,
      papers: s.sheets.length,
      published,
      ready: !published && waiting.length === 0,
      waiting: waiting.map((x) => `${x.subject} (${x.status === "open" ? "not submitted" : "not checked"})`),
      ids: s.sheets.map((x) => x.id),
    };
  });
  return { exam: e, sections: list, verifyStep: settings["marks.verifyStep"] };
}

/**
 * Doc: "The admin publishes; parents are notified and see the marks and the report card."
 * A section goes out only when every one of its papers is ready, so a report card is
 * never half-filled.
 */
export async function publishExamResults(tx: Tx, actor: MarksActor, examId: string, sectionIds?: string[]) {
  if (!actor.perms.has("marks.publish")) throw Errors.forbidden("publish results");
  const r = await publishReadiness(tx, actor.schoolId, examId);
  const wanted = r.sections.filter((s) => s.ready && (!sectionIds || sectionIds.includes(s.sectionId)));
  if (!wanted.length) throw Errors.conflict("NOT_READY", "No class is ready yet: every paper of a class must be submitted" + (r.verifyStep ? " and checked" : "") + " first.");
  const ids = wanted.flatMap((s) => s.ids);
  await tx.update(assessments).set({ status: "published", publishedBy: actor.userId, publishedAt: new Date() }).where(inArray(assessments.id, ids));
  const allOut = r.sections.every((s) => s.published || wanted.includes(s));
  await tx
    .update(exams)
    .set({ resultsPublishedAt: r.exam.resultsPublishedAt ?? new Date(), status: allOut ? "results_out" : r.exam.status })
    .where(eq(exams.id, r.exam.id));
  await emit(tx, actor.schoolId, "ResultsPublished", { examId: r.exam.id, assessmentIds: ids, sectionIds: wanted.map((s) => s.sectionId) });
  await act(tx, actor, "exams.results_published", `Published ${r.exam.name} results for ${wanted.map((s) => s.label).join(", ")}`, "exam", r.exam.id, {
    after: { sections: wanted.map((s) => s.label), papers: ids.length },
  });
  return { sections: wanted.map((s) => s.label), papers: ids.length, remaining: r.sections.filter((s) => !s.published && !wanted.includes(s)).map((s) => s.label) };
}
