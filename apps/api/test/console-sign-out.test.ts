import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { signJwt } from "../src/auth/jwt";
import { env } from "../src/config/env";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

/**
 * Breach response: a super admin signs everyone at one school out at once
 * (a suspected leak, a lost office laptop with the admin panel open). Every
 * sign-in there ends on its next request, not when its token expires; the
 * other schools carry on; the school's own logs say who did it and why.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let superAdmin: string;
let onboarding: string;
let onboardingId: string;

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const platformToken = (id: string) => signJwt({ typ: "access", aud: "platform", sub: id }, env().JWT_SECRET, 600).token;
const signOutAll = (schoolId: string, body: unknown, token = superAdmin) =>
  api
    .post(`/api/v2/platform/schools/${schoolId}/sign-out-everyone`)
    .set(bearer(token))
    .send(body as object);
const me = (token: string) => api.get("/api/v2/auth/me").set(bearer(token));
const refresh = (refreshToken: string) => api.post("/api/v2/auth/refresh").send({ refreshToken });
/** Waits into the next whole second: an access token's issue time is in seconds. */
const nextSecond = () => new Promise((r) => setTimeout(r, 1100 - (Date.now() % 1000)));

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  superAdmin = platformToken(w.platform.id);
  const u = await w.db.platform(async (tx) =>
    tx.platformUser.create({
      data: { email: `onboarding-${w.tag}@test.local`, name: "Test onboarding", passwordHash: await hashPassword(PASSWORD), role: "onboarding" },
    }),
  );
  onboardingId = u.id;
  onboarding = platformToken(u.id);
});
afterAll(async () => {
  if (w) {
    await w.db.platform(async (tx) => {
      // the test schools carry the platform users' visits
      await tx.school.deleteMany({ where: { id: { in: [w.A.id, w.B.id] } } });
      await tx.platformUser.deleteMany({ where: { id: onboardingId } });
    });
    await w.cleanup();
  }
  await app?.close();
});

describe("console: sign everyone out of a school", () => {
  it("is for super admins, with a reason, at a school that exists", async () => {
    expect((await signOutAll(w.A.id, { reason: "Suspected leak, ticket 91" }, onboarding)).status).toBe(403);
    const short = await signOutAll(w.A.id, { reason: "no" });
    expect(short.status).toBe(422);
    expect(JSON.stringify(short.body)).toContain("Say why, in a few words");
    expect((await signOutAll("01a28043-0000-7000-8000-000000000000", { reason: "Suspected leak, ticket 91" })).status).toBe(404);
    // nothing happened yet
    const detail = await api.get(`/api/v2/platform/schools/${w.A.id}`).set(bearer(superAdmin));
    expect(detail.body.signedOutAt).toBeNull();
  });

  it("ends every sign-in at the school at once; the other school carries on; people sign in again as usual", async () => {
    const admin = await signIn(app, w.people.adminA.email!, { surface: "admin", school: w.A.code });
    const teacher = await signIn(app, w.people.teacherA.phone!, { school: w.A.code });
    const other = await signIn(app, w.people.adminB.email!, { surface: "admin", school: w.B.code });
    for (const t of [admin, teacher, other]) expect((await me(t.accessToken)).status).toBe(200);

    const res = await signOutAll(w.A.id, { reason: "Suspected leak, ticket 91" });
    expect(res.status).toBe(200);
    expect(res.body.sessions).toBeGreaterThanOrEqual(2);
    expect(Date.parse(res.body.signedOutAt)).toBeGreaterThan(Date.now() - 60_000);

    // School A: the access tokens stop now (they had up to 15 minutes left), and they can't be renewed
    for (const t of [admin, teacher]) {
      expect((await me(t.accessToken)).status).toBe(401);
      expect((await refresh(t.refreshToken)).status).toBe(401);
    }
    // School B: untouched
    expect((await me(other.accessToken)).status).toBe(200);
    const renewed = await refresh(other.refreshToken);
    expect(renewed.status).toBe(200);

    // the console shows when; the school's logs say who and why
    const detail = await api.get(`/api/v2/platform/schools/${w.A.id}`).set(bearer(superAdmin));
    expect(detail.body.signedOutAt).toBe(res.body.signedOutAt);
    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "auth.sign_out_everyone" } }));
    expect(audit).toMatchObject({ actorType: "platform", actorId: w.platform.id, entity: "school", entityId: w.A.id });
    expect(audit!.after).toMatchObject({ reason: "Suspected leak, ticket 91", sessions: res.body.sessions });
    const visit = await w.db.school(w.A.id, (tx) => tx.platformAccessLog.findFirst({ where: { schoolId: w.A.id, path: { endsWith: "/sign-out-everyone" } } }));
    expect(visit).toMatchObject({ reason: "Suspected leak, ticket 91", access: "write", method: "POST" });
    const revoked = await w.db.school(w.A.id, (tx) => tx.refreshToken.count({ where: { schoolId: w.A.id, revokedReason: "signed_out_by_platform" } }));
    expect(revoked).toBeGreaterThanOrEqual(2);
    expect(await w.db.school(w.B.id, (tx) => tx.refreshToken.count({ where: { schoolId: w.B.id, revokedReason: "signed_out_by_platform" } }))).toBe(0);

    // a new sign-in afterwards works as before
    await nextSecond();
    const again = await signIn(app, w.people.teacherA.phone!, { school: w.A.code });
    expect((await me(again.accessToken)).status).toBe(200);
    expect((await refresh(again.refreshToken)).status).toBe(200);
  });

  it("the school admin's audit log can read it", async () => {
    await nextSecond();
    const admin = await signIn(app, w.people.adminA.email!, { surface: "admin", school: w.A.code });
    const log = await api.get("/api/v2/audit?action=auth.sign_out_everyone").set(bearer(admin.accessToken));
    expect(log.status).toBe(200);
    expect(log.body.items[0]).toMatchObject({ action: "auth.sign_out_everyone", actor: { name: "Test Super Admin (platform)" } });
  });
});
