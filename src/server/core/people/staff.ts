import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { refreshTokens, users } from "@/server/core/identity/schema";
import { maskMobile, normalizeMobile } from "@/server/core/identity/crypto";
import { notify } from "@/server/core/notifications";
import { saveFile } from "@/server/core/files";
import { roles, userRoles } from "@/server/core/rbac/schema";
import { assertSomeoneManagesRoles, setStaffRoles } from "@/server/core/rbac/manage";
import { academicSessions, classes, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { friendlyDbError } from "@/server/core/academics/common";
import { todayISO } from "@/lib/dates";
import { photoSrc } from "./students";
import { staff } from "./schema";

export type StaffActor = { schoolId: string; userId: string; name: string; ip?: string | null };

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => v || null);

export const staffDetails = z.object({
  name: z.string().trim().min(2, "Enter the full name").max(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Check the email address")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  employeeNo: z.string().trim().max(30).optional().nullable(),
  designation: z.string().trim().min(2, "Enter a designation, e.g. Teacher").max(60),
  department: optionalText,
  qualifications: optionalText,
  joiningDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  gender: z.enum(["male", "female", "other"]).nullable().optional(),
});
export const addStaffInput = staffDetails.extend({ mobile: z.string().trim().min(10, "Enter a 10-digit mobile number"), roleIds: z.array(z.string().uuid()).optional() });
export type StaffDetails = z.input<typeof staffDetails>;
export type AddStaffInput = z.input<typeof addStaffInput>;

function parse<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const r = schema.safeParse(raw);
  if (!r.success) throw Errors.validation(r.error.issues[0]?.message ?? "Some fields are missing or invalid.", r.error.flatten().fieldErrors);
  return r.data;
}

const DESIGNATIONS = ["Principal", "Vice Principal", "Coordinator", "Teacher", "PRT", "TGT", "PGT", "Office Staff", "Accountant", "Librarian", "Lab Assistant", "Counsellor", "Sports Teacher"];
export { DESIGNATIONS };

/* ------------------------------------------------------------------ reads */

export type StaffFilters = { q?: string; status?: "active" | "inactive"; roleId?: string };

export async function listStaff(tx: Tx, schoolId: string, sessionId: string | null, f: StaffFilters = {}) {
  const where: (SQL | undefined)[] = [eq(staff.schoolId, schoolId), isNull(staff.deletedAt), eq(staff.status, f.status ?? "active")];
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    const digits = f.q.replace(/\D/g, "");
    where.push(or(ilike(users.name, like), ilike(staff.employeeNo, like), ilike(staff.designation, like), ilike(staff.department, like), digits.length >= 4 ? ilike(users.mobile, `%${digits}%`) : undefined));
  }
  if (f.roleId) where.push(sql`exists (select 1 from ${userRoles} ur where ur.school_id = ${schoolId} and ur.user_id = ${staff.userId} and ur.role_id = ${f.roleId})`);
  const rows = await tx
    .select({
      id: staff.id,
      userId: users.id,
      name: users.name,
      mobile: users.mobile,
      email: users.email,
      employeeNo: staff.employeeNo,
      designation: staff.designation,
      department: staff.department,
      status: staff.status,
      photoUrl: sql<string | null>`coalesce(${staff.photoUrl}, ${users.photoUrl})`,
      lastLoginAt: users.lastLoginAt,
      joiningDate: staff.joiningDate,
    })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(...where))
    .orderBy(asc(users.name));

  const userIds = rows.map((r) => r.userId);
  const staffIds = rows.map((r) => r.id);
  const [roleRows, teachRows] = await Promise.all([
    userIds.length
      ? tx
          .select({ userId: userRoles.userId, id: roles.id, name: roles.name, color: roles.color })
          .from(userRoles)
          .innerJoin(roles, eq(roles.id, userRoles.roleId))
          .where(and(eq(userRoles.schoolId, schoolId), inArray(userRoles.userId, userIds)))
          .orderBy(asc(roles.name))
      : [],
    sessionId && staffIds.length
      ? tx
          .select({ staffId: teacherAssignments.staffId, subjectId: teacherAssignments.subjectId, label: sql<string>`${classes.shortName} || '-' || ${sections.name}`, subject: subjects.name })
          .from(teacherAssignments)
          .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
          .innerJoin(classes, eq(classes.id, sections.classId))
          .leftJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
          .where(and(eq(teacherAssignments.sessionId, sessionId), eq(teacherAssignments.status, "active"), inArray(teacherAssignments.staffId, staffIds)))
          .orderBy(asc(classes.displayOrder), asc(sections.name))
      : [],
  ]);
  return rows.map((r) => {
    const teach = teachRows.filter((t) => t.staffId === r.id);
    return {
      ...r,
      photo: photoSrc(r.photoUrl),
      roles: roleRows.filter((x) => x.userId === r.userId).map((x) => ({ id: x.id, name: x.name, color: x.color })),
      classTeacherOf: teach.filter((t) => !t.subjectId).map((t) => t.label),
      periodsTaught: teach.filter((t) => t.subjectId).length,
      subjects: [...new Set(teach.filter((t) => t.subject).map((t) => t.subject!))],
    };
  });
}

export type StaffListRow = Awaited<ReturnType<typeof listStaff>>[number];

export async function staffCounts(tx: Tx, schoolId: string) {
  const rows = await tx
    .select({ status: staff.status, n: sql<number>`count(*)::int` })
    .from(staff)
    .where(and(eq(staff.schoolId, schoolId), isNull(staff.deletedAt)))
    .groupBy(staff.status);
  const m = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return { active: m.active ?? 0, inactive: m.inactive ?? 0 };
}

export async function getStaffProfile(tx: Tx, schoolId: string, staffId: string, sessionId: string | null) {
  const [row] = await tx
    .select({ staff, user: { id: users.id, name: users.name, mobile: users.mobile, email: users.email, photoUrl: users.photoUrl, lastLoginAt: users.lastLoginAt, mobileVerifiedAt: users.mobileVerifiedAt } })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), eq(staff.id, staffId), isNull(staff.deletedAt)));
  if (!row) return null;
  const [roleRows, teaching] = await Promise.all([
    tx
      .select({ id: roles.id, name: roles.name, color: roles.color, systemKey: roles.systemKey })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, row.user.id)))
      .orderBy(asc(roles.name)),
    sessionId
      ? tx
          .select({
            sectionId: sections.id,
            label: sql<string>`${classes.shortName} || '-' || ${sections.name}`,
            subjectId: subjects.id,
            subject: subjects.name,
            color: subjects.color,
            status: teacherAssignments.status,
          })
          .from(teacherAssignments)
          .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
          .innerJoin(classes, eq(classes.id, sections.classId))
          .leftJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
          .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.staffId, staffId), eq(teacherAssignments.sessionId, sessionId)))
          .orderBy(asc(classes.displayOrder), asc(sections.name), asc(subjects.name))
      : [],
  ]);
  return {
    ...row,
    photo: photoSrc(row.staff.photoUrl ?? row.user.photoUrl),
    roles: roleRows,
    classTeacherOf: teaching.filter((t) => !t.subjectId),
    subjects: teaching.filter((t) => t.subjectId),
  };
}

export type StaffProfile = NonNullable<Awaited<ReturnType<typeof getStaffProfile>>>;

export async function suggestEmployeeNo(tx: Tx, schoolId: string) {
  const rows = await tx.select({ no: staff.employeeNo }).from(staff).where(eq(staff.schoolId, schoolId)).orderBy(desc(staff.createdAt));
  const m = rows[0] ? /^(.*?)(\d+)$/.exec(rows[0].no) : null;
  if (!m) return "EMP001";
  let max = 0;
  let width = m[2].length;
  for (const r of rows) {
    const x = /^(.*?)(\d+)$/.exec(r.no);
    if (x && x[1] === m[1]) {
      max = Math.max(max, Number(x[2]));
      width = Math.max(width, x[2].length);
    }
  }
  return `${m[1]}${String(max + 1).padStart(width, "0")}`;
}

/* ----------------------------------------------------------------- writes */

async function record(tx: Tx, actor: StaffActor, action: string, entityId: string, summary: string, extra: { before?: unknown; after?: unknown; reason?: string } = {}) {
  await audit(tx, { schoolId: actor.schoolId, actorId: actor.userId, actorName: actor.name, surface: "admin", action, entity: "staff", entityId, summary, ...extra, ip: actor.ip });
}

/**
 * Add a staff member. Their login is their mobile number — an existing VPS
 * account is reused (a teacher at two schools has one login). New staff get
 * the Teacher role unless roles are chosen.
 */
export async function addStaff(tx: Tx, actor: StaffActor, raw: AddStaffInput, opts: { notify?: boolean; silent?: boolean } = {}) {
  const input = parse(addStaffInput, raw);
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation(`${input.mobile} is not a valid 10-digit mobile number.`);

  let [user] = await tx.select().from(users).where(eq(users.mobile, mobile));
  const reusedAccount = !!user;
  if (user) {
    const [already] = await tx.select({ id: staff.id, status: staff.status }).from(staff).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.userId, user.id), isNull(staff.deletedAt)));
    if (already)
      throw Errors.conflict(
        "ALREADY_STAFF",
        already.status === "inactive" ? `${user.name} is already on your staff list but deactivated. Reactivate them instead.` : `${user.name} (${maskMobile(mobile)}) is already on your staff list.`,
      );
    if (input.email && !user.email) {
      const [emailTaken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email));
      if (!emailTaken) await tx.update(users).set({ email: input.email }).where(eq(users.id, user.id));
    }
  } else {
    if (input.email) {
      const [emailTaken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email));
      if (emailTaken) throw Errors.conflict("EMAIL_TAKEN", "This email is already used by another VPS account. Leave it blank or use another.");
    }
    [user] = await tx.insert(users).values({ mobile, name: input.name, email: input.email ?? null }).returning();
  }

  const employeeNo = input.employeeNo?.trim() || (await suggestEmployeeNo(tx, actor.schoolId));
  let member: typeof staff.$inferSelect;
  const values = {
    employeeNo,
    designation: input.designation,
    department: input.department,
    qualifications: input.qualifications,
    joiningDate: input.joiningDate ?? todayISO(),
    gender: input.gender ?? null,
  };
  try {
    // A previously removed membership is brought back (keeping its history) rather than duplicated.
    const [removed] = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.userId, user.id)));
    [member] = removed
      ? await tx.update(staff).set({ ...values, status: "active", deletedAt: null }).where(eq(staff.id, removed.id)).returning()
      : await tx.insert(staff).values({ schoolId: actor.schoolId, userId: user.id, ...values }).returning();
  } catch (err) {
    friendlyDbError(err, { duplicate: `Employee number ${employeeNo} is already used by someone else.` });
  }

  let roleIds = input.roleIds ?? [];
  if (!roleIds.length) {
    const [teacher] = await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.schoolId, actor.schoolId), eq(roles.systemKey, "teacher")));
    if (teacher) roleIds = [teacher.id];
  }
  if (roleIds.length) {
    const valid = await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.schoolId, actor.schoolId), inArray(roles.id, roleIds)));
    if (valid.length !== new Set(roleIds).size) throw Errors.validation("One of the roles no longer exists. Refresh and try again.");
    await tx
      .insert(userRoles)
      .values([...new Set(roleIds)].map((roleId) => ({ schoolId: actor.schoolId, userId: user.id, roleId })))
      .onConflictDoNothing();
  }

  if (!opts.silent) await record(tx, actor, "staff.added", member.id, `Added ${input.name} (${employeeNo}) as ${input.designation}`, { after: { mobile: maskMobile(mobile), designation: input.designation } });
  if (opts.notify !== false)
    await notify(tx, actor.schoolId, [{ userId: user.id, mobile }], {
      audience: "teacher",
      type: "staff.added",
      title: "Welcome to the school app",
      body: "Open the Teacher app and sign in with this mobile number to see your classes.",
      tone: "success",
      link: "/teacher",
      sms: true,
    });
  return { staff: member, userId: user.id, reusedAccount };
}

export async function updateStaff(tx: Tx, actor: StaffActor, staffId: string, raw: StaffDetails) {
  const input = parse(staffDetails, raw);
  const [row] = await tx.select({ staff, name: users.name, email: users.email }).from(staff).innerJoin(users, eq(users.id, staff.userId)).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, staffId)));
  if (!row) throw Errors.notFound("Staff member");
  const patch = {
    employeeNo: input.employeeNo?.trim() || row.staff.employeeNo,
    designation: input.designation,
    department: input.department,
    qualifications: input.qualifications,
    joiningDate: input.joiningDate ?? row.staff.joiningDate,
    gender: input.gender ?? null,
  };
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => (row.staff as Record<string, unknown>)[k] !== v));
  try {
    if (Object.keys(changed).length) await tx.update(staff).set(changed).where(eq(staff.id, staffId));
  } catch (err) {
    friendlyDbError(err, { duplicate: `Employee number ${patch.employeeNo} is already used by someone else.` });
  }
  // The name and email belong to the person's account. A school may set them
  // only for someone who has never signed in (their own profile wins after).
  const [u] = await tx.select().from(users).where(eq(users.id, row.staff.userId));
  const userPatch: Partial<typeof users.$inferInsert> = {};
  if (input.name !== u.name && !u.lastLoginAt) userPatch.name = input.name;
  if ((input.email ?? null) !== u.email && !u.lastLoginAt) {
    if (input.email) {
      const [taken] = await tx.select({ id: users.id }).from(users).where(and(eq(users.email, input.email), ne(users.id, u.id)));
      if (taken) throw Errors.conflict("EMAIL_TAKEN", "This email is already used by another VPS account.");
    }
    userPatch.email = input.email ?? null;
  }
  if (Object.keys(userPatch).length) await tx.update(users).set(userPatch).where(eq(users.id, u.id));
  const all = { ...changed, ...userPatch };
  if (Object.keys(all).length)
    await record(tx, actor, "staff.updated", staffId, `Updated ${row.name}: ${Object.keys(all).join(", ")}`, {
      before: Object.fromEntries(Object.keys(changed).map((k) => [k, (row.staff as Record<string, unknown>)[k]])),
      after: all,
    });
  return { nameLocked: input.name !== u.name && !!u.lastLoginAt };
}

/**
 * Deactivate: the person can no longer sign in to this school, is signed out
 * of it now, and is removed from this year's and next year's teaching
 * assignments (history is kept). Their account and other schools are untouched.
 */
export async function setStaffStatus(tx: Tx, actor: StaffActor, staffId: string, status: "active" | "inactive", reason?: string) {
  const [row] = await tx.select({ staff, name: users.name }).from(staff).innerJoin(users, eq(users.id, staff.userId)).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, staffId), isNull(staff.deletedAt)));
  if (!row) throw Errors.notFound("Staff member");
  if (row.staff.status === status) return { removedAssignments: 0, signedOut: 0 };
  if (status === "inactive") {
    if (row.staff.userId === actor.userId) throw Errors.conflict("SELF_DEACTIVATE", "You can't deactivate yourself. Ask another admin.");
    if (!reason || reason.trim().length < 3) throw Errors.validation("Give a short reason, e.g. Resigned on 30 June.");
  }
  await tx.update(staff).set({ status }).where(eq(staff.id, staffId));
  let removedAssignments = 0;
  let signedOut = 0;
  if (status === "inactive") {
    await assertSomeoneManagesRoles(tx, actor.schoolId);
    const open = await tx
      .select({ id: academicSessions.id })
      .from(academicSessions)
      .where(and(eq(academicSessions.schoolId, actor.schoolId), inArray(academicSessions.status, ["current", "upcoming"])));
    if (open.length) {
      const removed = await tx
        .delete(teacherAssignments)
        .where(and(eq(teacherAssignments.staffId, staffId), inArray(teacherAssignments.sessionId, open.map((s) => s.id))))
        .returning({ id: teacherAssignments.id });
      removedAssignments = removed.length;
    }
    const revoked = await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, row.staff.userId), eq(refreshTokens.schoolId, actor.schoolId), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    signedOut = revoked.length;
  }
  await record(
    tx,
    actor,
    status === "inactive" ? "staff.deactivated" : "staff.reactivated",
    staffId,
    status === "inactive"
      ? `Deactivated ${row.name}${removedAssignments ? ` · removed from ${removedAssignments} teaching assignment${removedAssignments === 1 ? "" : "s"}` : ""}`
      : `Reactivated ${row.name}`,
    { reason: reason?.trim() },
  );
  return { removedAssignments, signedOut };
}

export async function setStaffPhoto(tx: Tx, actor: StaffActor, staffId: string, file: { name: string; type: string; data: Buffer }) {
  const [row] = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, staffId)));
  if (!row) throw Errors.notFound("Staff member");
  if (!file.type.startsWith("image/")) throw Errors.validation("Choose a photo (JPG, PNG or WebP).");
  const saved = await saveFile(tx, { schoolId: actor.schoolId, uploadedBy: actor.userId, name: file.name, mimeType: file.type, data: file.data }).catch((e: Error) => {
    throw Errors.validation(e.message);
  });
  await tx.update(staff).set({ photoUrl: `file:${saved.storageKey}` }).where(eq(staff.id, staffId));
}

/** Roles for one staff member (reuses the roles module, which guards lock-out). */
export async function setRolesForStaff(tx: Tx, actor: StaffActor, staffId: string, roleIds: string[]) {
  const [row] = await tx.select({ userId: staff.userId }).from(staff).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, staffId)));
  if (!row) throw Errors.notFound("Staff member");
  await setStaffRoles(tx, actor, row.userId, roleIds);
}

/** A teacher edits their own profile in the teacher app (name, email, qualifications). */
export async function updateOwnProfile(tx: Tx, actor: StaffActor, raw: { name: string; email?: string | null; qualifications?: string | null }) {
  const input = parse(z.object({ name: staffDetails.shape.name, email: staffDetails.shape.email, qualifications: optionalText }), raw);
  const [u] = await tx.select().from(users).where(eq(users.id, actor.userId));
  if (input.email && input.email !== u.email) {
    const [taken] = await tx.select({ id: users.id }).from(users).where(and(eq(users.email, input.email), ne(users.id, u.id)));
    if (taken) throw Errors.conflict("EMAIL_TAKEN", "This email is already used by another VPS account.");
  }
  await tx.update(users).set({ name: input.name, email: input.email ?? null }).where(eq(users.id, actor.userId));
  await tx.update(staff).set({ qualifications: input.qualifications }).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.userId, actor.userId)));
  await audit(tx, { schoolId: actor.schoolId, actorId: actor.userId, actorName: input.name, surface: "teacher", action: "profile.updated", entity: "user", entityId: actor.userId, summary: `${input.name} updated their profile`, ip: actor.ip });
}
