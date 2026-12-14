import { and, asc, count, desc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { AppError, Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { audit } from "@/server/core/audit";
import { emit } from "@/server/core/events/emit";
import { saveFile, signedFileUrl, photoSrc } from "@/server/core/files";
import { files } from "@/server/core/files/schema";
import { staffHolding, type PermissionSet } from "@/server/core/rbac/engine";
import { classes, sections, teacherAssignments } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { BLOOD_GROUPS, studentDetails } from "@/server/core/people/students";
import { fullName, RELATION_LABEL } from "@/server/core/people/guardians";
import { addDays, eachDay, fmtDate } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { requestComments, requests, requestTypes, REQUEST_KINDS, type RequestDetails, type RequestKind, type RequestRoute, type RequestStatus } from "./schema";

export { REQUEST_KINDS, type RequestKind, type RequestStatus, type RequestRoute };

/* ------------------------------------------------------------- the words */

export const KIND_LABEL: Record<RequestKind, string> = {
  leave: "Leave",
  profile_correction: "Profile correction",
  certificate: "Certificate",
  meeting: "Meeting",
  query: "Query",
};

export const STATUS_LABEL: Record<RequestStatus, string> = {
  submitted: "Submitted",
  in_review: "In review",
  approved: "Approved",
  rejected: "Rejected",
  resolved: "Resolved",
  withdrawn: "Withdrawn",
};

export const OPEN: RequestStatus[] = ["submitted", "in_review"];

/** What the person handling a request can end it with, by kind. */
export const DECISIONS: Record<RequestKind, ("approve" | "reject" | "resolve")[]> = {
  leave: ["approve", "reject"],
  profile_correction: ["approve", "reject"],
  certificate: ["approve", "reject"],
  meeting: ["approve", "reject"],
  query: ["resolve"],
};

/** Doc: the default request types every school starts with, and where each goes. */
export const DEFAULT_TYPES: { kind: RequestKind; name: string; description: string; route: RequestRoute }[] = [
  { kind: "leave", name: "Leave application", description: "Days your child will be away, and why.", route: "class_teacher" },
  { kind: "profile_correction", name: "Profile correction", description: "Fix a name, date of birth or address in the school's records.", route: "office" },
  { kind: "certificate", name: "Certificate", description: "Bonafide, transfer or character certificate.", route: "office" },
  { kind: "meeting", name: "Meeting with teacher", description: "Ask the class teacher for a time to talk.", route: "class_teacher" },
  { kind: "query", name: "General query", description: "Anything else you'd like to ask the school.", route: "class_teacher" },
];

/** Profile fields a parent can ask to correct (everything else goes through the office directly). */
export const CORRECTABLE: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  dateOfBirth: "Date of birth",
  gender: "Gender",
  bloodGroup: "Blood group",
  addressLine: "Address",
  city: "City",
  state: "State",
  pincode: "PIN code",
};

export const CERTIFICATES: Record<string, string> = {
  bonafide: "Bonafide certificate",
  tc: "Transfer certificate",
  character: "Character certificate",
  other: "Other certificate",
};

export const MEETING_TIMES = ["Before school", "During school hours", "After school"] as const;

const LEAVE_BACK_DAYS = 7;
const LEAVE_AHEAD_DAYS = 90;
const LEAVE_MAX_DAYS = 31;
const MAX_REPLY = 2000;

/* ---------------------------------------------------------------- actors */

export type FamilyActor = { schoolId: string; userId: string; name: string; studentId: string; sectionId: string | null; sessionId: string | null };
export type SchoolActor = { schoolId: string; userId: string; name: string; ip?: string | null; perms: PermissionSet; surface: "admin" | "teacher" };
export type Upload = { name: string; type: string; data: Buffer };

async function act(tx: Tx, a: { schoolId: string; userId: string; name: string; ip?: string | null }, surface: "admin" | "teacher" | "family", action: string, summary: string, entityId: string, extra: { before?: unknown; after?: unknown; reason?: string } = {}) {
  await audit(tx, { schoolId: a.schoolId, actorId: a.userId, actorName: a.name, surface, action, entity: "request", entityId, summary, ip: a.ip, ...extra });
}

/* ----------------------------------------------------------------- types */

/** A school's request types; the defaults are created the first time they're needed. */
export async function listTypes(tx: Tx, schoolId: string, opts: { activeOnly?: boolean } = {}) {
  let rows = await tx.select().from(requestTypes).where(eq(requestTypes.schoolId, schoolId)).orderBy(asc(requestTypes.sortOrder), asc(requestTypes.name));
  if (!rows.length) {
    await tx
      .insert(requestTypes)
      .values(DEFAULT_TYPES.map((t, i) => ({ schoolId, ...t, sortOrder: i })))
      .onConflictDoNothing();
    rows = await tx.select().from(requestTypes).where(eq(requestTypes.schoolId, schoolId)).orderBy(asc(requestTypes.sortOrder), asc(requestTypes.name));
  }
  return opts.activeOnly ? rows.filter((r) => r.active) : rows;
}
export type RequestTypeRow = Awaited<ReturnType<typeof listTypes>>[number];

export const typeInput = z.object({
  name: z.string().trim().min(3, "Name the request type.").max(60),
  description: z.string().trim().max(160).nullish(),
  route: z.enum(["class_teacher", "office"]),
  active: z.boolean(),
});

/** Rename, re-route or switch off a type (`requests.configure`). New types use the plain question form. */
export async function saveType(tx: Tx, actor: SchoolActor, id: string | null, raw: z.input<typeof typeInput>) {
  if (!actor.perms.has("requests.configure")) throw Errors.forbidden("change request types");
  const input = parseInput(typeInput, raw);
  const types = await listTypes(tx, actor.schoolId);
  if (types.some((t) => t.id !== id && t.name.toLowerCase() === input.name.toLowerCase())) throw Errors.validation(`There's already a type called “${input.name}”.`);
  if (id) {
    const before = types.find((t) => t.id === id);
    if (!before) throw Errors.notFound("Request type");
    if (!input.active && types.filter((t) => t.active && t.id !== id).length === 0) throw Errors.validation("Keep at least one request type on, or parents can't ask for anything.");
    await tx.update(requestTypes).set({ name: input.name, description: input.description || null, route: input.route, active: input.active }).where(eq(requestTypes.id, id));
    await act(tx, actor, actor.surface, "requests.type_updated", `Request type “${input.name}”: ${input.active ? "on" : "off"}, goes to ${input.route === "office" ? "the office" : "the class teacher"}`, id, {
      before: { name: before.name, route: before.route, active: before.active },
      after: { name: input.name, route: input.route, active: input.active },
    });
    return { id };
  }
  const [row] = await tx
    .insert(requestTypes)
    .values({ schoolId: actor.schoolId, kind: "query", name: input.name, description: input.description || null, route: input.route, active: input.active, sortOrder: types.length })
    .returning({ id: requestTypes.id });
  await act(tx, actor, actor.surface, "requests.type_added", `Added request type “${input.name}”`, row.id);
  return { id: row.id };
}

/* ----------------------------------------------------------------- raise */

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

export const raiseInput = z.object({
  typeId: z.string().uuid("Pick what the request is about."),
  fromDate: iso.nullish(),
  toDate: iso.nullish(),
  reason: z.string().trim().max(500, "Keep the reason under 500 characters.").nullish(),
  changes: z
    .array(z.object({ field: z.string(), to: z.string().trim().max(200) }))
    .max(9)
    .nullish(),
  certificate: z.string().nullish(),
  purpose: z.string().trim().max(300).nullish(),
  topic: z.string().trim().max(300).nullish(),
  preferredTime: z.string().trim().max(40).nullish(),
  message: z.string().trim().max(MAX_REPLY, "Keep it under 2,000 characters.").nullish(),
});
export type RaiseInput = z.input<typeof raiseInput>;

function span(from: string, to: string) {
  return from === to ? fmtDate(from, "short") : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${fmtDate(to, "short")}` : `${fmtDate(from, "short")} – ${fmtDate(to, "short")}`;
}

/** The value a profile field holds now, as the parent sees it. */
function shown(field: string, v: unknown) {
  if (v == null || v === "") return null;
  if (field === "dateOfBirth") return fmtDate(String(v), "medium");
  if (field === "gender") return String(v)[0].toUpperCase() + String(v).slice(1);
  return String(v);
}

/** Turn a parent's answer into what the student record stores (and check it). */
function normalise(field: string, raw: string) {
  const v = raw.trim();
  if (field === "gender") {
    const g = v.toLowerCase();
    const out = g.startsWith("m") || g === "boy" ? "male" : g.startsWith("f") || g === "girl" ? "female" : g ? "other" : "";
    return out;
  }
  if (field === "bloodGroup") {
    const b = v.toUpperCase().replace(/\s+/g, "").replace("VE", "").replace("POSITIVE", "+").replace("NEGATIVE", "-");
    if (!(BLOOD_GROUPS as readonly string[]).includes(b)) throw Errors.validation("Pick a blood group like B+ or O-.");
    return b;
  }
  return v;
}

export async function checkCorrection(tx: Tx, schoolId: string, studentId: string, changes: { field: string; to: string }[], today: string) {
  const [s] = await tx.select().from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, studentId)));
  if (!s) throw Errors.notFound("Student");
  if (!changes.length) throw Errors.validation("Pick at least one detail to correct.");
  const out: { field: string; from: string | null; to: string }[] = [];
  for (const c of changes) {
    const label = CORRECTABLE[c.field];
    if (!label) throw Errors.validation("That detail can't be corrected from the app. Please ask the office.");
    if (out.some((o) => o.field === c.field)) throw Errors.validation(`${label} is listed twice.`);
    const to = normalise(c.field, c.to);
    if (!to && c.field === "firstName") throw Errors.validation("Write the correct first name.");
    if (!to && c.field !== "lastName") throw Errors.validation(`Write the correct ${label.toLowerCase()}.`);
    const r = studentDetails.partial().safeParse({ [c.field]: to || null });
    if (!r.success) throw Errors.validation(`${label}: ${r.error.issues[0]?.message ?? "that doesn't look right"}.`);
    if (c.field === "dateOfBirth" && to >= today) throw Errors.validation("The date of birth must be in the past.");
    const current = (s as Record<string, unknown>)[c.field];
    if ((current ?? "") === to) throw Errors.validation(`${label} already says “${shown(c.field, current) ?? to}”.`);
    out.push({ field: c.field, from: shown(c.field, current), to });
  }
  return out;
}

/** Class teacher of a section this session (null when none is assigned). */
async function classTeacherUserIds(tx: Tx, schoolId: string, sectionId: string | null) {
  if (!sectionId) return [];
  const rows = await tx
    .select({ userId: staff.userId })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sectionId, sectionId), isNull(teacherAssignments.subjectId), eq(teacherAssignments.status, "active"), eq(staff.status, "active")));
  return rows.map((r) => r.userId);
}

/** The class teacher's name, for "Goes to Ms Neha (class teacher)". */
export async function classTeacherName(tx: Tx, schoolId: string, sectionId: string | null) {
  const ids = await classTeacherUserIds(tx, schoolId, sectionId);
  if (!ids.length) return null;
  const rows = await tx.select({ name: users.name }).from(users).where(inArray(users.id, ids));
  return rows.map((r) => r.name).join(", ") || null;
}

/** Who handles a request: its class teacher, or the office (anyone acting on requests school-wide). */
export async function handlersOf(tx: Tx, schoolId: string, r: { route: RequestRoute; sectionId: string | null }) {
  if (r.route === "class_teacher") {
    const ct = await classTeacherUserIds(tx, schoolId, r.sectionId);
    if (ct.length) return { surface: "teacher" as const, userIds: ct };
  }
  return { surface: "admin" as const, userIds: await staffHolding(tx, schoolId, "requests.act") };
}

/**
 * A parent raises a request for one child (doc: child → type → short form). It goes to the
 * class teacher or the office by the type's routing; a class without a class teacher goes
 * to the office.
 */
export async function raiseRequest(tx: Tx, actor: FamilyActor, raw: RaiseInput, upload: Upload | null, today: string) {
  if (!actor.sessionId) throw Errors.validation("The school hasn't started this year's session yet.");
  const input = parseInput(raiseInput, raw);
  const types = await listTypes(tx, actor.schoolId, { activeOnly: true });
  const type = types.find((t) => t.id === input.typeId);
  if (!type) throw Errors.validation("That kind of request isn't available. Pick another.");
  const [child] = await tx.select().from(students).where(and(eq(students.schoolId, actor.schoolId), eq(students.id, actor.studentId)));
  if (!child) throw Errors.notFound("Student");

  const details: RequestDetails = {};
  let summary = "";
  let fromDate: string | null = null;
  let toDate: string | null = null;
  switch (type.kind) {
    case "leave": {
      if (!input.fromDate) throw Errors.validation("Pick the first day of leave.");
      fromDate = input.fromDate;
      toDate = input.toDate || input.fromDate;
      if (toDate < fromDate) throw Errors.validation("The last day can't be before the first.");
      if (fromDate < addDays(today, -LEAVE_BACK_DAYS)) throw Errors.validation(`Leave can be applied up to ${LEAVE_BACK_DAYS} days after the day.`);
      if (toDate > addDays(today, LEAVE_AHEAD_DAYS)) throw Errors.validation(`Apply at most ${LEAVE_AHEAD_DAYS} days ahead.`);
      const days = eachDay(fromDate, toDate).length;
      if (days > LEAVE_MAX_DAYS) throw Errors.validation(`One application can cover at most ${LEAVE_MAX_DAYS} days.`);
      if (!input.reason || input.reason.length < 3) throw Errors.validation("Say why, in a few words.");
      const [clash] = await tx
        .select({ fromDate: requests.fromDate, toDate: requests.toDate })
        .from(requests)
        .where(
          and(
            eq(requests.studentId, actor.studentId),
            eq(requests.kind, "leave"),
            inArray(requests.status, ["submitted", "in_review", "approved"]),
            sql`${requests.fromDate} <= ${toDate} AND ${requests.toDate} >= ${fromDate}`,
          ),
        )
        .limit(1);
      if (clash) throw Errors.validation(`There's already a leave application for ${span(clash.fromDate!, clash.toDate!)}.`);
      details.reason = input.reason;
      summary = `${span(fromDate, toDate)} (${pluralize(days, "day")}) · ${input.reason}`;
      break;
    }
    case "profile_correction": {
      details.changes = await checkCorrection(tx, actor.schoolId, actor.studentId, input.changes ?? [], today);
      if (input.reason) details.reason = input.reason;
      summary = details.changes.map((c) => CORRECTABLE[c.field].toLowerCase()).join(", ");
      summary = summary[0].toUpperCase() + summary.slice(1);
      break;
    }
    case "certificate": {
      if (!input.certificate || !CERTIFICATES[input.certificate]) throw Errors.validation("Pick the certificate you need.");
      if (!input.purpose || input.purpose.length < 3) throw Errors.validation("Say what it's for (for example, a passport application).");
      details.certificate = input.certificate;
      details.purpose = input.purpose;
      summary = `${CERTIFICATES[input.certificate]} · ${input.purpose}`;
      break;
    }
    case "meeting": {
      if (!input.topic || input.topic.length < 3) throw Errors.validation("Say what you'd like to talk about.");
      if (input.fromDate && input.fromDate < today) throw Errors.validation("Pick a day from today on.");
      if (input.fromDate && input.fromDate > addDays(today, 60)) throw Errors.validation("Pick a day in the next two months.");
      fromDate = input.fromDate || null;
      details.topic = input.topic;
      details.preferredTime = input.preferredTime || null;
      summary = `${input.topic}${fromDate ? ` · ${fmtDate(fromDate, "short")}` : ""}${input.preferredTime ? `, ${input.preferredTime.toLowerCase()}` : ""}`;
      break;
    }
    case "query": {
      if (!input.message || input.message.length < 5) throw Errors.validation("Write your question.");
      details.message = input.message;
      summary = input.message.replace(/\s+/g, " ").slice(0, 120);
      break;
    }
  }

  let fileId: string | null = null;
  if (upload) {
    if (!/^image\/|^application\/pdf$/.test(upload.type)) throw Errors.validation(`“${upload.name}” isn't a photo or PDF.`);
    const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: upload.name, mimeType: upload.type, data: upload.data }).catch((e: Error) => {
      throw Errors.validation(e.message === "File is larger than 10 MB" ? `“${upload.name}” is larger than 10 MB.` : `Couldn't save “${upload.name}”.`);
    });
    fileId = saved.id;
  }

  let route: RequestRoute = type.route;
  if (route === "class_teacher" && !(await classTeacherUserIds(tx, actor.schoolId, actor.sectionId)).length) route = "office";

  const [row] = await tx
    .insert(requests)
    .values({
      schoolId: actor.schoolId,
      sessionId: actor.sessionId,
      typeId: type.id,
      kind: type.kind,
      studentId: actor.studentId,
      sectionId: actor.sectionId,
      raisedBy: actor.userId,
      route,
      summary,
      details,
      fromDate,
      toDate,
      fileId,
    })
    .returning();
  await act(tx, actor, "family", "requests.raised", `${type.name} for ${fullName(child)}: ${summary}`, row.id);
  await emit(tx, actor.schoolId, "RequestStatusChanged", { requestId: row.id, status: "submitted" });
  return { id: row.id, route, summary };
}

/* ------------------------------------------------------------- handling */

/** Doc: the class teacher acts on requests from their own section; the office on all of them. */
export function canAct(perms: PermissionSet, r: { route: RequestRoute; sectionId: string | null }) {
  if (perms.schoolWide("requests.act")) return true;
  return r.route === "class_teacher" && !!r.sectionId && perms.can("requests.act", { sectionId: r.sectionId });
}

async function load(tx: Tx, schoolId: string, id: string) {
  const [r] = await tx.select().from(requests).where(and(eq(requests.schoolId, schoolId), eq(requests.id, id)));
  if (!r) throw Errors.notFound("Request");
  return r;
}

async function mustAct(tx: Tx, actor: SchoolActor, id: string) {
  const r = await load(tx, actor.schoolId, id);
  if (!canAct(actor.perms, r)) throw Errors.forbidden("act on this request");
  return r;
}

async function addStatus(tx: Tx, r: { schoolId: string; id: string }, who: { userId: string; name: string }, side: "family" | "school", status: RequestStatus, body: string | null) {
  await tx.insert(requestComments).values({ schoolId: r.schoolId, requestId: r.id, authorId: who.userId, authorName: who.name, side, kind: "status", status, body });
}

/** "In review": the handler has seen it and is on it. */
export async function startReview(tx: Tx, actor: SchoolActor, id: string, now = new Date()) {
  const r = await mustAct(tx, actor, id);
  if (r.status !== "submitted") return { status: r.status };
  await tx.update(requests).set({ status: "in_review", lastActivityAt: now }).where(eq(requests.id, id));
  await addStatus(tx, r, actor, "school", "in_review", null);
  await emit(tx, actor.schoolId, "RequestStatusChanged", { requestId: id, status: "in_review" });
  return { status: "in_review" as const };
}

export const decisionInput = z.object({
  decision: z.enum(["approve", "reject", "resolve"]),
  note: z.string().trim().max(MAX_REPLY).nullish(),
  /** profile correction: the office may tidy the values before they're saved */
  changes: z.array(z.object({ field: z.string(), to: z.string().trim().max(200) })).max(9).nullish(),
});
export type DecisionInput = z.input<typeof decisionInput>;

/**
 * Approve, reject or resolve. An approved leave raises LeaveApproved (attendance writes
 * "Leave"); an approved profile correction raises ProfileCorrectionApproved (the profile
 * is updated). Rejecting needs a reason the parent will read.
 */
export async function decide(tx: Tx, actor: SchoolActor, id: string, raw: DecisionInput, today: string, now = new Date()) {
  const r = await mustAct(tx, actor, id);
  const input = parseInput(decisionInput, raw);
  if (!OPEN.includes(r.status)) throw Errors.conflict("REQUEST_CLOSED", `This request is already ${STATUS_LABEL[r.status].toLowerCase()}.`);
  if (!DECISIONS[r.kind].includes(input.decision)) throw Errors.validation(`A ${KIND_LABEL[r.kind].toLowerCase()} request can't be ${input.decision === "resolve" ? "resolved" : input.decision + "d"}.`);
  const note = input.note || null;
  if (input.decision === "reject" && (!note || note.length < 3)) throw Errors.validation("Tell the parent why, in a line.");
  if (r.kind === "query" && (!note || note.length < 2)) throw Errors.validation("Write your answer to the parent.");

  let details = r.details;
  if (input.decision === "approve" && r.kind === "profile_correction") {
    const proposed = input.changes?.length ? input.changes : (r.details.changes ?? []).map((c) => ({ field: c.field, to: c.to }));
    details = { ...r.details, changes: await checkCorrection(tx, actor.schoolId, r.studentId, proposed, today) };
  }
  const status: RequestStatus = input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "resolved";
  await tx.update(requests).set({ status, details, decidedBy: actor.userId, decidedAt: now, decisionNote: note, lastActivityAt: now }).where(eq(requests.id, id));
  await addStatus(tx, r, actor, "school", status, note);

  if (status === "approved" && r.kind === "leave") await emit(tx, actor.schoolId, "LeaveApproved", { requestId: id, studentId: r.studentId, fromDate: r.fromDate!, toDate: r.toDate! });
  if (status === "approved" && r.kind === "profile_correction")
    await emit(tx, actor.schoolId, "ProfileCorrectionApproved", {
      requestId: id,
      studentId: r.studentId,
      changes: Object.fromEntries((details.changes ?? []).map((c) => [c.field, c.to])),
      by: { userId: actor.userId, name: actor.name },
    });
  await emit(tx, actor.schoolId, "RequestStatusChanged", { requestId: id, status });
  const [s] = await tx.select({ firstName: students.firstName, lastName: students.lastName }).from(students).where(eq(students.id, r.studentId));
  await act(tx, actor, actor.surface, `requests.${status}`, `${STATUS_LABEL[status]} ${KIND_LABEL[r.kind].toLowerCase()} for ${fullName(s)}: ${r.summary}`, id, { reason: note ?? undefined, after: { status } });
  return { status };
}

/** A reply in the thread. A reply from the school moves a new request to "In review". */
export async function comment(tx: Tx, who: { schoolId: string; userId: string; name: string }, side: "family" | "school", id: string, body: string, now = new Date()) {
  const text = body.trim();
  if (text.length < 1) throw Errors.validation("Write a reply.");
  if (text.length > MAX_REPLY) throw Errors.validation("Keep it under 2,000 characters.");
  const r = await load(tx, who.schoolId, id);
  if (r.status === "withdrawn") throw Errors.conflict("REQUEST_CLOSED", "This request was withdrawn.");
  await tx.insert(requestComments).values({ schoolId: who.schoolId, requestId: id, authorId: who.userId, authorName: who.name, side, body: text });
  const moved = side === "school" && r.status === "submitted";
  await tx.update(requests).set({ lastActivityAt: now, ...(moved ? { status: "in_review" as const } : {}) }).where(eq(requests.id, id));
  if (moved) await addStatus(tx, r, who, "school", "in_review", null);
  await emit(tx, who.schoolId, "RequestStatusChanged", { requestId: id, status: moved ? "in_review" : r.status, reply: { side, by: who.name, text: text.slice(0, 140) } });
  return { status: moved ? ("in_review" as RequestStatus) : r.status };
}

export async function schoolComment(tx: Tx, actor: SchoolActor, id: string, body: string, now = new Date()) {
  await mustAct(tx, actor, id);
  return comment(tx, actor, "school", id, body, now);
}

/** The parent can take a request back until it is decided. */
export async function withdraw(tx: Tx, actor: { schoolId: string; userId: string; name: string }, id: string, studentId: string, now = new Date()) {
  const r = await load(tx, actor.schoolId, id);
  if (r.studentId !== studentId) throw Errors.notFound("Request");
  if (!OPEN.includes(r.status)) throw Errors.conflict("REQUEST_CLOSED", `This request is already ${STATUS_LABEL[r.status].toLowerCase()}.`);
  await tx.update(requests).set({ status: "withdrawn", lastActivityAt: now }).where(eq(requests.id, id));
  await addStatus(tx, r, actor, "family", "withdrawn", null);
  await act(tx, actor, "family", "requests.withdrawn", `Withdrew: ${r.summary}`, id);
  return { status: "withdrawn" as const };
}

/* ----------------------------------------------------------------- lists */

export type RequestFilter = { view?: "open" | "closed" | "all"; kind?: RequestKind; route?: RequestRoute; sectionId?: string; q?: string; after?: { at: string; id: string } | null };

function scopeFor(perms: PermissionSet) {
  if (perms.schoolWide("requests.act")) return undefined;
  const own = perms.sections("requests.act");
  const list = own === "all" ? [] : own;
  return list.length ? and(eq(requests.route, "class_teacher"), inArray(requests.sectionId, list)) : sql`false`;
}

/** Requests someone may act on: the office sees all; a class teacher those routed to them. */
export async function schoolList(tx: Tx, schoolId: string, perms: PermissionSet, f: RequestFilter = {}, limit = 100) {
  const rows = await tx
    .select({
      r: requests,
      typeName: requestTypes.name,
      firstName: students.firstName,
      lastName: students.lastName,
      photoUrl: students.photoUrl,
      short: classes.shortName,
      section: sections.name,
      raisedBy: users.name,
    })
    .from(requests)
    .innerJoin(requestTypes, eq(requestTypes.id, requests.typeId))
    .innerJoin(students, eq(students.id, requests.studentId))
    .leftJoin(sections, eq(sections.id, requests.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(users, eq(users.id, requests.raisedBy))
    .where(
      and(
        eq(requests.schoolId, schoolId),
        scopeFor(perms),
        f.view === "closed" ? notInArray(requests.status, OPEN) : f.view === "all" ? undefined : inArray(requests.status, OPEN),
        f.kind ? eq(requests.kind, f.kind) : undefined,
        f.route ? eq(requests.route, f.route) : undefined,
        f.sectionId ? eq(requests.sectionId, f.sectionId) : undefined,
        f.q ? sql`(${students.firstName} || ' ' || coalesce(${students.lastName}, '')) ILIKE ${"%" + f.q + "%"}` : undefined,
        // keyset paging: closed requests run newest activity first, the rest oldest first
        f.after
          ? f.view !== "closed"
            ? sql`(date_trunc('milliseconds', ${requests.createdAt}), ${requests.id}) > (${f.after.at}::timestamptz, ${f.after.id}::uuid)`
            : sql`(date_trunc('milliseconds', ${requests.lastActivityAt}), ${requests.id}) < (${f.after.at}::timestamptz, ${f.after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(...(f.view !== "closed" ? [asc(sql`date_trunc('milliseconds', ${requests.createdAt})`), asc(requests.id)] : [desc(sql`date_trunc('milliseconds', ${requests.lastActivityAt})`), desc(requests.id)]))
    .limit(limit);
  return rows.map((x) => listRow(x));
}

function listRow(x: { r: typeof requests.$inferSelect; typeName: string; firstName: string; lastName: string | null; photoUrl: string | null; short: string | null; section: string | null; raisedBy: string | null }) {
  return {
    id: x.r.id,
    kind: x.r.kind,
    type: x.typeName,
    status: x.r.status,
    route: x.r.route,
    summary: x.r.summary,
    details: (x.r.details ?? {}) as RequestDetails,
    fromDate: x.r.fromDate,
    toDate: x.r.toDate,
    student: { id: x.r.studentId, name: fullName(x), photo: photoSrc(x.photoUrl), label: x.short ? `${x.short}-${x.section}` : null },
    raisedBy: x.raisedBy ?? "A parent",
    createdAt: x.r.createdAt.toISOString(),
    lastActivityAt: x.r.lastActivityAt.toISOString(),
    decidedAt: x.r.decidedAt?.toISOString() ?? null,
  };
}
export type RequestRow = ReturnType<typeof listRow>;

/** Open requests waiting on this person (counts for the tab and home cards). */
export async function openCount(tx: Tx, schoolId: string, perms: PermissionSet) {
  if (!perms.has("requests.act")) return 0;
  const [r] = await tx
    .select({ n: count() })
    .from(requests)
    .where(and(eq(requests.schoolId, schoolId), scopeFor(perms), inArray(requests.status, OPEN)));
  return r?.n ?? 0;
}

/** A child's requests, newest first (both parents see them). */
export async function familyList(tx: Tx, schoolId: string, studentId: string, limit = 50, after?: { at: string; id: string } | null, sessionId?: string | null) {
  const rows = await tx
    .select({ r: requests, typeName: requestTypes.name, firstName: students.firstName, lastName: students.lastName, photoUrl: students.photoUrl, short: classes.shortName, section: sections.name, raisedBy: users.name })
    .from(requests)
    .innerJoin(requestTypes, eq(requestTypes.id, requests.typeId))
    .innerJoin(students, eq(students.id, requests.studentId))
    .leftJoin(sections, eq(sections.id, requests.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(users, eq(users.id, requests.raisedBy))
    .where(
      and(
        eq(requests.schoolId, schoolId),
        eq(requests.studentId, studentId),
        sessionId ? eq(requests.sessionId, sessionId) : undefined,
        after ? sql`(date_trunc('milliseconds', ${requests.createdAt}), ${requests.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(sql`date_trunc('milliseconds', ${requests.createdAt})`), desc(requests.id))
    .limit(limit);
  return rows.map((x) => listRow(x));
}

/**
 * One request with its thread. `viewer` decides what can be done: a parent of the child
 * (withdraw, reply) or a handler (review, decide, reply).
 */
export async function requestDetail(tx: Tx, schoolId: string, id: string, viewer: { kind: "family"; studentId: string } | { kind: "school"; perms: PermissionSet }) {
  const [x] = await tx
    .select({ r: requests, typeName: requestTypes.name, firstName: students.firstName, lastName: students.lastName, photoUrl: students.photoUrl, admissionNo: students.admissionNo, short: classes.shortName, section: sections.name, raisedBy: users.name, raisedMobile: users.mobile, file: files })
    .from(requests)
    .innerJoin(requestTypes, eq(requestTypes.id, requests.typeId))
    .innerJoin(students, eq(students.id, requests.studentId))
    .leftJoin(sections, eq(sections.id, requests.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(users, eq(users.id, requests.raisedBy))
    .leftJoin(files, eq(files.id, requests.fileId))
    .where(and(eq(requests.schoolId, schoolId), eq(requests.id, id)));
  if (!x) throw Errors.notFound("Request");
  if (viewer.kind === "family" && x.r.studentId !== viewer.studentId) throw Errors.notFound("Request");
  const handler = viewer.kind === "school" && canAct(viewer.perms, x.r);
  if (viewer.kind === "school" && !handler) throw Errors.forbidden("see this request");
  const [thread, relation, handlers] = await Promise.all([
    tx.select().from(requestComments).where(eq(requestComments.requestId, id)).orderBy(asc(requestComments.createdAt)),
    x.r.raisedBy
      ? tx
          .select({ relation: guardianLinks.relation })
          .from(guardianLinks)
          .where(and(eq(guardianLinks.studentId, x.r.studentId), eq(guardianLinks.userId, x.r.raisedBy)))
      : Promise.resolve([]),
    handlersOf(tx, schoolId, x.r),
  ]);
  const handlerNames = handlers.userIds.length && x.r.route === "class_teacher" && handlers.surface === "teacher" ? await tx.select({ name: users.name }).from(users).where(inArray(users.id, handlers.userIds)) : [];
  const open = OPEN.includes(x.r.status);
  return {
    ...listRow(x),
    admissionNo: x.admissionNo,
    details: x.r.details,
    decisionNote: x.r.decisionNote,
    relation: relation[0] ? RELATION_LABEL[relation[0].relation] : null,
    raisedMobile: handler ? x.raisedMobile : null,
    handledBy: x.r.route === "office" || !handlerNames.length ? "School office" : `Class teacher (${handlerNames.map((h) => h.name).join(", ")})`,
    file: x.file ? { name: x.file.name, type: x.file.mimeType, url: signedFileUrl(x.file.storageKey) } : null,
    thread: thread.map((c) => ({ id: c.id, side: c.side, kind: c.kind, status: c.status, body: c.body, author: c.authorName, at: c.createdAt.toISOString() })),
    can: {
      review: handler && x.r.status === "submitted",
      decide: handler && open ? DECISIONS[x.r.kind] : [],
      reply: open && (handler || viewer.kind === "family"),
      withdraw: viewer.kind === "family" && open,
    },
  };
}
export type RequestDetail = Awaited<ReturnType<typeof requestDetail>>;

/* ------------------------------------------------------------ reminders */

/**
 * Doc: "A reminder goes to the handler when a request waits longer than the school's
 * limit." One reminder per wait: it goes again only if another full wait passes.
 */
export async function remindWaiting(tx: Tx, schoolId: string, hours: number, now = new Date()) {
  const cutoff = new Date(now.getTime() - hours * 3600_000);
  const waiting = await tx
    .select({ r: requests, firstName: students.firstName, lastName: students.lastName, short: classes.shortName, section: sections.name })
    .from(requests)
    .innerJoin(students, eq(students.id, requests.studentId))
    .leftJoin(sections, eq(sections.id, requests.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(requests.schoolId, schoolId), inArray(requests.status, OPEN), lt(requests.lastActivityAt, cutoff), or(isNull(requests.remindedAt), lt(requests.remindedAt, cutoff))));
  const out: { request: typeof requests.$inferSelect; who: { surface: "teacher" | "admin"; userIds: string[] }; student: string; label: string | null }[] = [];
  for (const w of waiting) {
    const who = await handlersOf(tx, schoolId, w.r);
    await tx.update(requests).set({ remindedAt: now }).where(eq(requests.id, w.r.id));
    out.push({ request: w.r, who, student: fullName(w), label: w.short ? `${w.short}-${w.section}` : null });
  }
  return out;
}

/** Where a child is this session (for a request raised from the apps). */
export async function familyActorFor(tx: Tx, schoolId: string, userId: string, studentId: string): Promise<FamilyActor> {
  const rows = await tx.execute<{ session_id: string | null; section_id: string | null; name: string }>(sql`
    select cur.id as session_id, e.section_id, u.name
    from users u
    left join academic_sessions cur on cur.school_id = ${schoolId} and cur.status = 'current'
    left join enrollments e on e.session_id = cur.id and e.student_id = ${studentId} and e.status = 'active'
    where u.id = ${userId}
    limit 1`);
  const r = rows[0];
  return { schoolId, userId, name: r?.name ?? "Parent", studentId, sectionId: r?.section_id ?? null, sessionId: r?.session_id ?? null };
}

/** Kinds the office can approve from the list without opening each one. */
export const BULK_APPROVE_KINDS: RequestKind[] = ["leave", "certificate", "meeting"];

/**
 * Bulk action on the requests list: approve several open requests at once. Each one is decided on its
 * own (inside a savepoint), so one that can't be approved doesn't stop the rest. Profile corrections
 * change a child's record and questions need an answer, so those are left to be opened one by one.
 */
export async function approveMany(tx: Tx, actor: SchoolActor, ids: string[], today: string) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw Errors.validation("Choose at least one request.");
  if (unique.length > 100) throw Errors.validation("Approve at most 100 requests at a time.");
  const rows = await tx.select({ id: requests.id, kind: requests.kind, status: requests.status }).from(requests).where(and(eq(requests.schoolId, actor.schoolId), inArray(requests.id, unique)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const approved: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of unique) {
    const r = byId.get(id);
    if (!r) skipped.push({ id, reason: "Not found" });
    else if (!OPEN.includes(r.status)) skipped.push({ id, reason: `Already ${STATUS_LABEL[r.status].toLowerCase()}` });
    else if (!BULK_APPROVE_KINDS.includes(r.kind)) skipped.push({ id, reason: r.kind === "query" ? "Questions need an answer" : "Profile corrections need a look one by one" });
    else {
      try {
        await tx.transaction((sp) => decide(sp, actor, id, { decision: "approve" }, today));
        approved.push(id);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        skipped.push({ id, reason: e.message });
      }
    }
  }
  return { approved, skipped };
}
