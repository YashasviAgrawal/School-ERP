import { and, count, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { requestExport } from "@/server/core/data/export";
import { audit } from "@/server/core/audit";
import { auditLogs } from "@/server/core/audit/schema";
import { Errors } from "@/server/core/http/errors";
import { refreshTokens, users } from "@/server/core/identity/schema";
import { hashPassword, maskMobile, normalizeMobile, randomToken } from "@/server/core/identity/crypto";
import { smsProvider } from "@/server/core/identity/sms";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { roles, userRoles } from "@/server/core/rbac/schema";
import { TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { appClients, plans, schoolModules, schools, supportGrants } from "./schema";
import { createPrincipal, createSchool, setSchoolModule } from "./onboarding";
import { getSetupChecklist } from "./setup";

export type PlatformActor = { userId: string; name: string; ip?: string | null };

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw Errors.validation(r.error.issues[0]?.message ?? "Some fields are invalid.", r.error.flatten().fieldErrors);
  return r.data;
}

const optional = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

export const schoolProfileInput = z.object({
  name: z.string().trim().min(3, "Enter the school's full name.").max(120),
  shortName: optional(40),
  board: z.string().trim().min(2).max(40),
  addressLine: optional(),
  city: optional(80),
  state: optional(80),
  pincode: z
    .string()
    .trim()
    .regex(/^(\d{6})?$/, "PIN code has 6 digits.")
    .optional()
    .nullable()
    .transform((v) => v || null),
  phone: optional(20),
  email: z
    .string()
    .trim()
    .email("Enter a valid email.")
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => v || null),
  website: optional(120),
  timeZone: z.string().default("Asia/Kolkata"),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a brand colour."),
});
export type SchoolProfileInput = z.input<typeof schoolProfileInput>;

export const onboardInput = z.object({
  school: schoolProfileInput.extend({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,16}$/, "School code: 3–16 letters or numbers, no spaces."),
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^([a-z0-9-]{3,30})?$/, "Sub-domain: 3–30 letters, numbers or dashes.")
      .optional()
      .nullable(),
    brandedAppName: optional(60),
    planKey: z.string(),
    modules: z.array(z.string()),
  }),
  principal: z.object({
    name: z.string().trim().min(3, "Enter the principal's name."),
    mobile: z.string().refine((m) => !!normalizeMobile(m), "Enter a 10-digit Indian mobile number."),
    email: z.string().trim().email("Enter the principal's email."),
  }),
});
export type OnboardInput = z.input<typeof onboardInput>;

/* ------------------------------------------------------------------ reads */

export async function platformOverview(tx: Tx) {
  const [bySchoolStatus, [stu], [stf], [parents], [active7], modules, recent, [grants]] = await Promise.all([
    tx.select({ status: schools.status, n: count() }).from(schools).groupBy(schools.status),
    tx.select({ n: count() }).from(students).where(and(eq(students.status, "active"), isNull(students.deletedAt))),
    tx.select({ n: count() }).from(staff).where(and(eq(staff.status, "active"), isNull(staff.deletedAt))),
    tx.select({ n: sql<number>`count(distinct ${guardianLinks.userId})::int` }).from(guardianLinks).where(eq(guardianLinks.active, true)),
    tx.select({ n: count() }).from(users).where(gt(users.lastLoginAt, sql`now() - interval '7 days'`)),
    tx.select({ moduleKey: schoolModules.moduleKey, n: count() }).from(schoolModules).where(eq(schoolModules.enabled, true)).groupBy(schoolModules.moduleKey),
    tx
      .select({ id: auditLogs.id, action: auditLogs.action, summary: auditLogs.summary, actorName: auditLogs.actorName, createdAt: auditLogs.createdAt, school: schools.shortName, schoolName: schools.name })
      .from(auditLogs)
      .leftJoin(schools, eq(schools.id, auditLogs.schoolId))
      .where(or(eq(auditLogs.surface, "platform"), ilike(auditLogs.action, "school.%")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(8),
    tx.select({ n: count() }).from(supportGrants).where(and(isNull(supportGrants.revokedAt), gt(supportGrants.expiresAt, sql`now()`))),
  ]);
  const status = Object.fromEntries(bySchoolStatus.map((r) => [r.status, r.n])) as Record<string, number>;
  const totalSchools = bySchoolStatus.reduce((a, r) => a + r.n, 0);
  return {
    schools: { total: totalSchools, active: status.active ?? 0, onboarding: status.onboarding ?? 0, suspended: status.suspended ?? 0 },
    students: stu.n,
    staff: stf.n,
    parents: parents.n,
    activeUsers7d: active7.n,
    activeSupport: grants.n,
    moduleUsage: TOGGLEABLE_MODULES.map((m) => ({ key: m.key, name: m.name, schools: modules.find((x) => x.moduleKey === m.key)?.n ?? 0 })),
    recent,
  };
}

export async function listSchools(tx: Tx, opts: { q?: string; status?: string } = {}) {
  const q = opts.q?.trim();
  const rows = await tx
    .select()
    .from(schools)
    .where(
      and(
        opts.status && ["active", "onboarding", "suspended"].includes(opts.status) ? eq(schools.status, opts.status as "active") : undefined,
        q ? or(ilike(schools.name, `%${q}%`), ilike(schools.code, `%${q}%`), ilike(schools.city, `%${q}%`)) : undefined,
      ),
    )
    .orderBy(schools.name);
  const ids = rows.map((r) => r.id);
  const [stu, stf] = ids.length
    ? await Promise.all([
        tx.select({ schoolId: students.schoolId, n: count() }).from(students).where(and(inArray(students.schoolId, ids), eq(students.status, "active"), isNull(students.deletedAt))).groupBy(students.schoolId),
        tx.select({ schoolId: staff.schoolId, n: count() }).from(staff).where(and(inArray(staff.schoolId, ids), eq(staff.status, "active"), isNull(staff.deletedAt))).groupBy(staff.schoolId),
      ])
    : [[], []];
  const setup = new Map<string, { done: number; total: number }>();
  for (const r of rows.filter((r) => r.status === "onboarding")) {
    const c = await getSetupChecklist(tx, r.id);
    setup.set(r.id, { done: c.requiredDone, total: c.requiredTotal });
  }
  return rows.map((r) => ({
    ...r,
    students: stu.find((x) => x.schoolId === r.id)?.n ?? 0,
    staff: stf.find((x) => x.schoolId === r.id)?.n ?? 0,
    setup: setup.get(r.id) ?? null,
  }));
}

export async function schoolDetail(tx: Tx, schoolId: string) {
  if (!z.string().uuid().safeParse(schoolId).success) throw Errors.notFound("School");
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  if (!school) throw Errors.notFound("School");
  const [mods, clients, principals, [stu], [stf], [par], recent, planRows, checklist, grants] = await Promise.all([
    tx.select().from(schoolModules).where(eq(schoolModules.schoolId, schoolId)),
    tx.select().from(appClients).where(eq(appClients.schoolId, schoolId)),
    tx
      .select({ userId: users.id, name: users.name, email: users.email, mobile: users.mobile, lastLoginAt: users.lastLoginAt })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(and(eq(userRoles.schoolId, schoolId), eq(roles.systemKey, "principal"))),
    tx.select({ n: count() }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.status, "active"), isNull(students.deletedAt))),
    tx.select({ n: count() }).from(staff).where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt))),
    tx.select({ n: sql<number>`count(distinct ${guardianLinks.userId})::int` }).from(guardianLinks).where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.active, true))),
    tx.select().from(auditLogs).where(eq(auditLogs.schoolId, schoolId)).orderBy(desc(auditLogs.createdAt)).limit(10),
    tx.select().from(plans).orderBy(plans.sortOrder),
    getSetupChecklist(tx, schoolId),
    tx.select().from(supportGrants).where(eq(supportGrants.schoolId, schoolId)).orderBy(desc(supportGrants.createdAt)).limit(5),
  ]);
  return {
    school,
    modules: TOGGLEABLE_MODULES.map((m) => ({ key: m.key, name: m.name, description: m.description, icon: m.icon, enabled: !!mods.find((x) => x.moduleKey === m.key)?.enabled })),
    clients,
    principals: principals.map((p) => ({ ...p, mobile: p.mobile ? maskMobile(p.mobile) : null })),
    counts: { students: stu.n, staff: stf.n, parents: par.n },
    recent,
    plans: planRows,
    checklist,
    grants,
  };
}

/* ---------------------------------------------------------------- writes */

const record = (tx: Tx, actor: PlatformActor, schoolId: string | null, action: string, summary: string, extra: { before?: unknown; after?: unknown; reason?: string; entity?: string; entityId?: string } = {}) =>
  audit(tx, { schoolId, actorId: actor.userId, actorName: `${actor.name} (VPS)`, surface: "platform", action, summary, entity: extra.entity ?? "school", entityId: extra.entityId ?? schoolId ?? undefined, ip: actor.ip, ...extra });

/** Stage 1: create the school, its modules, branded app client, default roles and the first principal. */
export async function onboardSchool(tx: Tx, actor: PlatformActor, raw: OnboardInput) {
  const input = parse(onboardInput, raw);
  const allowed = new Set(TOGGLEABLE_MODULES.map((m) => m.key));
  if (input.school.subdomain) {
    const [dupe] = await tx.select({ id: schools.id }).from(schools).where(eq(schools.subdomain, input.school.subdomain));
    if (dupe) throw Errors.conflict("SUBDOMAIN_TAKEN", `The sub-domain ${input.school.subdomain} is already in use.`);
  }
  const { school, roleIds } = await createSchool(tx, { ...input.school, modules: input.school.modules.filter((m) => allowed.has(m)) }, { id: actor.userId, name: `${actor.name} (VPS)` });
  const { user, tempPassword, existingAccount } = await createPrincipal(tx, school.id, input.principal, roleIds.principal);
  return { schoolId: school.id, code: school.code, principal: { name: user.name, email: user.email, mobile: maskMobile(user.mobile!) }, tempPassword, existingAccount };
}

export async function updateSchoolProfile(tx: Tx, actor: PlatformActor & { surface?: "platform" | "admin" }, schoolId: string, raw: SchoolProfileInput) {
  const input = parse(schoolProfileInput, raw);
  const [before] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  if (!before) throw Errors.notFound("School");
  await tx.update(schools).set(input).where(eq(schools.id, schoolId));
  await audit(tx, {
    schoolId,
    actorId: actor.userId,
    actorName: actor.surface === "admin" ? actor.name : `${actor.name} (VPS)`,
    surface: actor.surface ?? "platform",
    action: "school.profile_updated",
    entity: "school",
    entityId: schoolId,
    summary: "Updated the school profile",
    before: Object.fromEntries(Object.keys(input).map((k) => [k, before[k as keyof typeof before]])),
    after: input,
    ip: actor.ip,
  });
}

export async function setSchoolStatus(tx: Tx, actor: PlatformActor, schoolId: string, status: "active" | "suspended", reason: string) {
  if (reason.trim().length < 5) throw Errors.validation("Give a short reason (at least 5 characters).");
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  if (!school) throw Errors.notFound("School");
  if (school.status === status) return;
  if (status === "active" && school.deletionDueAt) throw Errors.conflict("DELETION_SCHEDULED", "This school's data is being deleted. Cancel the deletion first.");
  await tx
    .update(schools)
    .set({ status, goLiveAt: status === "active" ? (school.goLiveAt ?? new Date()) : school.goLiveAt })
    .where(eq(schools.id, schoolId));
  if (status === "suspended") {
    // Staff sessions for this school end now; family scope drops the school at the next refresh.
    await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.schoolId, schoolId), isNull(refreshTokens.revokedAt)));
  }
  await record(tx, actor, schoolId, status === "suspended" ? "school.suspended" : "school.reactivated", `${status === "suspended" ? "Suspended" : "Reactivated"} ${school.name}`, { reason });
}

/** VPS starts a full export for the school (it asked by email or letter); the reason is in the school's log. */
export async function requestDataExport(tx: Tx, actor: PlatformActor, schoolId: string, reason: string) {
  if (reason.trim().length < 5) throw Errors.validation("Give a short reason (at least 5 characters).");
  const [school] = await tx.select({ name: schools.name }).from(schools).where(eq(schools.id, schoolId));
  if (!school) throw Errors.notFound("School");
  const row = await requestExport(tx, actor, schoolId, "platform", reason);
  return { id: row.id, status: row.status };
}

export async function changePlan(tx: Tx, actor: PlatformActor, schoolId: string, planKey: string, applyModules: boolean) {
  const [plan] = await tx.select().from(plans).where(eq(plans.key, planKey));
  if (!plan) throw Errors.validation("Unknown plan.");
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  if (!school) throw Errors.notFound("School");
  await tx.update(schools).set({ planKey }).where(eq(schools.id, schoolId));
  if (applyModules) for (const m of TOGGLEABLE_MODULES) await setSchoolModule(tx, schoolId, m.key, plan.modules.includes(m.key));
  await record(tx, actor, schoolId, "school.plan_changed", `Plan changed from ${school.planKey} to ${planKey}${applyModules ? " (modules reset to the plan)" : ""}`, {
    before: { plan: school.planKey },
    after: { plan: planKey },
  });
}

export async function toggleModule(tx: Tx, actor: PlatformActor, schoolId: string, moduleKey: string, enabled: boolean) {
  const mod = TOGGLEABLE_MODULES.find((m) => m.key === moduleKey);
  if (!mod) throw Errors.validation("Unknown module.");
  await setSchoolModule(tx, schoolId, moduleKey, enabled);
  await record(tx, actor, schoolId, enabled ? "module.enabled" : "module.disabled", `${mod.name} switched ${enabled ? "on" : "off"}`, { entity: "module", entityId: moduleKey });
}

export async function resetPrincipalPassword(tx: Tx, actor: PlatformActor, schoolId: string, userId: string) {
  const [link] = await tx
    .select({ name: users.name, mobile: users.mobile, email: users.email })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(userRoles.schoolId, schoolId), eq(userRoles.userId, userId), eq(roles.systemKey, "principal")));
  if (!link) throw Errors.notFound("Principal");
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  const temp = `Vps@${randomToken(4).replace(/[^a-zA-Z0-9]/g, "").slice(0, 5)}`;
  await tx.update(users).set({ passwordHash: await hashPassword(temp) }).where(eq(users.id, userId));
  await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  await smsProvider().send({ to: link.mobile!, text: `VPS: new temporary password for ${school.name} admin panel (school code ${school.code}): ${temp}` });
  await record(tx, actor, schoolId, "principal.password_reset", `Sent a new temporary password to ${link.name}`, { entity: "user", entityId: userId });
  return { tempPassword: temp, mobile: maskMobile(link.mobile!) };
}

export async function updatePlanModules(tx: Tx, actor: PlatformActor, planKey: string, modules: string[]) {
  const allowed = new Set(TOGGLEABLE_MODULES.map((m) => m.key));
  const [plan] = await tx.select().from(plans).where(eq(plans.key, planKey));
  if (!plan) throw Errors.notFound("Plan");
  const next = modules.filter((m) => allowed.has(m));
  await tx.update(plans).set({ modules: next }).where(eq(plans.key, planKey));
  await record(tx, actor, null, "plan.updated", `${plan.name} plan modules: ${next.length}`, { entity: "plan", entityId: planKey, before: plan.modules, after: next });
}

const versionRe = /^\d+\.\d+\.\d+$/;
export const clientInput = z.object({
  name: z.string().trim().min(2).max(80),
  minSupportedVersion: z.string().regex(versionRe, "Use a version like 1.2.0"),
  latestVersion: z.string().regex(versionRe, "Use a version like 1.2.0"),
  storeUrl: optional(300),
  active: z.boolean(),
});

export async function updateClient(tx: Tx, actor: PlatformActor, id: string, raw: z.input<typeof clientInput>) {
  const input = parse(clientInput, raw);
  if (input.minSupportedVersion.localeCompare(input.latestVersion, undefined, { numeric: true }) > 0)
    throw Errors.validation("The minimum version can't be newer than the latest version.");
  const [client] = await tx.select().from(appClients).where(eq(appClients.id, id));
  if (!client) throw Errors.notFound("App client");
  await tx.update(appClients).set(input).where(eq(appClients.id, id));
  await record(tx, actor, client.schoolId, "client.updated", `App client ${id}: min ${input.minSupportedVersion}, latest ${input.latestVersion}${input.active ? "" : " (disabled)"}`, {
    entity: "app_client",
    entityId: id,
    before: client,
    after: input,
  });
}

/* --------------------------------------------------------- support access */

export const SUPPORT_DURATIONS = [30, 60, 240] as const;

export async function openSupport(tx: Tx, actor: PlatformActor, raw: { schoolId: string; reason: string; ticketRef?: string | null; minutes: number }) {
  const input = parse(
    z.object({
      schoolId: z.string().uuid("Pick a school."),
      reason: z.string().trim().min(10, "Describe why you need access (at least 10 characters)."),
      ticketRef: optional(40),
      minutes: z.number().refine((m) => (SUPPORT_DURATIONS as readonly number[]).includes(m), "Pick a duration."),
    }),
    raw,
  );
  const [school] = await tx.select().from(schools).where(eq(schools.id, input.schoolId));
  if (!school) throw Errors.notFound("School");
  const [grant] = await tx
    .insert(supportGrants)
    .values({ schoolId: school.id, userId: actor.userId, userName: actor.name, reason: input.reason, ticketRef: input.ticketRef, expiresAt: new Date(Date.now() + input.minutes * 60_000) })
    .returning();
  await record(tx, actor, school.id, "support.opened", `VPS support opened read-only access for ${input.minutes} min`, { reason: input.reason, entity: "support_grant", entityId: grant.id });
  return grant;
}

export async function endSupport(tx: Tx, actor: PlatformActor, grantId: string) {
  const [grant] = await tx.select().from(supportGrants).where(and(eq(supportGrants.id, grantId), eq(supportGrants.userId, actor.userId)));
  if (!grant) throw Errors.notFound("Support session");
  if (grant.revokedAt) return;
  await tx.update(supportGrants).set({ revokedAt: new Date() }).where(eq(supportGrants.id, grantId));
  await record(tx, actor, grant.schoolId, "support.closed", "VPS support closed its access", { entity: "support_grant", entityId: grantId });
}

/** A live grant for this platform user, or null. */
export async function liveGrant(tx: Tx, userId: string, grantId: string) {
  if (!z.string().uuid().safeParse(grantId).success) return null;
  const [grant] = await tx
    .select({ grant: supportGrants, school: schools })
    .from(supportGrants)
    .innerJoin(schools, eq(schools.id, supportGrants.schoolId))
    .where(and(eq(supportGrants.id, grantId), eq(supportGrants.userId, userId)));
  if (!grant || grant.grant.revokedAt || grant.grant.expiresAt < new Date()) return grant ? { ...grant, live: false } : null;
  return { ...grant, live: true };
}

export async function myGrants(tx: Tx, userId: string) {
  return tx
    .select({ grant: supportGrants, schoolName: schools.name, schoolCode: schools.code })
    .from(supportGrants)
    .innerJoin(schools, eq(schools.id, supportGrants.schoolId))
    .where(eq(supportGrants.userId, userId))
    .orderBy(desc(supportGrants.createdAt))
    .limit(20);
}

/* ----------------------------------------------------------------- audit */

export async function listAudit(tx: Tx, opts: { schoolId?: string; q?: string; before?: string; limit?: number }) {
  const limit = Math.min(100, opts.limit ?? 50);
  const rows = await tx
    .select({ log: auditLogs, schoolName: schools.name, schoolCode: schools.code })
    .from(auditLogs)
    .leftJoin(schools, eq(schools.id, auditLogs.schoolId))
    .where(
      and(
        opts.schoolId ? eq(auditLogs.schoolId, opts.schoolId) : undefined,
        opts.q ? or(ilike(auditLogs.action, `%${opts.q}%`), ilike(auditLogs.summary, `%${opts.q}%`), ilike(auditLogs.actorName, `%${opts.q}%`)) : undefined,
        opts.before ? lt(auditLogs.createdAt, new Date(opts.before)) : undefined,
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].log.createdAt.toISOString() : null };
}
