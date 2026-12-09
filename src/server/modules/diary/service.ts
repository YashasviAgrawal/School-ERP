import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { audit } from "@/server/core/audit";
import { emit } from "@/server/core/events/emit";
import { saveFile, signedFileUrl } from "@/server/core/files";
import { files } from "@/server/core/files/schema";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { classes, enrollments, sections, subjects } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { addDays, fmtDate } from "@/lib/dates";
import { sectionBasics } from "@/server/modules/timetable/service";
import { diaryAttachments, diaryEntries, diarySeen, DIARY_TYPES, type DiaryType } from "./schema";

export { DIARY_TYPES, type DiaryType };
export const TYPE_LABEL: Record<DiaryType, string> = { homework: "Homework", classwork: "Classwork", note: "Note" };

export type DiaryActor = {
  schoolId: string;
  userId: string;
  name: string;
  ip?: string | null;
  perms: PermissionSet;
  timeZone: string;
  surface: "teacher" | "admin";
};

export type Upload = { name: string; type: string; data: Buffer };

const MAX_FILES = 5;
const BACK_DAYS = 7;
const AHEAD_DAYS = 14;

export const entryInput = z.object({
  sectionId: z.string().uuid("Pick a class."),
  subjectId: z.string().uuid().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  type: z.enum(DIARY_TYPES),
  body: z.string().trim().min(2, "Write what the class should know.").max(2000, "Keep it under 2,000 characters."),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});
export type EntryInput = z.input<typeof entryInput>;

async function act(tx: Tx, actor: DiaryActor, action: string, summary: string, entityId: string, extra: { before?: unknown; after?: unknown } = {}) {
  await audit(tx, { schoolId: actor.schoolId, actorId: actor.userId, actorName: actor.name, surface: actor.surface, action, entity: "diary_entry", entityId, summary, ip: actor.ip, ...extra });
}

/** Checks shared by posting and editing; returns what the summary line needs. */
async function check(tx: Tx, actor: DiaryActor, input: z.output<typeof entryInput>, today: string) {
  const section = await sectionBasics(tx, actor.schoolId, input.sectionId);
  if (section.sessionStatus === "closed") throw Errors.sessionClosed();
  if (input.subjectId) {
    if (!actor.perms.can("diary.post", { sectionId: section.id, subjectId: input.subjectId })) throw Errors.forbidden(`post in the diary of Class ${section.label} for this subject`);
  } else if (!actor.perms.can("diary.post", { sectionId: section.id })) {
    throw Errors.forbidden(`post a general note to Class ${section.label} (only its class teacher can)`);
  }
  let subjectName: string | null = null;
  if (input.subjectId) {
    const [s] = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.id, input.subjectId), eq(subjects.classId, section.classId), eq(subjects.sessionId, section.sessionId)));
    if (!s) throw Errors.validation(`That subject isn't taught in Class ${section.label}.`);
    subjectName = s.name;
  }
  if (input.date < addDays(today, -BACK_DAYS)) throw Errors.validation(`The diary can be filled for the last ${BACK_DAYS} days at most.`);
  if (input.date > addDays(today, AHEAD_DAYS)) throw Errors.validation(`Post at most ${AHEAD_DAYS} days ahead.`);
  const dueDate = input.type === "homework" ? (input.dueDate ?? null) : null;
  if (dueDate && dueDate < input.date) throw Errors.validation("The due date can't be before the day it's set.");
  return { section, subjectName, dueDate };
}

async function attach(tx: Tx, actor: DiaryActor, entryId: string, uploads: Upload[], start = 0) {
  for (const [i, f] of uploads.entries()) {
    if (!/^image\/|^application\/pdf$/.test(f.type)) throw Errors.validation(`“${f.name}” isn't a photo or PDF.`);
    const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: f.name, mimeType: f.type, data: f.data }).catch((e: Error) => {
      throw Errors.validation(`“${f.name}”: ${e.message}`);
    });
    await tx.insert(diaryAttachments).values({ schoolId: actor.schoolId, entryId, fileId: saved.id, position: start + i });
  }
}

export async function postEntry(tx: Tx, actor: DiaryActor, raw: EntryInput, uploads: Upload[], today: string) {
  const input = parseInput(entryInput, raw);
  if (uploads.length > MAX_FILES) throw Errors.validation(`Attach at most ${MAX_FILES} files.`);
  const { section, subjectName, dueDate } = await check(tx, actor, input, today);
  const [row] = await tx
    .insert(diaryEntries)
    .values({ schoolId: actor.schoolId, sessionId: section.sessionId, sectionId: section.id, subjectId: input.subjectId, date: input.date, type: input.type, body: input.body, dueDate, postedBy: actor.userId })
    .returning({ id: diaryEntries.id });
  await attach(tx, actor, row.id, uploads);
  await emit(tx, actor.schoolId, "DiaryPosted", { entryId: row.id, sectionId: section.id, date: input.date });
  await act(tx, actor, "diary.posted", `${TYPE_LABEL[input.type]} for Class ${section.label}${subjectName ? ` · ${subjectName}` : ""} on ${fmtDate(input.date, "dayMonth")}`, row.id, {
    after: { type: input.type, body: input.body, dueDate, files: uploads.length },
  });
  return { id: row.id };
}

async function ownEntry(tx: Tx, actor: DiaryActor, id: string, opts: { moderate?: boolean } = {}) {
  const [e] = await tx.select().from(diaryEntries).where(and(eq(diaryEntries.schoolId, actor.schoolId), eq(diaryEntries.id, id), isNull(diaryEntries.deletedAt)));
  if (!e) throw Errors.notFound("Diary entry");
  const mine = e.postedBy === actor.userId;
  if (!mine && !(opts.moderate && actor.perms.has("diary.monitor"))) throw Errors.forbidden("change someone else's diary entry");
  return e;
}

export async function updateEntry(tx: Tx, actor: DiaryActor, id: string, raw: EntryInput & { keepFileIds?: string[] }, uploads: Upload[], today: string) {
  const before = await ownEntry(tx, actor, id);
  const input = parseInput(entryInput, raw);
  if (input.sectionId !== before.sectionId) throw Errors.validation("An entry can't move to another class. Delete it and post again.");
  const { section, subjectName, dueDate } = await check(tx, actor, input, today);
  const current = await tx.select().from(diaryAttachments).where(eq(diaryAttachments.entryId, id)).orderBy(asc(diaryAttachments.position));
  const keep = new Set(raw.keepFileIds ?? current.map((a) => a.fileId));
  const drop = current.filter((a) => !keep.has(a.fileId));
  if (current.length - drop.length + uploads.length > MAX_FILES) throw Errors.validation(`Attach at most ${MAX_FILES} files.`);
  if (drop.length) await tx.delete(diaryAttachments).where(inArray(diaryAttachments.id, drop.map((a) => a.id)));
  await attach(tx, actor, id, uploads, (current.at(-1)?.position ?? -1) + 1);
  await tx.update(diaryEntries).set({ subjectId: input.subjectId, date: input.date, type: input.type, body: input.body, dueDate, editedAt: new Date() }).where(eq(diaryEntries.id, id));
  await act(tx, actor, "diary.edited", `Edited ${TYPE_LABEL[input.type].toLowerCase()} for Class ${section.label}${subjectName ? ` · ${subjectName}` : ""}`, id, {
    before: { type: before.type, body: before.body, date: before.date, dueDate: before.dueDate },
    after: { type: input.type, body: input.body, date: input.date, dueDate, removedFiles: drop.length, addedFiles: uploads.length },
  });
  return { id };
}

export async function deleteEntry(tx: Tx, actor: DiaryActor, id: string) {
  const e = await ownEntry(tx, actor, id, { moderate: actor.surface === "admin" });
  await tx.update(diaryEntries).set({ deletedAt: new Date() }).where(eq(diaryEntries.id, id));
  const section = await sectionBasics(tx, actor.schoolId, e.sectionId);
  await act(tx, actor, "diary.deleted", `Deleted ${TYPE_LABEL[e.type].toLowerCase()} for Class ${section.label} (${fmtDate(e.date, "dayMonth")})`, id, { before: { type: e.type, body: e.body } });
}

/* ------------------------------------------------------------ read models */

export type DiaryEntry = {
  id: string;
  sectionId: string;
  sectionLabel: string;
  subject: { id: string; name: string; color: string } | null;
  date: string;
  type: DiaryType;
  body: string;
  dueDate: string | null;
  postedBy: { id: string | null; name: string };
  createdAt: Date;
  editedAt: Date | null;
  files: { id: string; name: string; mimeType: string; size: number; url: string; isImage: boolean }[];
  seen: number;
  seenByMe?: boolean;
};

async function entries(tx: Tx, schoolId: string, where: SQL | undefined, opts: { limit?: number; seenFor?: string } = {}): Promise<DiaryEntry[]> {
  const poster = alias(users, "poster");
  let q = tx
    .select({
      id: diaryEntries.id,
      sectionId: diaryEntries.sectionId,
      sectionName: sections.name,
      short: classes.shortName,
      subjectId: subjects.id,
      subjectName: subjects.name,
      subjectColor: subjects.color,
      subjectOrder: subjects.displayOrder,
      date: diaryEntries.date,
      type: diaryEntries.type,
      body: diaryEntries.body,
      dueDate: diaryEntries.dueDate,
      postedById: diaryEntries.postedBy,
      postedByName: poster.name,
      createdAt: diaryEntries.createdAt,
      editedAt: diaryEntries.editedAt,
    })
    .from(diaryEntries)
    .innerJoin(sections, eq(sections.id, diaryEntries.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(subjects, eq(subjects.id, diaryEntries.subjectId))
    .leftJoin(poster, eq(poster.id, diaryEntries.postedBy))
    .where(and(eq(diaryEntries.schoolId, schoolId), isNull(diaryEntries.deletedAt), where))
    .orderBy(desc(diaryEntries.date), sql`${subjects.displayOrder} NULLS FIRST`, asc(subjects.name), asc(diaryEntries.createdAt))
    .$dynamic();
  if (opts.limit) q = q.limit(opts.limit);
  const rows = await q;
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [att, seen, mine] = await Promise.all([
    tx
      .select({ entryId: diaryAttachments.entryId, id: files.id, name: files.name, mimeType: files.mimeType, size: files.sizeBytes, key: files.storageKey })
      .from(diaryAttachments)
      .innerJoin(files, eq(files.id, diaryAttachments.fileId))
      .where(inArray(diaryAttachments.entryId, ids))
      .orderBy(asc(diaryAttachments.position)),
    tx
      .select({ entryId: diarySeen.entryId, n: sql<number>`count(*)::int` })
      .from(diarySeen)
      .where(inArray(diarySeen.entryId, ids))
      .groupBy(diarySeen.entryId),
    opts.seenFor ? tx.select({ entryId: diarySeen.entryId }).from(diarySeen).where(and(inArray(diarySeen.entryId, ids), eq(diarySeen.studentId, opts.seenFor))) : [],
  ]);
  const seenBy = new Map(seen.map((s) => [s.entryId, s.n]));
  const mineSet = new Set(mine.map((m) => m.entryId));
  return rows.map((r) => ({
    id: r.id,
    sectionId: r.sectionId,
    sectionLabel: `${r.short}-${r.sectionName}`,
    subject: r.subjectId ? { id: r.subjectId, name: r.subjectName!, color: r.subjectColor! } : null,
    date: r.date,
    type: r.type,
    body: r.body,
    dueDate: r.dueDate,
    postedBy: { id: r.postedById, name: r.postedByName ?? "Former staff" },
    createdAt: r.createdAt,
    editedAt: r.editedAt,
    files: att
      .filter((a) => a.entryId === r.id)
      .map((a) => ({ id: a.id, name: a.name, mimeType: a.mimeType, size: a.size, url: signedFileUrl(a.key, 3600), isImage: a.mimeType.startsWith("image/") })),
    seen: seenBy.get(r.id) ?? 0,
    ...(opts.seenFor ? { seenByMe: mineSet.has(r.id) } : {}),
  }));
}

export async function getEntry(tx: Tx, schoolId: string, id: string) {
  const [e] = await entries(tx, schoolId, eq(diaryEntries.id, id));
  return e ?? null;
}

/** A section's diary for one day, in subject order (general notes first). */
export async function sectionDiary(tx: Tx, schoolId: string, sectionId: string, date: string, seenFor?: string) {
  return entries(tx, schoolId, and(eq(diaryEntries.sectionId, sectionId), eq(diaryEntries.date, date)), { seenFor });
}

/** Homework in a section that is due on a given day (set on an earlier day). */
export async function dueOn(tx: Tx, schoolId: string, sectionId: string, date: string, seenFor?: string) {
  return entries(tx, schoolId, and(eq(diaryEntries.sectionId, sectionId), eq(diaryEntries.dueDate, date), sql`${diaryEntries.date} < ${date}`), { seenFor });
}

/** The days around `date` that have something in the diary (for the date strip's dots). */
export async function diaryDays(tx: Tx, schoolId: string, sectionId: string, from: string, to: string) {
  const rows = await tx
    .select({ date: diaryEntries.date, n: sql<number>`count(*)::int` })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.schoolId, schoolId), eq(diaryEntries.sectionId, sectionId), isNull(diaryEntries.deletedAt), gte(diaryEntries.date, from), lte(diaryEntries.date, to)))
    .groupBy(diaryEntries.date);
  return new Map(rows.map((r) => [r.date, r.n]));
}

/** The latest day from..to on which this section's diary has anything (a past year opens there). */
export async function lastDiaryDay(tx: Tx, schoolId: string, sectionId: string, from: string, to: string) {
  const [row] = await tx
    .select({ date: sql<string | null>`max(${diaryEntries.date})` })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.schoolId, schoolId), eq(diaryEntries.sectionId, sectionId), isNull(diaryEntries.deletedAt), gte(diaryEntries.date, from), lte(diaryEntries.date, to)));
  return row?.date ?? null;
}

/** What a teacher has posted recently, newest first. */
export async function myEntries(tx: Tx, schoolId: string, userId: string, opts: { from: string; sectionId?: string }) {
  return entries(
    tx,
    schoolId,
    and(eq(diaryEntries.postedBy, userId), gte(diaryEntries.date, opts.from), opts.sectionId ? eq(diaryEntries.sectionId, opts.sectionId) : undefined),
    { limit: 200 },
  );
}

/** How many students' families are in a section (for "Seen by 12 of 34"). */
export async function familiesIn(tx: Tx, schoolId: string, sectionIds: string[], date: string) {
  if (!sectionIds.length) return new Map<string, number>();
  const rows = await tx
    .select({ sectionId: enrollments.sectionId, n: sql<number>`count(*)::int` })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        inArray(enrollments.sectionId, sectionIds),
        lte(enrollments.fromDate, date),
        or(isNull(enrollments.toDate), gte(enrollments.toDate, date)),
      ),
    )
    .groupBy(enrollments.sectionId);
  return new Map(rows.map((r) => [r.sectionId, r.n]));
}

/** A parent's "Seen" on the day's entries for one child. Entries must be in the child's class. */
export async function markSeen(tx: Tx, schoolId: string, userId: string, child: { id: string; sectionId: string | null }, entryIds: string[]) {
  if (!child.sectionId || !entryIds.length) return { marked: 0 };
  const ok = await tx
    .select({ id: diaryEntries.id })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.schoolId, schoolId), eq(diaryEntries.sectionId, child.sectionId), inArray(diaryEntries.id, entryIds), isNull(diaryEntries.deletedAt)));
  if (!ok.length) return { marked: 0 };
  const rows = await tx
    .insert(diarySeen)
    .values(ok.map((e) => ({ schoolId, entryId: e.id, studentId: child.id, userId })))
    .onConflictDoNothing()
    .returning({ id: diarySeen.id });
  return { marked: rows.length };
}

/** The office's view of a day: every section, what was posted and by whom. */
export async function monitorDay(tx: Tx, schoolId: string, sessionId: string, date: string) {
  const secs = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const list = await entries(tx, schoolId, and(eq(diaryEntries.sessionId, sessionId), eq(diaryEntries.date, date)));
  return secs.map((s) => {
    const mine = list.filter((e) => e.sectionId === s.id);
    return {
      id: s.id,
      label: `${s.short}-${s.name}`,
      entries: mine,
      counts: { homework: mine.filter((e) => e.type === "homework").length, classwork: mine.filter((e) => e.type === "classwork").length, note: mine.filter((e) => e.type === "note").length },
    };
  });
}

/** Families of students in these sections on `date`, for notifications. */
export async function familiesOfSections(tx: Tx, schoolId: string, sectionIds: string[], date: string) {
  if (!sectionIds.length) return [];
  return tx
    .select({ userId: guardianLinks.userId, studentId: students.id, firstName: students.firstName, sectionId: enrollments.sectionId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, students.id), eq(guardianLinks.active, true)))
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        inArray(enrollments.sectionId, sectionIds),
        lte(enrollments.fromDate, date),
        or(isNull(enrollments.toDate), gte(enrollments.toDate, date)),
        isNull(students.deletedAt),
      ),
    );
}

/** "2 homework, 1 note · Maths, English" */
export function summarize(list: { type: DiaryType; subject: { name: string } | null }[]) {
  const n = (t: DiaryType) => list.filter((e) => e.type === t).length;
  const parts = [n("homework") && `${n("homework")} homework`, n("classwork") && `${n("classwork")} classwork`, n("note") && `${n("note")} note${n("note") > 1 ? "s" : ""}`].filter(Boolean);
  const subs = [...new Set(list.map((e) => e.subject?.name).filter(Boolean))];
  return `${parts.join(", ")}${subs.length ? ` · ${subs.slice(0, 4).join(", ")}${subs.length > 4 ? "…" : ""}` : ""}`;
}

/**
 * Today's lessons with nothing in the diary yet — the teacher's "still to post" list.
 * One item per class and subject, however many periods it had.
 */
export async function diaryGaps<T extends { sectionId: string; subjectId: string }>(tx: Tx, schoolId: string, lessons: T[], date: string): Promise<T[]> {
  if (!lessons.length) return [];
  const done = await tx
    .selectDistinct({ sectionId: diaryEntries.sectionId, subjectId: diaryEntries.subjectId })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.schoolId, schoolId), eq(diaryEntries.date, date), isNull(diaryEntries.deletedAt), inArray(diaryEntries.sectionId, [...new Set(lessons.map((l) => l.sectionId))])));
  const posted = new Set(done.map((d) => `${d.sectionId}:${d.subjectId}`));
  const seen = new Set<string>();
  return lessons.filter((l) => {
    const k = `${l.sectionId}:${l.subjectId}`;
    if (posted.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
