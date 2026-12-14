import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { users } from "@/server/core/identity/schema";
import { maskMobile } from "@/server/core/identity/crypto";
import { files } from "@/server/core/files/schema";
import { photoSrc, saveFile, signedFileUrl } from "@/server/core/files";
import { notify } from "@/server/core/notifications";
import { getSettings } from "@/server/core/settings";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { enrollStudent, withdrawStudent } from "@/server/core/academics/enrollment";
import { friendlyDbError, heldInSection, record, shiftDate, type AcademicActor } from "@/server/core/academics/common";
import { todayISO } from "@/lib/dates";
import { fullName, linkGuardian, listGuardians, type GuardianInput } from "./guardians";
import { guardianLinks, studentDocuments, students } from "./schema";

export type StudentRow = typeof students.$inferSelect;
export type Actor = AcademicActor;

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

/* ------------------------------------------------------------------ photos */

/** Photos are stored as private files ("file:<key>") and shown through short-lived signed links. */
export { photoSrc };

/* --------------------------------------------------------- contact privacy */

/**
 * Who may see guardian phone numbers: school-wide holders of
 * `guardians.contact`, and — unless the school hides them — teachers of the
 * child's section.
 */
export function contactVisibility(perms: { schoolWide(k: string): boolean; can(k: string, t?: { sectionId?: string | null }): boolean }, hideFromTeachers: boolean) {
  if (perms.schoolWide("guardians.contact")) return () => true;
  if (hideFromTeachers) return () => false;
  return (sectionId: string | null) => !!sectionId && perms.can("guardians.contact", { sectionId });
}

/* -------------------------------------------------------------------- list */

export type StudentFilters = {
  q?: string;
  classId?: string;
  sectionId?: string;
  status?: "active" | "left" | "alumni" | "unplaced";
  page?: number;
  pageSize?: number;
};

/** The enrollment that places each student in a session (the active one, else where they finished). */
function placementIn(tx: Tx, sessionId: string) {
  return tx
    .selectDistinctOn([enrollments.studentId], {
      studentId: enrollments.studentId,
      sectionId: enrollments.sectionId,
      rollNumber: enrollments.rollNumber,
      status: enrollments.status,
    })
    .from(enrollments)
    .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
    .where(and(eq(enrollments.sessionId, sessionId), heldInSection(enrollments, academicSessions.endDate)))
    .orderBy(enrollments.studentId, sql`(${enrollments.status} = 'active') desc`, desc(enrollments.fromDate))
    .as("p");
}

function searchFilter(q: string): SQL | undefined {
  const term = q.trim();
  if (!term) return undefined;
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
  const digits = term.replace(/\D/g, "");
  return or(
    ilike(sql`${students.firstName} || ' ' || coalesce(${students.lastName}, '')`, like),
    ilike(students.admissionNo, like),
    digits.length >= 4
      ? sql`exists (select 1 from ${guardianLinks} gl join ${users} u on u.id = gl.user_id where gl.student_id = ${students.id} and gl.closed_at is null and u.mobile like ${`%${digits}%`})`
      : undefined,
  );
}

/**
 * The student register for one session. `scope` narrows it to the sections a
 * person may see ("all" for school-wide `students.view`).
 */
export async function listStudents(tx: Tx, schoolId: string, sessionId: string | null, scope: "all" | string[], f: StudentFilters = {}) {
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 5000);
  const page = Math.max(f.page ?? 1, 1);
  const p = sessionId ? placementIn(tx, sessionId) : null;
  const status = f.status ?? "active";

  const where: (SQL | undefined)[] = [eq(students.schoolId, schoolId), isNull(students.deletedAt)];
  if (status === "unplaced") where.push(eq(students.status, "active"), p ? isNull(p.sectionId) : undefined);
  else where.push(eq(students.status, status));
  if (f.q) where.push(searchFilter(f.q));
  if (p && f.sectionId) where.push(eq(p.sectionId, f.sectionId));
  if (p && f.classId && !f.sectionId) where.push(eq(sections.classId, f.classId));
  if (scope !== "all") {
    if (!p || !scope.length) return { rows: [], total: 0, page, pageSize };
    where.push(inArray(p.sectionId, scope));
  }

  const base = tx
    .select({
      id: students.id,
      admissionNo: students.admissionNo,
      firstName: students.firstName,
      lastName: students.lastName,
      gender: students.gender,
      dateOfBirth: students.dateOfBirth,
      photoUrl: students.photoUrl,
      status: students.status,
      leftAt: students.leftAt,
      sectionId: p ? p.sectionId : sql<string | null>`null`,
      rollNumber: p ? p.rollNumber : sql<number | null>`null`,
      classLabel: sql<string | null>`case when ${sections.id} is null then null else ${classes.shortName} || '-' || ${sections.name} end`,
      classOrder: classes.displayOrder,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(students);
  const joined = p
    ? base
        .leftJoin(p, eq(p.studentId, students.id))
        .leftJoin(sections, eq(sections.id, p.sectionId))
        .leftJoin(classes, eq(classes.id, sections.classId))
    : base.leftJoin(sections, sql`false`).leftJoin(classes, sql`false`);
  const rows = await joined
    .where(and(...where))
    .orderBy(sql`${classes.displayOrder} nulls last`, asc(sections.name), sql`${p ? p.rollNumber : sql`null`} nulls last`, asc(students.firstName), asc(students.lastName))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const ids = rows.map((r) => r.id);
  const guardians = ids.length
    ? await tx
        .select({ studentId: guardianLinks.studentId, name: sql<string>`coalesce(${guardianLinks.guardianName}, ${users.name})`, relation: guardianLinks.relation, mobile: users.mobile, isPrimary: guardianLinks.isPrimary, lastLoginAt: users.lastLoginAt })
        .from(guardianLinks)
        .innerJoin(users, eq(users.id, guardianLinks.userId))
        .where(and(inArray(guardianLinks.studentId, ids), isNull(guardianLinks.closedAt)))
        .orderBy(desc(guardianLinks.isPrimary))
    : [];
  const byStudent = new Map<string, typeof guardians>();
  for (const g of guardians) byStudent.set(g.studentId, [...(byStudent.get(g.studentId) ?? []), g]);

  return {
    rows: rows.map(({ total: _t, ...r }) => {
      void _t;
      const gs = byStudent.get(r.id) ?? [];
      return { ...r, name: fullName(r), photo: photoSrc(r.photoUrl), guardian: gs[0] ?? null, guardianCount: gs.length, appActive: gs.some((g) => g.lastLoginAt) };
    }),
    total: rows[0]?.total ?? 0,
    page,
    pageSize,
  };
}

export type StudentListRow = Awaited<ReturnType<typeof listStudents>>["rows"][number];

/** Every current guardian of these students (for exports and rosters). */
export async function guardiansOf(tx: Tx, schoolId: string, studentIds: string[]) {
  if (!studentIds.length) return new Map<string, { relation: string; name: string; mobile: string | null; isPrimary: boolean }[]>();
  const rows = await tx
    .select({ studentId: guardianLinks.studentId, relation: guardianLinks.relation, name: sql<string>`coalesce(${guardianLinks.guardianName}, ${users.name})`, mobile: users.mobile, isPrimary: guardianLinks.isPrimary })
    .from(guardianLinks)
    .innerJoin(users, eq(users.id, guardianLinks.userId))
    .where(and(eq(guardianLinks.schoolId, schoolId), inArray(guardianLinks.studentId, studentIds), isNull(guardianLinks.closedAt)))
    .orderBy(desc(guardianLinks.isPrimary), asc(guardianLinks.relation));
  const out = new Map<string, { relation: string; name: string; mobile: string | null; isPrimary: boolean }[]>();
  for (const { studentId, ...g } of rows) out.set(studentId, [...(out.get(studentId) ?? []), g]);
  return out;
}

/** Counts for the status tabs. */
export async function studentCounts(tx: Tx, schoolId: string, sessionId: string | null, scope: "all" | string[]) {
  if (scope !== "all") {
    if (!sessionId || !scope.length) return { active: 0, left: 0, alumni: 0, unplaced: 0 };
    const p = placementIn(tx, sessionId);
    const rows = await tx
      .select({ status: students.status, n: count() })
      .from(students)
      .innerJoin(p, eq(p.studentId, students.id))
      .where(and(eq(students.schoolId, schoolId), isNull(students.deletedAt), inArray(p.sectionId, scope)))
      .groupBy(students.status);
    const m = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    return { active: m.active ?? 0, left: m.left ?? 0, alumni: m.alumni ?? 0, unplaced: 0 };
  }
  const rows = await tx
    .select({ status: students.status, n: count() })
    .from(students)
    .where(and(eq(students.schoolId, schoolId), isNull(students.deletedAt)))
    .groupBy(students.status);
  const m = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  let unplaced = 0;
  if (sessionId) {
    const [u] = await tx
      .select({ n: count() })
      .from(students)
      .where(
        and(
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          isNull(students.deletedAt),
          sql`not exists (select 1 from ${enrollments} e where e.student_id = ${students.id} and e.session_id = ${sessionId} and e.status = 'active')`,
        ),
      );
    unplaced = u?.n ?? 0;
  }
  return { active: m.active ?? 0, left: m.left ?? 0, alumni: m.alumni ?? 0, unplaced };
}

/* ----------------------------------------------------------------- profile */

export async function getStudent(tx: Tx, schoolId: string, studentId: string) {
  const [s] = await tx.select().from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, studentId), isNull(students.deletedAt)));
  return s ?? null;
}

/** Every class the student has been in, newest first. */
export async function classHistory(tx: Tx, schoolId: string, studentId: string) {
  return tx
    .select({
      id: enrollments.id,
      sessionId: academicSessions.id,
      sessionName: academicSessions.name,
      sessionStatus: academicSessions.status,
      sectionId: sections.id,
      label: sql<string>`${classes.shortName} || '-' || ${sections.name}`,
      className: classes.name,
      rollNumber: enrollments.rollNumber,
      fromDate: enrollments.fromDate,
      toDate: enrollments.toDate,
      status: enrollments.status,
      outcome: enrollments.outcome,
    })
    .from(enrollments)
    .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId)))
    .orderBy(desc(academicSessions.startDate), desc(enrollments.fromDate));
}

/** Brothers and sisters: other students who share an active guardian. */
export async function siblingsOf(tx: Tx, schoolId: string, studentId: string) {
  const rows = await tx.execute<{ id: string; first_name: string; last_name: string | null; photo_url: string | null; status: string }>(sql`
    select distinct s.id, s.first_name, s.last_name, s.photo_url, s.status
    from ${guardianLinks} mine
    join ${guardianLinks} theirs on theirs.user_id = mine.user_id and theirs.student_id <> mine.student_id and theirs.school_id = mine.school_id and theirs.closed_at is null
    join ${students} s on s.id = theirs.student_id and s.deleted_at is null
    where mine.school_id = ${schoolId} and mine.student_id = ${studentId} and mine.closed_at is null`);
  return rows.map((r) => ({ id: r.id, name: fullName({ firstName: r.first_name, lastName: r.last_name }), photo: photoSrc(r.photo_url), status: r.status }));
}

export async function listDocuments(tx: Tx, schoolId: string, studentId: string) {
  const rows = await tx
    .select({ id: studentDocuments.id, title: studentDocuments.title, createdAt: studentDocuments.createdAt, name: files.name, mimeType: files.mimeType, sizeBytes: files.sizeBytes, storageKey: files.storageKey })
    .from(studentDocuments)
    .innerJoin(files, eq(files.id, studentDocuments.fileId))
    .where(and(eq(studentDocuments.schoolId, schoolId), eq(studentDocuments.studentId, studentId)))
    .orderBy(desc(studentDocuments.createdAt));
  return rows.map(({ storageKey, ...r }) => ({ ...r, url: signedFileUrl(storageKey) }));
}

export async function getStudentProfile(tx: Tx, schoolId: string, studentId: string) {
  const student = await getStudent(tx, schoolId, studentId);
  if (!student) return null;
  const [history, guardians, siblings, documents, session] = await Promise.all([
    classHistory(tx, schoolId, studentId),
    listGuardians(tx, schoolId, studentId),
    siblingsOf(tx, schoolId, studentId),
    listDocuments(tx, schoolId, studentId),
    getCurrentSession(tx, schoolId),
  ]);
  const current = history.find((h) => h.sessionId === session?.id && h.status === "active") ?? null;
  return { student: { ...student, name: fullName(student), photo: photoSrc(student.photoUrl) }, current, history, guardians, siblings, documents, session };
}

export type StudentProfile = NonNullable<Awaited<ReturnType<typeof getStudentProfile>>>;

/* -------------------------------------------------------- admission number */

/** Next admission number in the school's own pattern (SA240012 → SA240013). */
export async function suggestAdmissionNo(tx: Tx, schoolId: string) {
  const [latest] = await tx.select({ no: students.admissionNo }).from(students).where(eq(students.schoolId, schoolId)).orderBy(desc(students.createdAt), desc(students.admissionNo)).limit(1);
  const m = latest ? /^(.*?)(\d+)$/.exec(latest.no) : null;
  if (!m) return `${new Date().getFullYear()}0001`;
  const prefix = m[1];
  const rows = await tx
    .select({ no: students.admissionNo })
    .from(students)
    .where(and(eq(students.schoolId, schoolId), sql`${students.admissionNo} like ${`${prefix.replace(/[%_\\]/g, "\\$&")}%`}`));
  let max = 0;
  let width = m[2].length;
  for (const r of rows) {
    const x = /^(.*?)(\d+)$/.exec(r.no);
    if (x && x[1] === prefix) {
      max = Math.max(max, Number(x[2]));
      width = Math.max(width, x[2].length);
    }
  }
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
}

/* ------------------------------------------------------------------ writes */

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => v || null);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2015-08-21");

export const studentDetails = z.object({
  firstName: z.string().trim().min(1, "Enter the first name").max(60),
  lastName: optionalText,
  gender: z.enum(["male", "female", "other"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable().optional(),
  addressLine: optionalText,
  city: optionalText,
  state: optionalText,
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "PIN code has 6 digits")
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  admissionDate: isoDate.nullable().optional(),
});
export type StudentDetails = z.input<typeof studentDetails>;

function checkDob(dob: string | null | undefined) {
  if (!dob) return;
  const today = todayISO();
  if (dob >= today) throw Errors.validation("Date of birth must be in the past.");
  const years = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
  if (years < 1 || years > 30) throw Errors.validation("Check the date of birth — the age looks wrong for a school student.");
}

export const admitInput = studentDetails.extend({
  admissionNo: z.string().trim().max(30).optional().nullable(),
  sectionId: z.string().uuid().nullable().optional(),
  rollNumber: z.number().int().positive().nullable().optional(),
  guardians: z
    .array(
      z.object({
        relation: z.enum(["father", "mother", "guardian"]),
        name: z.string().trim().min(2, "Enter the guardian's name").max(80),
        mobile: z.string().trim().min(10, "Enter a 10-digit mobile number"),
        occupation: optionalText,
        isPrimary: z.boolean().optional(),
      }),
    )
    .max(4),
});
export type AdmitInput = z.input<typeof admitInput>;

function parse<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const r = schema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw Errors.validation(first?.message ?? "Some fields are missing or invalid.", r.error.flatten().fieldErrors);
  }
  return r.data;
}

/**
 * Admit a student: profile, class placement and parent logins in one step.
 * Parents get a VPS account for their mobile number (or their existing one —
 * one login for all their children) and a welcome message.
 */
export async function admitStudent(tx: Tx, actor: Actor, raw: AdmitInput, opts: { notifyParents?: boolean; silent?: boolean } = {}) {
  const input = parse(admitInput, raw);
  checkDob(input.dateOfBirth);
  const mobiles = input.guardians.map((g) => g.mobile.replace(/\D/g, "").slice(-10));
  if (new Set(mobiles).size !== mobiles.length) throw Errors.validation("Two guardians have the same mobile number.");
  const admissionNo = input.admissionNo?.trim() || (await suggestAdmissionNo(tx, actor.schoolId));

  let student: StudentRow;
  try {
    [student] = await tx
      .insert(students)
      .values({
        schoolId: actor.schoolId,
        admissionNo,
        firstName: input.firstName,
        lastName: input.lastName,
        gender: input.gender ?? null,
        dateOfBirth: input.dateOfBirth ?? null,
        bloodGroup: input.bloodGroup ?? null,
        addressLine: input.addressLine,
        city: input.city,
        state: input.state,
        pincode: input.pincode ?? null,
        admissionDate: input.admissionDate ?? todayISO(),
      })
      .returning();
  } catch (err) {
    friendlyDbError(err, { duplicate: `Admission number ${admissionNo} is already used by another student.` });
  }

  if (input.sectionId)
    await enrollStudent(tx, actor, { studentId: student.id, sectionId: input.sectionId, fromDate: input.admissionDate ?? undefined, rollNumber: input.rollNumber ?? null }, { silent: opts.silent });

  const linked: { userId: string; createdAccount: boolean; mobile: string }[] = [];
  const hasPrimary = input.guardians.some((g) => g.isPrimary);
  for (const [i, g] of input.guardians.entries()) {
    const out = await linkGuardian(tx, actor, student.id, { ...g, isPrimary: hasPrimary ? !!g.isPrimary : i === 0 } as GuardianInput, { silent: true });
    linked.push({ ...out, mobile: mobiles[i] });
  }

  const name = fullName(student);
  if (!opts.silent)
    await record(tx, actor, "student.admitted", `Admitted ${name} (${admissionNo})`, {
      entity: "student",
      entityId: student.id,
      after: { admissionNo, guardians: input.guardians.map((g) => `${g.relation}: ${g.name} ${maskMobile(g.mobile.replace(/\D/g, "").slice(-10))}`) },
    });
  if (opts.notifyParents !== false && linked.length)
    await notify(
      tx,
      actor.schoolId,
      linked.map((l) => ({ userId: l.userId, studentId: student.id, mobile: l.mobile })),
      {
        audience: "family",
        type: "student.admitted",
        title: `${student.firstName} is now on the school app`,
        body: "Sign in with this mobile number to see attendance, homework, marks and notices.",
        tone: "success",
        link: "/family",
        sms: linked.some((l) => l.createdAccount),
      },
    );
  return { student, admissionNo, parentsCreated: linked.filter((l) => l.createdAccount).length, parentsLinked: linked.length };
}

export async function updateStudent(tx: Tx, actor: Actor, studentId: string, raw: StudentDetails & { admissionNo?: string }) {
  const input = parse(studentDetails.extend({ admissionNo: z.string().trim().min(1).max(30).optional() }), raw);
  checkDob(input.dateOfBirth);
  const before = await getStudent(tx, actor.schoolId, studentId);
  if (!before) throw Errors.notFound("Student");
  const all = {
    firstName: input.firstName,
    lastName: input.lastName,
    gender: input.gender ?? null,
    dateOfBirth: input.dateOfBirth ?? null,
    bloodGroup: input.bloodGroup ?? null,
    addressLine: input.addressLine ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    pincode: input.pincode ?? null,
    admissionDate: input.admissionDate ?? before.admissionDate,
    ...(input.admissionNo ? { admissionNo: input.admissionNo } : {}),
  };
  // Only the fields that were sent change; the rest keep their values.
  const sent = new Set(Object.keys(raw));
  const patch = Object.fromEntries(Object.entries(all).filter(([k]) => sent.has(k)));
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => (before as Record<string, unknown>)[k] !== v));
  if (!Object.keys(changed).length) return before;
  try {
    await tx.update(students).set(changed).where(eq(students.id, studentId));
  } catch (err) {
    friendlyDbError(err, { duplicate: `Admission number ${input.admissionNo} is already used by another student.` });
  }
  await record(tx, actor, "student.updated", `Updated ${fullName(before)}: ${Object.keys(changed).map(labelOf).join(", ")}`, {
    entity: "student",
    entityId: studentId,
    before: Object.fromEntries(Object.keys(changed).map((k) => [k, (before as Record<string, unknown>)[k]])),
    after: changed,
  });
  return { ...before, ...changed };
}

const FIELD_LABELS: Record<string, string> = {
  firstName: "first name",
  lastName: "last name",
  dateOfBirth: "date of birth",
  bloodGroup: "blood group",
  addressLine: "address",
  admissionNo: "admission no.",
  admissionDate: "admission date",
};
function labelOf(k: string) {
  return FIELD_LABELS[k] ?? k;
}

/** Move to another section of the current session from a date (keeps history). */
export async function moveStudents(tx: Tx, actor: Actor, studentIds: string[], sectionId: string, fromDate?: string) {
  for (const studentId of studentIds) await enrollStudent(tx, actor, { studentId, sectionId, fromDate });
  return studentIds.length;
}

/**
 * Close parent access when a child leaves: parents keep read-only access for
 * the school's chosen number of days (Settings → family.leaverAccessDays).
 */
export async function closeGuardianAccess(tx: Tx, schoolId: string, studentIds: string[], fromDate: string) {
  if (!studentIds.length) return;
  const { "family.leaverAccessDays": days } = await getSettings(tx, schoolId);
  await tx
    .update(guardianLinks)
    .set({ active: false, accessUntil: shiftDate(fromDate, Math.max(0, days)) })
    .where(and(eq(guardianLinks.schoolId, schoolId), inArray(guardianLinks.studentId, studentIds), eq(guardianLinks.active, true)));
}

export async function markLeft(tx: Tx, actor: Actor, input: { studentId: string; date: string; reason: string }) {
  await withdrawStudent(tx, actor, input);
  await closeGuardianAccess(tx, actor.schoolId, [input.studentId], input.date);
}

/** Undo a mistaken "left": the student is active again and parents regain full access. */
export async function readmitStudent(tx: Tx, actor: Actor, studentId: string) {
  const s = await getStudent(tx, actor.schoolId, studentId);
  if (!s) throw Errors.notFound("Student");
  if (s.status === "active") return;
  await tx.update(students).set({ status: "active", leftAt: null, leftReason: null }).where(eq(students.id, studentId));
  await tx
    .update(guardianLinks)
    .set({ active: true, accessUntil: null })
    .where(and(eq(guardianLinks.studentId, studentId), isNull(guardianLinks.closedAt)));
  await record(tx, actor, "student.readmitted", `${fullName(s)} is an active student again`, { entity: "student", entityId: studentId });
}

export async function setStudentPhoto(tx: Tx, actor: Actor, studentId: string, file: { name: string; type: string; data: Buffer }) {
  const s = await getStudent(tx, actor.schoolId, studentId);
  if (!s) throw Errors.notFound("Student");
  if (!file.type.startsWith("image/")) throw Errors.validation("Choose a photo (JPG, PNG or WebP).");
  const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: file.name, mimeType: file.type, data: file.data }).catch((e: Error) => {
    throw Errors.validation(e.message);
  });
  await tx.update(students).set({ photoUrl: `file:${saved.storageKey}` }).where(eq(students.id, studentId));
  await record(tx, actor, "student.photo", `Updated the photo of ${fullName(s)}`, { entity: "student", entityId: studentId });
}

export async function addDocument(tx: Tx, actor: Actor, studentId: string, title: string, file: { name: string; type: string; data: Buffer }) {
  const s = await getStudent(tx, actor.schoolId, studentId);
  if (!s) throw Errors.notFound("Student");
  const t = title.trim() || file.name;
  const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: file.name, mimeType: file.type, data: file.data }).catch((e: Error) => {
    throw Errors.validation(e.message);
  });
  await tx.insert(studentDocuments).values({ schoolId: actor.schoolId, studentId, fileId: saved.id, title: t.slice(0, 120) });
  await record(tx, actor, "student.document_added", `Added “${t}” to ${fullName(s)}'s documents`, { entity: "student", entityId: studentId });
}

export async function removeDocument(tx: Tx, actor: Actor, documentId: string) {
  const [doc] = await tx
    .select({ id: studentDocuments.id, title: studentDocuments.title, studentId: studentDocuments.studentId })
    .from(studentDocuments)
    .where(and(eq(studentDocuments.schoolId, actor.schoolId), eq(studentDocuments.id, documentId)));
  if (!doc) throw Errors.notFound("Document");
  await tx.delete(studentDocuments).where(eq(studentDocuments.id, documentId));
  await record(tx, actor, "student.document_removed", `Removed “${doc.title}”`, { entity: "student", entityId: doc.studentId });
}

/** Class teacher of a section (name and photo) — shown to parents and on rosters. */
export async function classTeacherOf(tx: Tx, schoolId: string, sectionId: string) {
  const [r] = await tx.execute<{ name: string; photo_url: string | null }>(sql`
    select u.name, coalesce(st.photo_url, u.photo_url) as photo_url
    from teacher_assignments ta
    join staff st on st.id = ta.staff_id and st.status = 'active'
    join users u on u.id = st.user_id
    where ta.school_id = ${schoolId} and ta.section_id = ${sectionId} and ta.subject_id is null and ta.status = 'active'
    limit 1`);
  return r ? { name: r.name, photo: photoSrc(r.photo_url) } : null;
}

/** How many students each section holds (for "My classes"). */
export async function sectionCounts(tx: Tx, schoolId: string, sectionIds: string[]) {
  if (!sectionIds.length) return new Map<string, number>();
  const rows = await tx
    .select({ sectionId: enrollments.sectionId, n: count() })
    .from(enrollments)
    .where(and(eq(enrollments.schoolId, schoolId), inArray(enrollments.sectionId, sectionIds), eq(enrollments.status, "active")))
    .groupBy(enrollments.sectionId);
  return new Map(rows.map((r) => [r.sectionId, r.n]));
}

/** Sections of a session, for pickers ("6-A · Class 6"). */
export async function sectionOptions(tx: Tx, schoolId: string, sessionId: string) {
  return tx
    .select({ id: sections.id, label: sql<string>`${classes.shortName} || '-' || ${sections.name}`, classId: classes.id, className: classes.name })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
}

/** Is any other active student using this admission number? (live check in the admit form) */
export async function admissionNoTaken(tx: Tx, schoolId: string, admissionNo: string, exceptId?: string) {
  const [r] = await tx
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.schoolId, schoolId), eq(students.admissionNo, admissionNo.trim()), exceptId ? ne(students.id, exceptId) : undefined));
  return !!r;
}
