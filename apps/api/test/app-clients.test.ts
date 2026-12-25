import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { env } from "../src/config/env";
import { signJwt } from "../src/auth/jwt";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { PASSWORD, client, world, type World } from "./world";

/**
 * The design: "Each app build has a client_id registered in app_clients,
 * mapped to one school or to all schools. At login the server collects the
 * user's links, keeps only those the app's client is allowed, and issues a
 * token for that scope. A School A token can never contain a School B student."
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let sms: ConsoleSmsSender;
let redis: Redis;
let superAdmin: string;
let support: string;
let appA: string; // School A's own app
let appB: string; // School B's own app
const madePlatform: string[] = [];

const platformToken = (id: string) => signJwt({ typ: "access", aud: "platform", sub: id }, env().JWT_SECRET, 600).token;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const from = (brand: string, lang = "en") => ({ "x-client-id": `app.${brand}.android`, "x-app-version": "1.0.0", "accept-language": lang });
const codeFor = (phone: string) => /(\d{6})/.exec(sms.lastTo(phone)?.text ?? "")?.[1];

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  sms = app.get(SMS_SENDER);
  redis = app.get(REDIS);
  appA = `t-a-${w.tag}`;
  appB = `t-b-${w.tag}`;
  superAdmin = platformToken(w.platform.id);
  const u = await w.db.platform(async (tx) =>
    tx.platformUser.create({
      data: { email: `support-clients-${w.tag}@test.local`, name: "Test support", passwordHash: await hashPassword(PASSWORD), role: "support" },
    }),
  );
  madePlatform.push(u.id);
  support = platformToken(u.id);
  // the parent of two (a child in A and one in B) signs in with a password here, to keep codes out of most tests
  await w.db.platform(async (tx) => tx.user.update({ where: { id: w.people.parent.id }, data: { passwordHash: await hashPassword(PASSWORD) } }));
});

afterAll(async () => {
  if (w) {
    await w.db.platform(async (tx) => {
      await tx.appClient.deleteMany({ where: { brand: { in: [appA, appB, `t-gone-${w.tag}`] } } });
      await tx.platformUser.deleteMany({ where: { id: { in: madePlatform } } });
    });
    await w.cleanup();
  }
  await app?.close();
});

const register = (brand: string, body: { name: string; schoolId: string | null }, token = superAdmin) =>
  api.put(`/api/v2/platform/app-clients/${brand}`).set(bearer(token)).send(body);

const parentSignIn = (brand: string | null, extra: Record<string, unknown> = {}) =>
  api
    .post("/api/v2/auth/password")
    .set(brand ? from(brand) : {})
    .send({ identifier: w.people.parent.phone, password: PASSWORD, surface: "app", client: "app", ...extra });

describe("registering apps in the console", () => {
  it("lists the common app as reaching every school", async () => {
    const res = await api.get("/api/v2/platform/app-releases").set(bearer(support));
    expect(res.status).toBe(200);
    const common = res.body.apps.find((a: { brand: string }) => a.brand === "common");
    expect(common.client).toMatchObject({ name: "School ERP", school: null });
  });

  it("lets a super admin register a school's own app; support can't", async () => {
    expect((await register(appA, { name: "School A", schoolId: w.A.id }, support)).status).toBe(403);
    const res = await register(appA, { name: "  School A  ", schoolId: w.A.id });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      brand: appA,
      client: { name: "School A", school: { id: w.A.id, code: w.A.code, name: "Test School A" }, updatedBy: "Test Super Admin" },
    });
    expect(res.body.platforms).toHaveLength(3);
    expect((await register(appB, { name: "School B", schoolId: w.B.id })).status).toBe(200);
    const list = await api.get("/api/v2/platform/app-releases").set(bearer(support));
    expect(list.body.apps.find((a: { brand: string }) => a.brand === appB).client.school.id).toBe(w.B.id);
  });

  it("refuses a school for the common app, an unknown school, a bad id, and an empty name", async () => {
    const common = await register("common", { name: "School ERP", schoolId: w.A.id });
    expect(common.status).toBe(422);
    expect(common.body.error.details.schoolId).toEqual(["The common app reaches every school"]);
    expect((await register(appA, { name: "School A", schoolId: "01900000-0000-7000-8000-000000000000" })).status).toBe(404);
    expect((await register("Not A Slug", { name: "x", schoolId: null })).status).toBe(404);
    expect((await register(appA, { name: "   ", schoolId: w.A.id })).status).toBe(422);
  });

  it("removes an app, but never the common one", async () => {
    const gone = `t-gone-${w.tag}`;
    expect((await register(gone, { name: "Gone", schoolId: null })).status).toBe(200);
    expect((await api.delete(`/api/v2/platform/app-clients/${gone}`).set(bearer(support))).status).toBe(403);
    expect((await api.delete(`/api/v2/platform/app-clients/${gone}`).set(bearer(superAdmin))).status).toBe(204);
    expect((await api.delete(`/api/v2/platform/app-clients/${gone}`).set(bearer(superAdmin))).status).toBe(404);
    const common = await api.delete("/api/v2/platform/app-clients/common").set(bearer(superAdmin));
    expect(common.status).toBe(422);
    expect(common.body.error.message).toBe("The common app stays registered: it is the app for every school");
  });
});

describe("a school's own app reaches that school alone", () => {
  it("the common app (and a call naming no app) offers both of the parent's schools", async () => {
    for (const brand of ["common", null]) {
      const res = await parentSignIn(brand);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("choose");
      expect(res.body.choices.map((c: { school: { id: string } }) => c.school.id).sort()).toEqual([w.A.id, w.B.id].sort());
    }
  });

  it("School A's app signs the parent of two straight into School A, and its token lists and switches to nothing else", async () => {
    const res = await parentSignIn(appA);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.school.id).toBe(w.A.id);
    const token = res.body.tokens.accessToken;

    const list = await api.get("/api/v2/auth/memberships?surface=app").set(bearer(token)).set(from(appA));
    expect(list.body.map((m: { school: { id: string } }) => m.school.id)).toEqual([w.A.id]);
    // even when a later call says it is the common app: the sign-in started in School A's app
    const asCommon = await api.get("/api/v2/auth/memberships?surface=app").set(bearer(token)).set(from("common"));
    expect(asCommon.body.map((m: { school: { id: string } }) => m.school.id)).toEqual([w.A.id]);
    const sw = await api.post("/api/v2/auth/switch").set(bearer(token)).set(from(appA)).send({ membershipId: w.m.parentB.id, surface: "app", client: "app" });
    expect(sw.status).toBe(404);
  });

  it("a school code for another school doesn't widen the app's reach", async () => {
    const res = await parentSignIn(appA, { school: w.B.code.toLowerCase() });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({
      code: "NOT_IN_APP_SCHOOL",
      message: "This account is not registered with Test School A. Please contact the school office.",
    });
  });

  it("someone with no place in the app's school is told so, in the design's words, in Hindi too", async () => {
    const teacher = { identifier: w.people.teacherA.phone, password: PASSWORD, surface: "app", client: "app" };
    const res = await api.post("/api/v2/auth/password").set(from(appB)).send(teacher);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe("This account is not registered with Test School B. Please contact the school office.");
    const hi = await api.post("/api/v2/auth/password").set(from(appB, "hi")).send(teacher);
    expect(hi.body.error.message).toBe("यह खाता Test School B में दर्ज नहीं है। कृपया स्कूल ऑफ़िस से संपर्क करें।");

    // by code: "This number is not registered with School A."
    const phone = w.people.teacherA.phone!;
    await redis.del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
    expect((await api.post("/api/v2/auth/otp/request").set(from(appB)).send({ phone })).status).toBe(200);
    const code = codeFor(phone)!;
    const byCode = await api.post("/api/v2/auth/otp/verify").set(from(appB)).send({ phone, code, client: "app" });
    expect(byCode.status).toBe(403);
    expect(byCode.body.error.message).toBe("This number is not registered with Test School B. Please contact the school office.");
  });

  it("a student signs in on their own school's app only", async () => {
    const body = { school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" };
    const other = await api.post("/api/v2/auth/student").set(from(appB)).send(body);
    expect(other.status).toBe(403);
    expect(other.body.error.message).toBe("This student is not registered with Test School B. Please contact the school office.");
    const own = await api.post("/api/v2/auth/student").set(from(appA)).send(body);
    expect(own.status).toBe(200);
    expect(own.body.me.school.id).toBe(w.A.id);
  });

  it("an app that isn't registered signs no one in and gets no code sent", async () => {
    const res = await parentSignIn(`t-nosuch-${w.tag}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({
      code: "APP_NOT_REGISTERED",
      message: "This app isn't set up for signing in yet. Please contact the school office.",
    });
    const phone = w.people.parent.phone!;
    await redis.del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
    const before = sms.outbox.length;
    expect(
      (
        await api
          .post("/api/v2/auth/otp/request")
          .set(from(`t-nosuch-${w.tag}`))
          .send({ phone })
      ).status,
    ).toBe(403);
    expect(sms.outbox.length).toBe(before);
  });

  it("builds from before X-Client-Id are known by their brand header", async () => {
    const res = await api
      .post("/api/v2/auth/password")
      .set({ "x-app-brand": appA, "x-app-platform": "ios", "x-app-version": "1.0.0" })
      .send({ identifier: w.people.parent.phone, password: PASSWORD, surface: "app", client: "app" });
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.school.id).toBe(w.A.id);
  });

  it("a call that names its app but no version is held to the app's school all the same", async () => {
    const signIn = (brand: string) =>
      api
        .post("/api/v2/auth/password")
        .set({ "x-client-id": `app.${brand}.web` })
        .send({ identifier: w.people.parent.phone, password: PASSWORD, surface: "app", client: "app" });
    const res = await signIn(appA);
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.school.id).toBe(w.A.id);
    // and its renewal, also without a version, keeps it School A's app's
    const renewed = await api
      .post("/api/v2/auth/refresh")
      .set({ "x-client-id": "app.common.web" })
      .send({ refreshToken: res.body.tokens.refreshToken, client: "app" });
    const list = await api.get("/api/v2/auth/memberships?surface=app").set(bearer(renewed.body.tokens.accessToken));
    expect(list.body.map((m: { school: { id: string } }) => m.school.id)).toEqual([w.A.id]);
    expect((await signIn(`t-nosuch-${w.tag}`)).body.error.code).toBe("APP_NOT_REGISTERED");
  });

  it("moving an app to another school ends its sign-ins at the next renewal", async () => {
    const res = await parentSignIn(appA);
    const refreshToken = res.body.tokens.refreshToken;
    const renewed = await api.post("/api/v2/auth/refresh").set(from(appA)).send({ refreshToken, client: "app" });
    expect(renewed.status).toBe(200);

    expect((await register(appA, { name: "School A", schoolId: w.B.id })).status).toBe(200);
    const after = await api.post("/api/v2/auth/refresh").set(from(appA)).send({ refreshToken: renewed.body.tokens.refreshToken, client: "app" });
    expect(after.status).toBe(401);
    expect((await register(appA, { name: "School A", schoolId: w.A.id })).status).toBe(200);
  });

  it("a renewal can't move a sign-in to another app", async () => {
    const res = await parentSignIn(appA);
    // renewed with the common app's headers: it stays School A's app's sign-in
    const renewed = await api.post("/api/v2/auth/refresh").set(from("common")).send({ refreshToken: res.body.tokens.refreshToken, client: "app" });
    expect(renewed.status).toBe(200);
    const list = await api.get("/api/v2/auth/memberships?surface=app").set(bearer(renewed.body.tokens.accessToken));
    expect(list.body.map((m: { school: { id: string } }) => m.school.id)).toEqual([w.A.id]);
  });

  it("a switch keeps the app even when the call names none", async () => {
    // School A's app reaching every school for a moment: the parent switches, and the new sign-in is still that app's
    expect((await register(appA, { name: "School A", schoolId: null })).status).toBe(200);
    const res = await parentSignIn(appA, { school: w.A.code.toLowerCase() });
    const sw = await api
      .post("/api/v2/auth/switch")
      .set(bearer(res.body.tokens.accessToken))
      .send({ membershipId: w.m.parentB.id, surface: "app", client: "app" });
    expect(sw.status).toBe(200);
    expect((await register(appA, { name: "School A", schoolId: w.A.id })).status).toBe(200);
    // School A's app no longer reaches B: that sign-in ends at its renewal
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: sw.body.tokens.refreshToken, client: "app" })).status).toBe(401);
  });
});

describe("what a school's own app sees after signing in", () => {
  it("Link a child lists and links that school's children only", async () => {
    const own = await parentSignIn(appA);
    const token = own.body.tokens.accessToken;
    const schools = await api.get("/api/v2/my/link-child/schools?q=Test School").set(bearer(token)).set(from(appA));
    expect(schools.body.map((s: { code: string }) => s.code)).toEqual([w.A.code]);
    const elsewhere = await api
      .post("/api/v2/my/link-child")
      .set(bearer(token))
      .set(from(appA))
      .send({ school: w.B.code, admissionNo: "NOPE-1", dateOfBirth: "2015-01-01", relation: "father" });
    expect(elsewhere.status).toBe(404);

    const common = await parentSignIn("common", { school: w.A.code.toLowerCase() });
    const all = await api.get("/api/v2/my/link-child/schools?q=Test School").set(bearer(common.body.tokens.accessToken)).set(from("common"));
    expect(all.body.map((s: { code: string }) => s.code)).toEqual(expect.arrayContaining([w.A.code, w.B.code]));
  });

  it("a phone on a school's own app hears from that school only, whatever school code it sends", async () => {
    const own = await parentSignIn(appA);
    const token = `ExponentPushToken[app-a-${w.tag}]`;
    const put = await api
      .put("/api/v2/notifications/devices")
      .set(bearer(own.body.tokens.accessToken))
      .set(from(appA))
      .send({ token, platform: "android", brand: w.B.code });
    expect(put.status).toBe(200);
    const row = await w.db.platform((tx) => tx.pushDevice.findUnique({ where: { token }, select: { brandSchoolId: true } }));
    expect(row?.brandSchoolId).toBe(w.A.id);

    const common = await parentSignIn("common", { school: w.A.code.toLowerCase() });
    await api.put("/api/v2/notifications/devices").set(bearer(common.body.tokens.accessToken)).set(from("common")).send({ token, platform: "android" });
    expect((await w.db.platform((tx) => tx.pushDevice.findUnique({ where: { token }, select: { brandSchoolId: true } })))?.brandSchoolId).toBeNull();
    await w.db.platform((tx) => tx.pushDevice.deleteMany({ where: { token } }));
  });
});
