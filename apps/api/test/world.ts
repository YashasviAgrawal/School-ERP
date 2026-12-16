import { randomInt, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { MODULE_KEYS } from "@erp/contracts";
import { createDb, encryptSecret, ensureDefaultRoles, hashPassword } from "@erp/db";
import { env } from "../src/config/env";
import { newTotpSecret } from "../src/auth/totp";
import { ownerUrl } from "./schools";

export const PASSWORD = "Test@1234";

const phone = () => `+919${String(randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
const ip = () => `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;

/**
 * Two schools with their default roles and people, made as the owner and
 * removed afterwards:
 *   School A: every module. Admin (email + phone + password), teacher (phone
 *             + password), a student (admission number), the parent.
 *   School B: a plan with only "people". Admin, an accountant (whose fees
 *             permissions the plan switches off), the same parent.
 * And a platform super admin with an authenticator key.
 */
export async function world() {
  const db = createDb(ownerUrl(), { max: 3 });
  const tag = randomUUID().slice(0, 8);
  const made = { users: [] as string[], schools: [] as string[], plans: [] as string[], platform: [] as string[] };

  const plan = async (modules: string[]) => {
    const p = await db.platform((tx) => tx.plan.create({ data: { code: `t-${tag}-${modules.length}`, name: "Test plan", modules: { create: modules.map((module) => ({ module })) } } }));
    made.plans.push(p.id);
    return p.id;
  };
  const school = async (n: string, planId: string) => {
    const s = await db.platform((tx) => tx.school.create({ data: { code: `T${n}${tag}`.toUpperCase(), slug: `t-${n}-${tag}`, name: `Test School ${n.toUpperCase()}`, planId, status: "active" } }));
    made.schools.push(s.id);
    const roles = await db.school(s.id, (tx) => ensureDefaultRoles(tx, s.id));
    return { id: s.id, code: s.code, roles };
  };
  const hash = await hashPassword(PASSWORD);
  const user = async (name: string, data: { email?: string; phone?: string; password?: boolean }) => {
    const u = await db.platform((tx) => tx.user.create({ data: { name, email: data.email ?? null, phone: data.phone ?? null, passwordHash: data.password ? hash : null } }));
    made.users.push(u.id);
    return u;
  };
  const member = (schoolId: string, userId: string, roleId: string) =>
    db.school(schoolId, (tx) => tx.membership.create({ data: { schoolId, userId, roleId } }));

  const A = await school("a", await plan(MODULE_KEYS));
  const B = await school("b", await plan(["people"]));

  const adminA = await user("Admin A", { email: `admin-a-${tag}@test.local`, phone: phone(), password: true });
  const teacherA = await user("Teacher A", { phone: phone(), password: true });
  const parent = await user("Parent of two", { phone: phone() });
  const student = await user("Student A", { password: true });
  const adminB = await user("Admin B", { email: `admin-b-${tag}@test.local`, password: true });
  const accountantB = await user("Accountant B", { email: `accounts-b-${tag}@test.local`, password: true });

  const m = {
    adminA: await member(A.id, adminA.id, A.roles.school_admin),
    teacherA: await member(A.id, teacherA.id, A.roles.teacher),
    parentA: await member(A.id, parent.id, A.roles.parent),
    studentA: await member(A.id, student.id, A.roles.student),
    adminB: await member(B.id, adminB.id, B.roles.school_admin),
    accountantB: await member(B.id, accountantB.id, B.roles.accountant),
    parentB: await member(B.id, parent.id, B.roles.parent),
  };
  const admissionNo = `ADM-${tag}`;
  await db.school(A.id, (tx) => tx.studentLogin.create({ data: { schoolId: A.id, userId: student.id, admissionNo } }));

  const totp = newTotpSecret();
  const platformEmail = `super-${tag}@test.local`;
  const pu = await db.platform((tx) =>
    tx.platformUser.create({ data: { email: platformEmail, name: "Test Super Admin", passwordHash: hash, totpSecret: encryptSecret(totp, env().SECRETS_KEY), role: "super_admin" } }),
  );
  made.platform.push(pu.id);

  return {
    db,
    tag,
    A,
    B,
    people: { adminA, teacherA, parent, student, adminB, accountantB },
    m,
    admissionNo,
    platform: { id: pu.id, email: platformEmail, totp },
    async cleanup() {
      await db.platform(async (tx) => {
        await tx.school.deleteMany({ where: { id: { in: made.schools } } });
        await tx.user.deleteMany({ where: { id: { in: made.users } } });
        await tx.plan.deleteMany({ where: { id: { in: made.plans } } });
        await tx.platformUser.deleteMany({ where: { id: { in: made.platform } } });
      });
      await db.disconnect();
    },
  };
}

export type World = Awaited<ReturnType<typeof world>>;

/**
 * Requests from a fresh client address each time, so the per-address rate
 * limits of the sign-in routes don't trip across the suite.
 */
export function client(app: INestApplication) {
  const srv = app.getHttpServer();
  return {
    get: (url: string) => request(srv).get(url).set("x-forwarded-for", ip()),
    post: (url: string) => request(srv).post(url).set("x-forwarded-for", ip()),
    put: (url: string) => request(srv).put(url).set("x-forwarded-for", ip()),
    patch: (url: string) => request(srv).patch(url).set("x-forwarded-for", ip()),
    delete: (url: string) => request(srv).delete(url).set("x-forwarded-for", ip()),
  };
}

/** Sign in with a password on the app (tokens in the body) and return the access token. */
export async function signIn(app: INestApplication, identifier: string, opts: { surface?: "admin" | "app"; school?: string } = {}) {
  const res = await client(app)
    .post("/api/v2/auth/password")
    .send({ identifier, password: PASSWORD, surface: opts.surface ?? "app", client: "app", school: opts.school });
  if (res.status !== 200 || res.body.status !== "signed_in") throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.tokens as { accessToken: string; refreshToken: string; expiresAt: string };
}
