import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { users } from "@/server/core/identity/schema";
import { hashPassword, normalizeMobile, randomToken } from "@/server/core/identity/crypto";
import { smsProvider } from "@/server/core/identity/sms";
import { staff } from "@/server/core/people/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { DEFAULT_PLANS, TOGGLEABLE_MODULES } from "@/server/core/rbac/registry";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { AppError, Errors } from "@/server/core/http/errors";
import { appClients, plans, schoolModules, schools } from "./schema";
import { runSchoolSeeders } from "./seeders";

export type NewSchoolInput = {
  name: string;
  shortName?: string | null;
  code: string;
  board: string;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  timeZone?: string;
  logoUrl?: string | null;
  brandColor?: string;
  subdomain?: string | null;
  planKey: string;
  modules?: string[];
  brandedAppName?: string | null;
};

export async function ensurePlans(tx: Tx) {
  for (const p of DEFAULT_PLANS) {
    await tx.insert(plans).values(p).onConflictDoUpdate({ target: plans.key, set: { name: p.name, description: p.description, modules: p.modules, sortOrder: p.sortOrder } });
  }
}

/** Stage 1 of onboarding (platform console). Must run in platform scope. */
export async function createSchool(tx: Tx, input: NewSchoolInput, actor?: { id: string; name: string } | null) {
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 3) throw Errors.validation("School code must have at least 3 letters or numbers.");
  const [dup] = await tx.select({ id: schools.id }).from(schools).where(eq(schools.code, code));
  if (dup) throw new AppError("CODE_TAKEN", `The school code ${code} is already in use.`, 409);

  const [plan] = await tx.select().from(plans).where(eq(plans.key, input.planKey));
  const moduleKeys = input.modules ?? plan?.modules ?? TOGGLEABLE_MODULES.map((m) => m.key);

  const [school] = await tx
    .insert(schools)
    .values({
      name: input.name.trim(),
      shortName: input.shortName?.trim() || null,
      code,
      board: input.board,
      addressLine: input.addressLine,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      phone: input.phone,
      email: input.email,
      website: input.website,
      timeZone: input.timeZone ?? "Asia/Kolkata",
      logoUrl: input.logoUrl,
      brandColor: input.brandColor ?? "#4f46e5",
      subdomain: input.subdomain?.trim().toLowerCase() || code.toLowerCase(),
      planKey: input.planKey,
      status: "onboarding",
    })
    .returning();

  await tx.insert(schoolModules).values(
    TOGGLEABLE_MODULES.map((m) => ({ schoolId: school.id, moduleKey: m.key, enabled: moduleKeys.includes(m.key) })),
  );

  // App clients: the school-branded family app (school_id built in) — the admin
  // panel uses the common admin client with the school's sub-domain / code.
  await tx
    .insert(appClients)
    .values({ id: `family-${code}`, name: input.brandedAppName || `${input.shortName || input.name} app`, type: "family", schoolId: school.id })
    .onConflictDoNothing();

  const roleIds = await seedDefaultRoles(tx, school.id);
  await runSchoolSeeders(tx, school.id);

  await audit(tx, {
    schoolId: school.id,
    actorId: actor?.id,
    actorName: actor?.name,
    surface: "platform",
    action: "school.created",
    entity: "school",
    entityId: school.id,
    summary: `Created ${school.name} (${code}) on the ${input.planKey} plan`,
  });
  return { school, roleIds };
}

/** Find a user by mobile (one account per mobile) or create one. */
export async function upsertUserByMobile(
  tx: Tx,
  input: { mobile: string; name: string; email?: string | null; password?: string | null; passwordHash?: string | null },
) {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation(`"${input.mobile}" is not a valid mobile number.`);
  const [existing] = await tx.select().from(users).where(eq(users.mobile, mobile));
  if (existing) {
    const patch: Partial<typeof users.$inferInsert> = {};
    if (input.email && !existing.email) patch.email = input.email.toLowerCase();
    if (!existing.passwordHash && (input.passwordHash || input.password)) patch.passwordHash = input.passwordHash ?? (await hashPassword(input.password!));
    if (Object.keys(patch).length) await tx.update(users).set(patch).where(eq(users.id, existing.id));
    return { user: { ...existing, ...patch }, created: false };
  }
  if (input.email) {
    const [emailOwner] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email.toLowerCase()));
    if (emailOwner) throw new AppError("EMAIL_TAKEN", `The email ${input.email} already belongs to another account.`, 409);
  }
  const [user] = await tx
    .insert(users)
    .values({
      mobile,
      name: input.name.trim(),
      email: input.email?.toLowerCase() || null,
      passwordHash: input.passwordHash ?? (input.password ? await hashPassword(input.password) : null),
    })
    .returning();
  return { user, created: true };
}

/**
 * Step 3 of Stage 1: create the first Principal; login details go out by SMS.
 * One account per mobile: if the number already has a VPS account with a
 * password (e.g. principal of a second school), that login keeps working and
 * no new password is issued.
 */
export async function createPrincipal(
  tx: Tx,
  schoolId: string,
  input: { name: string; mobile: string; email: string; employeeNo?: string },
  roleId: string,
) {
  const mobile = normalizeMobile(input.mobile);
  const [existing] = mobile ? await tx.select().from(users).where(eq(users.mobile, mobile)) : [];
  const tempPassword = existing?.passwordHash ? null : `Vps@${randomToken(4).replace(/[^a-zA-Z0-9]/g, "").slice(0, 5)}`;
  const { user } = await upsertUserByMobile(tx, { ...input, password: tempPassword });
  const [member] = await tx
    .insert(staff)
    .values({ schoolId, userId: user.id, employeeNo: input.employeeNo ?? "EMP001", designation: "Principal" })
    .onConflictDoNothing()
    .returning();
  await tx.insert(userRoles).values({ schoolId, userId: user.id, roleId }).onConflictDoNothing();
  const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
  await smsProvider().send({
    to: user.mobile!,
    text: tempPassword
      ? `Welcome to VPS! ${school.name} admin panel — school code ${school.code}, login ${user.email}, temporary password ${tempPassword}`
      : `VPS: you are now Principal of ${school.name} (school code ${school.code}). Sign in with your existing VPS login ${user.email ?? user.mobile}.`,
  });
  return { user, staff: member, tempPassword, existingAccount: !!existing };
}

export async function setSchoolModule(tx: Tx, schoolId: string, moduleKey: string, enabled: boolean) {
  await tx
    .insert(schoolModules)
    .values({ schoolId, moduleKey, enabled })
    .onConflictDoUpdate({ target: [schoolModules.schoolId, schoolModules.moduleKey], set: { enabled } });
}

export async function isModuleOn(tx: Tx, schoolId: string, moduleKey: string) {
  const [row] = await tx.select().from(schoolModules).where(and(eq(schoolModules.schoolId, schoolId), eq(schoolModules.moduleKey, moduleKey)));
  return !!row?.enabled;
}
