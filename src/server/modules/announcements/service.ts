import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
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
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { roles, userRoles } from "@/server/core/rbac/schema";
import { fullName } from "@/server/core/people/guardians";
import { pluralize } from "@/lib/utils";
import { announcementAudiences, announcementReads, announcements, AUDIENCE_KINDS, type AudienceKind } from "./schema";

export { AUDIENCE_KINDS, type AudienceKind };

export type AnnouncementActor = {
  schoolId: string;
  sessionId: string;
  userId: string;
  name: string;
  ip?: string | null;
  perms: PermissionSet;
  surface: "admin" | "teacher";
};

export type Upload = { name: string; type: string; data: Buffer };

/** Sent straight away unless it is scheduled at least this far ahead. */
const SCHEDULE_SLACK_MS = 2 * 60_000;
const MAX_AHEAD_DAYS = 60;

export const audienceInput = z.object({
  kind: z.enum(AUDIENCE_KINDS),
  ids: z.array(z.string().uuid()).max(500).default([]),
});
export type AudienceInput = z.input<typeof audienceInput>;

export const announcementInput = z.object({
  title: z.string().trim().min(3, "Give the notice a short title.").max(120, "Keep the title under 120 characters."),
  body: z.string().trim().min(5, "Write the message.").max(4000, "Keep the message under 4,000 characters."),
  audience: audienceInput,
  urgent: z.boolean().default(false),
  needsAck: z.boolean().default(false),
  /** ISO moment; empty = send now */
  scheduledFor: z.string().datetime({ offset: true }).nullish(),
  /** on edit: drop the current attachment */
  removeFile: z.boolean().optional(),
});
export type AnnouncementInput = z.input<typeof announcementInput>;

async function act(tx: Tx, actor: AnnouncementActor, action: string, summary: string, entityId: string, extra: { before?: unknown; after?: unknown } = {}) {
  await audit(tx, { schoolId: actor.schoolId, actorId: actor.userId, actorName: actor.name, surface: actor.surface, action, entity: "announcement", entityId, summary, ip: actor.ip, ...extra });
}

/* ------------------------------------------------------------- audience */

/** Who may send to what: the whole school (and any audience) or only their own classes. */
export function canSendSchool(perms: PermissionSet) {
  return perms.schoolWide("announcements.send_school");
}

function ownSections(perms: PermissionSet): "all" | string[] {
  if (canSendSchool(perms)) return "all";
  return perms.sections("announcements.send_own");
}

export function canAnnounce(perms: PermissionSet) {
  if (!perms.moduleEnabled("announcements")) return false;
  const own = ownSections(perms);
  return own === "all" || own.length > 0;
}

/** Classes and sections someone may pick, for the composer. */
export async function audienceChoices(tx: Tx, actor: Pick<AnnouncementActor, "schoolId" | "sessionId" | "perms">) {
  const own = ownSections(actor.perms);
  const rows = await tx
    .select({ sectionId: sections.id, section: sections.name, classId: classes.id, className: classes.name, short: classes.shortName, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, actor.schoolId), eq(sections.sessionId, actor.sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const allowed = rows.filter((r) => own === "all" || own.includes(r.sectionId));
  const sizes = allowed.length
    ? await tx
        .select({ sectionId: enrollments.sectionId, n: count() })
        .from(enrollments)
        .where(and(inArray(enrollments.sectionId, allowed.map((r) => r.sectionId)), eq(enrollments.status, "active")))
        .groupBy(enrollments.sectionId)
    : [];
  const size = new Map(sizes.map((s) => [s.sectionId, s.n]));
  const classesOut: { id: string; name: string; short: string; sections: { id: string; label: string; students: number }[] }[] = [];
  for (const r of allowed) {
    let c = classesOut.find((x) => x.id === r.classId);
    if (!c) classesOut.push((c = { id: r.classId, name: r.className, short: r.short, sections: [] }));
    c.sections.push({ id: r.sectionId, label: `${r.short}-${r.section}`, students: size.get(r.sectionId) ?? 0 });
  }
  return { school: own === "all", classes: classesOut };
}

/** The students of a section, for "chosen students". */
export async function sectionRoster(tx: Tx, actor: Pick<AnnouncementActor, "schoolId" | "sessionId" | "perms">, sectionId: string) {
  await checkAudience(tx, actor, { kind: "section", ids: [sectionId] });
  const rows = await tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, rollNumber: enrollments.rollNumber })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.sectionId, sectionId), eq(enrollments.status, "active"), isNull(students.deletedAt)))
    .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName));
  return rows.map((r) => ({ id: r.id, name: fullName(r), rollNumber: r.rollNumber }));
}

/** Names (and classes) of the students a notice is about, for editing a scheduled one. */
export async function audienceStudents(tx: Tx, sessionId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, sectionId: enrollments.sectionId })
    .from(students)
    .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")))
    .where(inArray(students.id, ids));
  return rows.map((r) => ({ id: r.id, name: fullName(r), sectionId: r.sectionId }));
}

async function checkAudience(tx: Tx, actor: Pick<AnnouncementActor, "schoolId" | "sessionId" | "perms">, a: z.output<typeof audienceInput>) {
  const own = ownSections(actor.perms);
  const ids = [...new Set(a.ids)];
  switch (a.kind) {
    case "school":
    case "staff":
    case "parents":
      if (own !== "all") throw Errors.forbidden("send to the whole school (you can send to your own classes)");
      return ids;
    case "class": {
      if (own !== "all") throw Errors.forbidden("send to whole classes (pick your own sections instead)");
      if (!ids.length) throw Errors.validation("Pick at least one class.");
      const found = await tx.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, actor.schoolId), inArray(classes.id, ids)));
      if (found.length !== ids.length) throw Errors.validation("One of the classes no longer exists.");
      return ids;
    }
    case "section": {
      if (!ids.length) throw Errors.validation("Pick at least one class.");
      const found = await tx
        .select({ id: sections.id })
        .from(sections)
        .where(and(eq(sections.schoolId, actor.schoolId), eq(sections.sessionId, actor.sessionId), inArray(sections.id, ids)));
      if (found.length !== ids.length) throw Errors.validation("One of the classes isn't in this session.");
      if (own !== "all" && ids.some((id) => !own.includes(id))) throw Errors.forbidden("send to a class you don't teach");
      return ids;
    }
    case "student": {
      if (!ids.length) throw Errors.validation("Pick at least one student.");
      const found = await tx
        .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.schoolId, actor.schoolId), eq(enrollments.sessionId, actor.sessionId), eq(enrollments.status, "active"), inArray(enrollments.studentId, ids)));
      if (new Set(found.map((f) => f.studentId)).size !== ids.length) throw Errors.validation("One of the students isn't in a class this session.");
      if (own !== "all" && found.some((f) => !own.includes(f.sectionId))) throw Errors.forbidden("send to a student you don't teach");
      return ids;
    }
  }
}

type Recipients = { family: Map<string, Set<string>>; staff: Set<string> };

/** Everyone a notice reaches right now: parents (with the children it's about) and staff. */
export async function resolveRecipients(tx: Tx, schoolId: string, sessionId: string, kind: AudienceKind, ids: string[]): Promise<Recipients> {
  const out: Recipients = { family: new Map(), staff: new Set() };
  if (kind === "school" || kind === "staff") {
    const rows = await tx
      .select({ userId: staff.userId })
      .from(staff)
      .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)));
    for (const r of rows) out.staff.add(r.userId);
    if (kind === "staff") return out;
  }
  const scope =
    kind === "class"
      ? inArray(sections.classId, ids)
      : kind === "section"
        ? inArray(enrollments.sectionId, ids)
        : kind === "student"
          ? inArray(enrollments.studentId, ids)
          : undefined;
  const rows = await tx
    .select({ userId: guardianLinks.userId, studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, enrollments.studentId), eq(guardianLinks.active, true)))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active"), isNull(students.deletedAt), scope));
  for (const r of rows) {
    const set = out.family.get(r.userId) ?? new Set<string>();
    set.add(r.studentId);
    out.family.set(r.userId, set);
  }
  return out;
}

/** "Parents of 7-B", "Whole school", "3 students in 7-B" */
export async function audienceLabel(tx: Tx, schoolId: string, kind: AudienceKind, ids: string[]) {
  switch (kind) {
    case "school":
      return "Whole school";
    case "staff":
      return "All staff";
    case "parents":
      return "All parents";
    case "class": {
      const rows = await tx.select({ name: classes.name, order: classes.displayOrder }).from(classes).where(and(eq(classes.schoolId, schoolId), inArray(classes.id, ids))).orderBy(asc(classes.displayOrder));
      return `Parents of ${listOf(rows.map((r) => r.name))}`;
    }
    case "section": {
      const rows = await tx
        .select({ short: classes.shortName, name: sections.name })
        .from(sections)
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(and(eq(sections.schoolId, schoolId), inArray(sections.id, ids)))
        .orderBy(asc(classes.displayOrder), asc(sections.name));
      return `Parents of ${listOf(rows.map((r) => `${r.short}-${r.name}`))}`;
    }
    case "student": {
      const rows = await tx.select({ firstName: students.firstName, lastName: students.lastName }).from(students).where(and(eq(students.schoolId, schoolId), inArray(students.id, ids)));
      return rows.length <= 2 ? `Parents of ${rows.map(fullName).join(" and ")}` : `Parents of ${pluralize(rows.length, "chosen student")}`;
    }
  }
}

function listOf(names: string[]) {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/** What parents see under the sender's name: their role, or the classes and subjects they teach. */
async function senderLabel(tx: Tx, actor: AnnouncementActor, kind: AudienceKind, ids: string[]) {
  if (actor.surface === "admin") {
    const [r] = await tx
      .select({ name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(eq(userRoles.schoolId, actor.schoolId), eq(userRoles.userId, actor.userId)))
      .orderBy(sql`${roles.systemKey} = 'principal' DESC`, asc(roles.name))
      .limit(1);
    return r?.name ?? "School office";
  }
  let sectionIds = ids;
  if (kind === "student") {
    const rows = await tx.select({ sectionId: enrollments.sectionId }).from(enrollments).where(and(eq(enrollments.sessionId, actor.sessionId), eq(enrollments.status, "active"), inArray(enrollments.studentId, ids)));
    sectionIds = [...new Set(rows.map((r) => r.sectionId))];
  }
  if (kind !== "section" && kind !== "student") return "Teacher";
  const a = actor.perms.assignments;
  if (sectionIds.length === 1 && a.classTeacherOf.has(sectionIds[0])) {
    const [s] = await tx.select({ short: classes.shortName, name: sections.name }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.id, sectionIds[0]));
    return `Class teacher, ${s.short}-${s.name}`;
  }
  const subjectIds = [...new Set(sectionIds.flatMap((id) => [...(a.subjectsBySection.get(id) ?? [])]))];
  if (!subjectIds.length) return "Teacher";
  const names = await tx.selectDistinct({ name: subjects.name }).from(subjects).where(inArray(subjects.id, subjectIds));
  return `${listOf(names.map((n) => n.name).sort())} teacher`;
}

/* --------------------------------------------------------------- writes */

async function attach(tx: Tx, actor: AnnouncementActor, upload: Upload) {
  if (!/^image\/|^application\/pdf$/.test(upload.type)) throw Errors.validation(`“${upload.name}” isn't a photo or PDF.`);
  const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: upload.name, mimeType: upload.type, data: upload.data }).catch((e: Error) => {
    throw Errors.validation(e.message === "File is larger than 10 MB" ? `“${upload.name}” is larger than 10 MB.` : `Couldn't save “${upload.name}”.`);
  });
  return saved.id;
}

function scheduleOf(raw: string | null | undefined, now: Date) {
  if (!raw) return null;
  const at = new Date(raw);
  if (at.getTime() <= now.getTime() + SCHEDULE_SLACK_MS) return null;
  if (at.getTime() > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) throw Errors.validation(`Schedule it at most ${MAX_AHEAD_DAYS} days ahead.`);
  return at;
}

/**
 * Send a notice now, or keep it for its scheduled time. The audience is checked against
 * what the sender may reach; a notice that would reach nobody is refused.
 */
export async function createAnnouncement(tx: Tx, actor: AnnouncementActor, raw: AnnouncementInput, upload: Upload | null, now = new Date()) {
  if (!actor.perms.moduleEnabled("announcements")) throw Errors.moduleDisabled("Announcements");
  if (!canAnnounce(actor.perms)) throw Errors.forbidden("send notices");
  const input = parseInput(announcementInput, raw);
  const ids = await checkAudience(tx, actor, input.audience);
  const at = scheduleOf(input.scheduledFor, now);
  if (!at) {
    const r = await resolveRecipients(tx, actor.schoolId, actor.sessionId, input.audience.kind, ids);
    if (!r.family.size && !r.staff.size) throw Errors.validation("Nobody would get this yet: the classes you picked have no parents linked.");
  }
  const fileId = upload ? await attach(tx, actor, upload) : null;
  const [row] = await tx
    .insert(announcements)
    .values({
      schoolId: actor.schoolId,
      sessionId: actor.sessionId,
      title: input.title,
      body: input.body,
      fileId,
      urgent: input.urgent,
      needsAck: input.needsAck,
      scheduledFor: at,
      sentBy: actor.userId,
      senderLabel: await senderLabel(tx, actor, input.audience.kind, ids),
      surface: actor.surface,
    })
    .returning();
  await tx.insert(announcementAudiences).values(
    ids.length ? ids.map((targetId) => ({ schoolId: actor.schoolId, announcementId: row.id, kind: input.audience.kind, targetId })) : [{ schoolId: actor.schoolId, announcementId: row.id, kind: input.audience.kind, targetId: null }],
  );
  const label = await audienceLabel(tx, actor.schoolId, input.audience.kind, ids);
  await act(tx, actor, at ? "announcements.scheduled" : "announcements.sent", `“${input.title}” to ${label}${at ? ` (scheduled)` : ""}${input.urgent ? ", urgent" : ""}`, row.id, {
    after: { title: input.title, audience: label, urgent: input.urgent, needsAck: input.needsAck, scheduledFor: at?.toISOString() ?? null },
  });
  const published = at ? null : await publishAnnouncement(tx, actor.schoolId, row.id, now);
  return { id: row.id, scheduledFor: at?.toISOString() ?? null, recipients: published?.recipients ?? 0, audience: label };
}

/**
 * Fix the wording of a notice. Before it goes out everything can change; afterwards only
 * the title, message and attachment (parents aren't told again).
 */
export async function updateAnnouncement(tx: Tx, actor: AnnouncementActor, id: string, raw: AnnouncementInput, upload: Upload | null, now = new Date()) {
  const before = await mustOwn(tx, actor, id);
  if (before.withdrawnAt) throw Errors.conflict("WITHDRAWN", "This notice was withdrawn.");
  const input = parseInput(announcementInput, raw);
  const set: Partial<typeof announcements.$inferInsert> = { title: input.title, body: input.body };
  if (upload) set.fileId = await attach(tx, actor, upload);
  else if (input.removeFile) set.fileId = null;
  if (before.publishedAt) {
    set.editedAt = now;
  } else {
    const ids = await checkAudience(tx, actor, input.audience);
    set.urgent = input.urgent;
    set.needsAck = input.needsAck;
    const at = scheduleOf(input.scheduledFor, now);
    set.scheduledFor = at;
    set.senderLabel = await senderLabel(tx, actor, input.audience.kind, ids);
    await tx.delete(announcementAudiences).where(eq(announcementAudiences.announcementId, id));
    await tx.insert(announcementAudiences).values(
      ids.length ? ids.map((targetId) => ({ schoolId: actor.schoolId, announcementId: id, kind: input.audience.kind, targetId })) : [{ schoolId: actor.schoolId, announcementId: id, kind: input.audience.kind, targetId: null }],
    );
    if (!at) {
      const r = await resolveRecipients(tx, actor.schoolId, actor.sessionId, input.audience.kind, ids);
      if (!r.family.size && !r.staff.size) throw Errors.validation("Nobody would get this yet: the classes you picked have no parents linked.");
    }
  }
  await tx.update(announcements).set(set).where(eq(announcements.id, id));
  await act(tx, actor, "announcements.updated", `Changed “${input.title}”${before.publishedAt ? " after it was sent" : ""}`, id, {
    before: { title: before.title, body: before.body },
    after: { title: input.title, body: input.body },
  });
  if (!before.publishedAt && !set.scheduledFor) await publishAnnouncement(tx, actor.schoolId, id, now);
  return { id };
}

/** Take a notice back: it disappears from parents' lists (a scheduled one is simply cancelled). */
export async function withdrawAnnouncement(tx: Tx, actor: AnnouncementActor, id: string, now = new Date()) {
  const before = await mustOwn(tx, actor, id);
  if (before.withdrawnAt) return { id };
  await tx.update(announcements).set({ withdrawnAt: now }).where(eq(announcements.id, id));
  await act(tx, actor, before.publishedAt ? "announcements.withdrawn" : "announcements.cancelled", `${before.publishedAt ? "Withdrew" : "Cancelled"} “${before.title}”`, id);
  return { id };
}

/** The sender, or anyone who may announce to the whole school. */
async function mustOwn(tx: Tx, actor: AnnouncementActor, id: string) {
  const [a] = await tx.select().from(announcements).where(and(eq(announcements.schoolId, actor.schoolId), eq(announcements.id, id)));
  if (!a) throw Errors.notFound("Notice");
  if (a.sentBy !== actor.userId && !canSendSchool(actor.perms)) throw Errors.forbidden("change someone else's notice");
  return a;
}

/**
 * Send it: fix who it reaches (the audience as it stands now), then raise
 * AnnouncementPublished for the notifications. Safe to call twice.
 */
export async function publishAnnouncement(tx: Tx, schoolId: string, id: string, now = new Date()) {
  const [a] = await tx
    .update(announcements)
    .set({ publishedAt: now })
    .where(and(eq(announcements.schoolId, schoolId), eq(announcements.id, id), isNull(announcements.publishedAt), isNull(announcements.withdrawnAt)))
    .returning();
  if (!a) return null;
  const aud = await tx.select().from(announcementAudiences).where(eq(announcementAudiences.announcementId, id));
  const kind = aud[0]?.kind ?? "school";
  const r = await resolveRecipients(
    tx,
    schoolId,
    a.sessionId,
    kind,
    aud.map((x) => x.targetId).filter((x): x is string => !!x),
  );
  const rows = [
    ...[...r.family].map(([userId, kids]) => ({ schoolId, announcementId: id, userId, role: "family" as const, studentIds: [...kids] })),
    ...[...r.staff].filter((u) => u !== a.sentBy).map((userId) => ({ schoolId, announcementId: id, userId, role: "staff" as const, studentIds: [] as string[] })),
  ];
  for (let i = 0; i < rows.length; i += 1000) await tx.insert(announcementReads).values(rows.slice(i, i + 1000)).onConflictDoNothing();
  await tx.update(announcements).set({ recipients: rows.length }).where(eq(announcements.id, id));
  await emit(tx, schoolId, "AnnouncementPublished", { announcementId: id });
  return { recipients: rows.length };
}

/** Scheduled notices whose time has come (the job). */
export async function publishDue(tx: Tx, schoolId: string, now = new Date()) {
  const due = await tx
    .select({ id: announcements.id })
    .from(announcements)
    .where(and(eq(announcements.schoolId, schoolId), isNull(announcements.publishedAt), isNull(announcements.withdrawnAt), isNotNull(announcements.scheduledFor), lte(announcements.scheduledFor, now)));
  let sent = 0;
  for (const d of due) if (await publishAnnouncement(tx, schoolId, d.id, now)) sent++;
  return sent;
}

/* ---------------------------------------------------------------- reads */

/** Read and acknowledged counts, per notice and per side (parents, staff). */
async function stats(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map<string, { family: Counts; staff: Counts }>();
  const rows = await tx
    .select({
      id: announcementReads.announcementId,
      role: announcementReads.role,
      total: count(),
      read: sql<number>`count(${announcementReads.readAt})::int`,
      acked: sql<number>`count(${announcementReads.acknowledgedAt})::int`,
    })
    .from(announcementReads)
    .where(inArray(announcementReads.announcementId, ids))
    .groupBy(announcementReads.announcementId, announcementReads.role);
  const out = new Map<string, { family: Counts; staff: Counts }>();
  for (const id of ids) out.set(id, { family: { total: 0, read: 0, acked: 0 }, staff: { total: 0, read: 0, acked: 0 } });
  for (const r of rows) out.get(r.id)![r.role] = { total: r.total, read: r.read, acked: r.acked };
  return out;
}
export type Counts = { total: number; read: number; acked: number };

async function audiencesOf(tx: Tx, schoolId: string, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await tx.select().from(announcementAudiences).where(inArray(announcementAudiences.announcementId, ids));
  const grouped = new Map<string, { kind: AudienceKind; ids: string[] }>();
  for (const r of rows) {
    const g = grouped.get(r.announcementId) ?? { kind: r.kind, ids: [] };
    if (r.targetId) g.ids.push(r.targetId);
    grouped.set(r.announcementId, g);
  }
  const out = new Map<string, string>();
  for (const [id, g] of grouped) out.set(id, await audienceLabel(tx, schoolId, g.kind, g.ids));
  return out;
}

export type SentFilter = { mine?: boolean; status?: "sent" | "scheduled" | "withdrawn" };

/** Notices sent from the school (the office sees all; a teacher their own). */
export async function sentList(tx: Tx, schoolId: string, viewer: { userId: string; perms: PermissionSet }, f: SentFilter = {}, limit = 60) {
  const all = canSendSchool(viewer.perms) && !f.mine;
  const rows = await tx
    .select({ a: announcements, senderName: users.name })
    .from(announcements)
    .leftJoin(users, eq(users.id, announcements.sentBy))
    .where(
      and(
        eq(announcements.schoolId, schoolId),
        all ? undefined : eq(announcements.sentBy, viewer.userId),
        f.status === "withdrawn"
          ? isNotNull(announcements.withdrawnAt)
          : f.status === "scheduled"
            ? and(isNull(announcements.publishedAt), isNull(announcements.withdrawnAt))
            : f.status === "sent"
              ? and(isNotNull(announcements.publishedAt), isNull(announcements.withdrawnAt))
              : undefined,
      ),
    )
    .orderBy(desc(sql`coalesce(${announcements.publishedAt}, ${announcements.scheduledFor}, ${announcements.createdAt})`))
    .limit(limit);
  const ids = rows.map((r) => r.a.id);
  const [counts, labels] = await Promise.all([stats(tx, ids), audiencesOf(tx, schoolId, ids)]);
  return rows.map(({ a, senderName }) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    urgent: a.urgent,
    needsAck: a.needsAck,
    status: a.withdrawnAt ? ("withdrawn" as const) : a.publishedAt ? ("sent" as const) : ("scheduled" as const),
    at: (a.publishedAt ?? a.scheduledFor ?? a.createdAt).toISOString(),
    edited: !!a.editedAt,
    senderName: senderName ?? "Former staff",
    senderLabel: a.senderLabel,
    mine: a.sentBy === viewer.userId,
    audience: labels.get(a.id) ?? "",
    hasFile: !!a.fileId,
    counts: counts.get(a.id)!,
  }));
}
export type SentRow = Awaited<ReturnType<typeof sentList>>[number];

/** One notice for its sender: the message, who it reached and who hasn't acknowledged. */
export async function announcementDetail(tx: Tx, schoolId: string, id: string, viewer: { userId: string; perms: PermissionSet }) {
  const [row] = await tx
    .select({ a: announcements, senderName: users.name, file: files })
    .from(announcements)
    .leftJoin(users, eq(users.id, announcements.sentBy))
    .leftJoin(files, eq(files.id, announcements.fileId))
    .where(and(eq(announcements.schoolId, schoolId), eq(announcements.id, id)));
  if (!row) throw Errors.notFound("Notice");
  const { a } = row;
  if (a.sentBy !== viewer.userId && !canSendSchool(viewer.perms)) throw Errors.forbidden("see this notice's details");
  const aud = await tx.select().from(announcementAudiences).where(eq(announcementAudiences.announcementId, id));
  const kind = aud[0]?.kind ?? "school";
  const targetIds = aud.map((x) => x.targetId).filter((x): x is string => !!x);
  const [counts, label] = await Promise.all([stats(tx, [id]), audienceLabel(tx, schoolId, kind, targetIds)]);
  // Families still to read (or acknowledge), by child, so the class teacher can follow up.
  const pending = a.publishedAt
    ? await tx.execute<{ student_id: string; first_name: string; last_name: string | null; label: string | null; parents: number; seen: number; acked: number }>(sql`
        select s.id as student_id, s.first_name, s.last_name, c.short_name || '-' || sec.name as label,
               count(*)::int as parents, count(r.read_at)::int as seen, count(r.acknowledged_at)::int as acked
        from announcement_reads r
        cross join lateral unnest(r.student_ids) as sid
        join students s on s.id = sid
        left join enrollments e on e.student_id = s.id and e.session_id = ${a.sessionId} and e.status = 'active'
        left join sections sec on sec.id = e.section_id
        left join classes c on c.id = sec.class_id
        where r.announcement_id = ${id} and r.role = 'family'
        group by s.id, s.first_name, s.last_name, c.short_name, sec.name, c.display_order
        having ${a.needsAck ? sql`count(r.acknowledged_at) = 0` : sql`count(r.read_at) = 0`}
        order by c.display_order nulls last, sec.name, s.first_name
        limit 200`)
    : [];
  return {
    id: a.id,
    title: a.title,
    body: a.body,
    urgent: a.urgent,
    needsAck: a.needsAck,
    status: a.withdrawnAt ? ("withdrawn" as const) : a.publishedAt ? ("sent" as const) : ("scheduled" as const),
    publishedAt: a.publishedAt?.toISOString() ?? null,
    scheduledFor: a.scheduledFor?.toISOString() ?? null,
    editedAt: a.editedAt?.toISOString() ?? null,
    senderName: row.senderName ?? "Former staff",
    senderLabel: a.senderLabel,
    mine: a.sentBy === viewer.userId,
    audience: { kind, ids: targetIds, label },
    file: row.file ? { name: row.file.name, type: row.file.mimeType, url: signedFileUrl(row.file.storageKey) } : null,
    counts: counts.get(id)!,
    pending: pending.map((p) => ({ studentId: p.student_id, name: fullName({ firstName: p.first_name, lastName: p.last_name }), label: p.label, parents: p.parents })),
  };
}
export type AnnouncementDetail = Awaited<ReturnType<typeof announcementDetail>>;

/** Notices a person received: a parent's for one child, or a teacher's staff notices. */
export async function inbox(
  tx: Tx,
  schoolId: string,
  who: { userId: string; role: "family" | "staff"; studentId?: string },
  opts: { limit?: number; id?: string; after?: { at: string; id: string } | null; /** one school year's notices only */ sessionId?: string | null } = {},
) {
  const rows = await tx
    .select({ a: announcements, r: announcementReads, senderName: users.name, file: files })
    .from(announcementReads)
    .innerJoin(announcements, eq(announcements.id, announcementReads.announcementId))
    .leftJoin(users, eq(users.id, announcements.sentBy))
    .leftJoin(files, eq(files.id, announcements.fileId))
    .where(
      and(
        eq(announcementReads.schoolId, schoolId),
        eq(announcementReads.userId, who.userId),
        eq(announcementReads.role, who.role),
        who.studentId ? sql`${announcementReads.studentIds} @> ARRAY[${who.studentId}]::uuid[]` : undefined,
        isNull(announcements.withdrawnAt),
        isNotNull(announcements.publishedAt),
        opts.id ? eq(announcements.id, opts.id) : undefined,
        opts.sessionId ? eq(announcements.sessionId, opts.sessionId) : undefined,
        opts.after ? sql`(date_trunc('milliseconds', ${announcements.publishedAt}), ${announcements.id}) < (${opts.after.at}::timestamptz, ${opts.after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(sql`date_trunc('milliseconds', ${announcements.publishedAt})`), desc(announcements.id))
    .limit(opts.limit ?? 50);
  return rows.map(({ a, r, senderName, file }) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    urgent: a.urgent,
    needsAck: a.needsAck,
    publishedAt: a.publishedAt!.toISOString(),
    edited: !!a.editedAt,
    senderName: senderName ?? "School office",
    senderLabel: a.senderLabel,
    read: !!r.readAt,
    acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
    file: file ? { name: file.name, type: file.mimeType, url: signedFileUrl(file.storageKey) } : null,
  }));
}
export type InboxNotice = Awaited<ReturnType<typeof inbox>>[number];

export async function unreadNotices(tx: Tx, schoolId: string, who: { userId: string; role: "family" | "staff"; studentId?: string }) {
  const [r] = await tx
    .select({ n: count() })
    .from(announcementReads)
    .innerJoin(announcements, eq(announcements.id, announcementReads.announcementId))
    .where(
      and(
        eq(announcementReads.schoolId, schoolId),
        eq(announcementReads.userId, who.userId),
        eq(announcementReads.role, who.role),
        who.studentId ? sql`${announcementReads.studentIds} @> ARRAY[${who.studentId}]::uuid[]` : undefined,
        isNull(announcementReads.readAt),
        isNull(announcements.withdrawnAt),
      ),
    );
  return r?.n ?? 0;
}

/** Opening a notice marks it read; "Acknowledge" also marks it read. */
export async function markNoticeRead(tx: Tx, schoolId: string, userId: string, role: "family" | "staff", id: string, now = new Date()) {
  await tx
    .update(announcementReads)
    .set({ readAt: now })
    .where(and(eq(announcementReads.schoolId, schoolId), eq(announcementReads.announcementId, id), eq(announcementReads.userId, userId), eq(announcementReads.role, role), isNull(announcementReads.readAt)));
}

export async function acknowledgeNotice(tx: Tx, schoolId: string, userId: string, id: string, now = new Date()) {
  const [a] = await tx.select({ needsAck: announcements.needsAck, withdrawnAt: announcements.withdrawnAt }).from(announcements).where(and(eq(announcements.schoolId, schoolId), eq(announcements.id, id)));
  if (!a || a.withdrawnAt) throw Errors.notFound("Notice");
  if (!a.needsAck) throw Errors.validation("This notice doesn't ask for an acknowledgement.");
  const [r] = await tx
    .update(announcementReads)
    .set({ acknowledgedAt: sql`coalesce(${announcementReads.acknowledgedAt}, ${now.toISOString()}::timestamptz)`, readAt: sql`coalesce(${announcementReads.readAt}, ${now.toISOString()}::timestamptz)` })
    .where(and(eq(announcementReads.schoolId, schoolId), eq(announcementReads.announcementId, id), eq(announcementReads.userId, userId), eq(announcementReads.role, "family")))
    .returning({ at: announcementReads.acknowledgedAt });
  if (!r) throw Errors.notFound("Notice");
  return { acknowledgedAt: r.at!.toISOString() };
}
