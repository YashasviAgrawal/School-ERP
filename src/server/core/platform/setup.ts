import { and, count, eq, isNull, like, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { notify } from "@/server/core/notifications";
import { users } from "@/server/core/identity/schema";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { enrollments, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { auditLogs } from "@/server/core/audit/schema";
import { schools } from "./schema";

/**
 * Stage 2 of onboarding: the school's own setup checklist (doc "New school
 * onboarding"). Required steps block "Go live". Feature modules can add steps
 * with registerSetupStep().
 */
export type SetupCheck = { done: boolean; detail?: string };
export type SetupStepDef = {
  key: string;
  title: string;
  description: string;
  href: string;
  required: boolean;
  /** permission needed to do the step (for the button) */
  permission: string;
  /** only shown when this module is on */
  module?: string;
  check: (tx: Tx, ctx: { schoolId: string; sessionId: string | null }) => Promise<SetupCheck>;
};

const registry: SetupStepDef[] = [];
export function registerSetupStep(step: SetupStepDef) {
  if (!registry.some((s) => s.key === step.key)) registry.push(step);
}

const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;

registerSetupStep({
  key: "profile",
  title: "School profile & logo",
  description: "Address, phone and your logo — shown on report cards and in the parent app.",
  href: "/admin/settings",
  required: true,
  permission: "settings.manage",
  async check(tx, { schoolId }) {
    const [s] = await tx.select().from(schools).where(eq(schools.id, schoolId));
    const missing = [!s?.addressLine && "address", !s?.phone && "phone", !s?.logoUrl && "logo"].filter(Boolean);
    return { done: missing.length === 0, detail: missing.length ? `Missing: ${missing.join(", ")}` : undefined };
  },
});
registerSetupStep({
  key: "session",
  title: "Academic year",
  description: "Create the current session, e.g. 2026-27, with its start and end dates.",
  href: "/admin/academics/sessions",
  required: true,
  permission: "academics.manage",
  async check(_tx, { sessionId }) {
    return { done: !!sessionId };
  },
});
registerSetupStep({
  key: "classes",
  title: "Classes & sections",
  description: "Nursery to Class 12 — add the sections you run this year.",
  href: "/admin/academics/classes",
  required: true,
  permission: "academics.manage",
  async check(tx, { schoolId, sessionId }) {
    if (!sessionId) return { done: false };
    const c = await n(tx.select({ n: count() }).from(sections).where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId))));
    return { done: c > 0, detail: c ? `${c} sections` : undefined };
  },
});
registerSetupStep({
  key: "subjects",
  title: "Subjects",
  description: "The subjects each class studies this year.",
  href: "/admin/academics/subjects",
  required: true,
  permission: "academics.manage",
  async check(tx, { schoolId, sessionId }) {
    if (!sessionId) return { done: false };
    const c = await n(tx.select({ n: count() }).from(subjects).where(and(eq(subjects.schoolId, schoolId), eq(subjects.sessionId, sessionId))));
    return { done: c > 0, detail: c ? `${c} subjects` : undefined };
  },
});
registerSetupStep({
  key: "staff",
  title: "Add your staff",
  description: "Teachers and office staff — import from Excel or add them one by one.",
  href: "/admin/staff",
  required: true,
  permission: "staff.manage",
  async check(tx, { schoolId }) {
    const c = await n(tx.select({ n: count() }).from(staff).where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt))));
    return { done: c >= 2, detail: `${c} staff` };
  },
});
registerSetupStep({
  key: "assignments",
  title: "Class & subject teachers",
  description: "Every section needs a class teacher. Subject teachers decide who posts homework and marks.",
  href: "/admin/academics/assignments",
  required: true,
  permission: "assignments.manage",
  async check(tx, { schoolId, sessionId }) {
    if (!sessionId) return { done: false };
    const total = await n(tx.select({ n: count() }).from(sections).where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId))));
    const withCt = await n(
      tx
        .select({ n: sql<number>`count(distinct ${teacherAssignments.sectionId})::int` })
        .from(teacherAssignments)
        .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, sessionId), isNull(teacherAssignments.subjectId), eq(teacherAssignments.status, "active"))),
    );
    return { done: total > 0 && withCt >= total, detail: total ? `${withCt} of ${total} sections have a class teacher` : undefined };
  },
});
registerSetupStep({
  key: "students",
  title: "Students",
  description: "Import your students from Excel and place them in sections.",
  href: "/admin/students/import",
  required: true,
  permission: "students.import",
  async check(tx, { schoolId, sessionId }) {
    if (!sessionId) return { done: false };
    const c = await n(
      tx.select({ n: count() }).from(enrollments).where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active"))),
    );
    return { done: c > 0, detail: c ? `${c} students enrolled` : undefined };
  },
});
registerSetupStep({
  key: "parents",
  title: "Parents' mobile numbers",
  description: "Parents log in with the mobile number you have on record. Aim for every student.",
  href: "/admin/students",
  required: true,
  permission: "students.manage",
  async check(tx, { schoolId }) {
    const total = await n(tx.select({ n: count() }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.status, "active"), isNull(students.deletedAt))));
    const linked = await n(
      tx
        .select({ n: sql<number>`count(distinct ${guardianLinks.studentId})::int` })
        .from(guardianLinks)
        .innerJoin(students, eq(students.id, guardianLinks.studentId))
        .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.active, true), eq(students.status, "active"), isNull(students.deletedAt))),
    );
    const pct = total ? Math.round((linked / total) * 100) : 0;
    return { done: total > 0 && pct >= 80, detail: total ? `${pct}% of students have a parent number` : undefined };
  },
});
registerSetupStep({
  key: "roles",
  title: "Review roles & permissions",
  description: "Check what each role can do and give staff extra roles like Exam coordinator.",
  href: "/admin/roles",
  required: false,
  permission: "roles.manage",
  async check(tx, { schoolId }) {
    const c = await n(tx.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.schoolId, schoolId), like(auditLogs.action, "%roles%"))));
    const r = await n(tx.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.schoolId, schoolId), like(auditLogs.action, "role.%"))));
    return { done: c + r > 0 };
  },
});

export async function getSetupChecklist(tx: Tx, schoolId: string, enabledModules?: Set<string>) {
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  if (!school) throw Errors.notFound("School");
  const session = await getCurrentSession(tx, schoolId);
  const steps = [];
  for (const def of registry) {
    if (def.module && enabledModules && !enabledModules.has(def.module)) continue;
    const res = await def.check(tx, { schoolId, sessionId: session?.id ?? null });
    steps.push({ key: def.key, title: def.title, description: def.description, href: def.href, required: def.required, permission: def.permission, ...res });
  }
  const required = steps.filter((s) => s.required);
  const requiredDone = required.filter((s) => s.done).length;
  return {
    status: school.status,
    goLiveAt: school.goLiveAt,
    steps,
    done: steps.filter((s) => s.done).length,
    total: steps.length,
    requiredDone,
    requiredTotal: required.length,
    canGoLive: school.status === "onboarding" && requiredDone === required.length,
  };
}

/** Go live: the school becomes active and every teacher and parent gets a welcome message. */
export async function goLive(tx: Tx, actor: { schoolId: string; userId: string; name: string; ip?: string | null }, opts: { force?: boolean } = {}) {
  const checklist = await getSetupChecklist(tx, actor.schoolId);
  if (checklist.status !== "onboarding") throw Errors.conflict("ALREADY_LIVE", "This school is already live.");
  if (!checklist.canGoLive && !opts.force)
    throw Errors.conflict("SETUP_INCOMPLETE", `Finish the required steps first (${checklist.requiredDone} of ${checklist.requiredTotal} done).`);
  const [school] = await tx.update(schools).set({ status: "active", goLiveAt: new Date() }).where(eq(schools.id, actor.schoolId)).returning();

  const teachers = await tx
    .select({ userId: staff.userId, mobile: users.mobile })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, actor.schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)));
  const parents = await tx
    .selectDistinct({ userId: guardianLinks.userId, mobile: users.mobile })
    .from(guardianLinks)
    .innerJoin(users, eq(users.id, guardianLinks.userId))
    .where(and(eq(guardianLinks.schoolId, actor.schoolId), eq(guardianLinks.active, true)));
  const name = school.shortName || school.name;
  await notify(tx, actor.schoolId, teachers, {
    audience: "teacher",
    type: "welcome",
    title: `${name} is now on VPS`,
    body: "Sign in with your mobile number to mark attendance, post homework and enter marks.",
    tone: "success",
    link: "/teacher",
    sms: true,
  });
  await notify(tx, actor.schoolId, parents, {
    audience: "family",
    type: "welcome",
    title: `Welcome to ${name} on VPS`,
    body: "Attendance, homework, notices and results for your child — all in one app.",
    tone: "success",
    link: "/family",
    sms: true,
  });
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "school.went_live",
    entity: "school",
    entityId: actor.schoolId,
    summary: `${school.name} went live · welcome sent to ${teachers.length} staff and ${parents.length} parents`,
    ip: actor.ip,
  });
  return { teachers: teachers.length, parents: parents.length };
}
