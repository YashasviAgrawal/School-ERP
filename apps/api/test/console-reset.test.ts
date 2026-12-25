import type { INestApplication } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import type { Redis } from "ioredis";
import { signJwt } from "../src/auth/jwt";
import { REDIS } from "../src/common/redis.module";
import { env } from "../src/config/env";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

/**
 * The platform team helping someone who can't sign in: find a member of a
 * school's staff, check it's them on the call, and set a temporary
 * password. Their one password serves every school they use, so the reset
 * signs them out at each of them and each school's own log says so.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let superAdmin: string;
let support: string;
let supportId: string;

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const reason = (r: string) => ({ "x-erp-reason": encodeURIComponent(r) });
const platformToken = (id: string) => signJwt({ typ: "access", aud: "platform", sub: id }, env().JWT_SECRET, 600).token;
const find = (schoolId: string, q: string, token = support) =>
  api
    .get(`/api/v2/platform/schools/${schoolId}/people?q=${encodeURIComponent(q)}`)
    .set(bearer(token))
    .set(reason("Ticket 77: can't sign in"));
const reset = (schoolId: string, membershipId: string, token = superAdmin) =>
  api.post(`/api/v2/platform/schools/${schoolId}/people/${membershipId}/reset-password`).set(bearer(token)).set(reason("Ticket 77: checked on a call"));

let shared: string;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  superAdmin = platformToken(w.platform.id);
  const u = await w.db.platform(async (tx) =>
    tx.platformUser.create({
      data: { email: `support-${w.tag}@test.local`, name: "Test support", passwordHash: await hashPassword(PASSWORD), role: "support" },
    }),
  );
  supportId = u.id;
  support = platformToken(u.id);
  // Accountant B also works at School A's front office: one person, two schools, no mobile number
  shared = (
    await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: w.people.accountantB.id, roleId: w.A.roles.front_office } }))
  ).id;
});
afterAll(async () => {
  if (w) {
    await w.db.platform(async (tx) => {
      // the test schools carry the support user's visits
      await tx.school.deleteMany({ where: { id: { in: [w.A.id, w.B.id] } } });
      await tx.platformUser.deleteMany({ where: { id: supportId } });
    });
    await w.cleanup();
  }
  await app?.close();
});

describe("console: finding a member of staff", () => {
  it("finds staff by name, email or mobile number, with the other schools they use", async () => {
    const byName = await find(w.A.id, "accountant b");
    expect(byName.status).toBe(200);
    expect(byName.body).toEqual([
      expect.objectContaining({
        membershipId: shared,
        userId: w.people.accountantB.id,
        name: "Accountant B",
        role: "Front office",
        email: w.people.accountantB.email,
        phone: null,
        status: "active",
        hasPassword: true,
        otherSchools: ["Test School B"],
      }),
    ]);
    expect((await find(w.A.id, `ACCOUNTS-B-${w.tag}`)).body.map((p: { name: string }) => p.name)).toEqual(["Accountant B"]);

    // a number as it's read out on a call, with spaces and the country code
    const local = w.people.teacherA.phone!.slice(-10);
    const byPhone = await find(w.A.id, `+91 ${local.slice(0, 5)} ${local.slice(5)}`);
    expect(byPhone.body).toEqual([expect.objectContaining({ name: "Teacher A", role: "Teacher", otherSchools: [] })]);
  });

  it("never lists students, parents or another school's staff, and needs a reason and a few letters", async () => {
    expect((await find(w.A.id, "Parent of two")).body).toEqual([]);
    expect((await find(w.A.id, "Student A")).body).toEqual([]);
    expect((await find(w.A.id, "Admin B")).body).toEqual([]);
    expect((await find(w.B.id, "Admin B")).body.map((p: { name: string }) => p.name)).toEqual(["Admin B"]);

    const short = await find(w.A.id, "ab");
    expect(short.status).toBe(422);
    expect(short.body.error.message).toMatch(/Type at least 3 letters or digits\./);
    const none = await api.get(`/api/v2/platform/schools/${w.A.id}/people?q=Teacher`).set(bearer(support));
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe("REASON_REQUIRED");

    // each look is a visit in the school's own log
    const visits = await w.db.school(w.A.id, (tx) => tx.platformAccessLog.count({ where: { schoolId: w.A.id, platformUserId: supportId, access: "read" } }));
    expect(visits).toBeGreaterThanOrEqual(5);
  });
});

describe("console: a new password for a member of staff", () => {
  it("is for super admins and onboarding, and only for this school's staff", async () => {
    expect((await reset(w.A.id, shared, support)).status).toBe(403);
    for (const id of [w.m.parentA.id, w.m.studentA.id, w.m.adminB.id, randomUUID(), "not-an-id"]) {
      const res = await reset(w.A.id, id);
      expect(res.status, id).toBe(404);
      expect(res.body.error.message).toBe("Member of staff not found.");
    }
  });

  it("signs a person who uses two schools out at both, lifts a lock, and both schools' logs say so", async () => {
    const email = w.people.accountantB.email!;
    const atA = await signIn(app, email, { surface: "admin", school: w.A.code });
    const atB = await signIn(app, email, { surface: "admin", school: w.B.code });
    // five wrong passwords: password sign-in is locked for 15 minutes
    const redis = app.get<Redis>(REDIS);
    await redis.set(`erp:auth:fail:pw:${email.toLowerCase()}`, 5, "EX", 900);
    const locked = await api.post("/api/v2/auth/password").send({ identifier: email, password: PASSWORD, surface: "admin", client: "app" });
    expect(locked.body.error.code).toBe("SIGN_IN_LOCKED");

    const res = await reset(w.A.id, shared);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: "Accountant B", email, phone: null, existingPerson: true });
    expect(res.body.temporaryPassword).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+[A-Z][a-z]+-\d{3}$/);

    for (const t of [atA, atB]) expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: t.refreshToken })).status).toBe(401);
    const old = await api.post("/api/v2/auth/password").send({ identifier: email, password: PASSWORD, surface: "admin", client: "app", school: w.B.code });
    expect(old.status).toBe(401);
    const fresh = await api
      .post("/api/v2/auth/password")
      .send({ identifier: email, password: res.body.temporaryPassword, surface: "admin", client: "app", school: w.B.code });
    expect(fresh.status).toBe(200);
    expect(fresh.body.me.user.mustChangePassword).toBe(true);

    const entry = (schoolId: string) =>
      w.db.school(schoolId, (tx) => tx.auditLog.findFirstOrThrow({ where: { schoolId, action: "auth.password_reset" }, orderBy: { id: "desc" } }));
    const a = await entry(w.A.id);
    expect(a).toMatchObject({ actorType: "platform", actorId: w.platform.id, subject: "Accountant B", after: { by: "platform", devices: 1, otherSchools: 1 } });
    const b = await entry(w.B.id);
    expect(b).toMatchObject({ actorType: "platform", subject: "Accountant B", after: { by: "platform", devices: 1, elsewhere: true } });
    expect(JSON.stringify([a, b])).not.toContain(res.body.temporaryPassword);
    // School B sees the platform's visit, without being told which school asked
    const visit = await w.db.school(w.B.id, (tx) =>
      tx.platformAccessLog.findFirstOrThrow({ where: { schoolId: w.B.id, access: "write" }, orderBy: { createdAt: "desc" } }),
    );
    expect(visit.reason).toBe("Signed Accountant B out after a password reset asked for at another school");
    expect(visit.path).not.toContain(w.A.id);
  });
});
