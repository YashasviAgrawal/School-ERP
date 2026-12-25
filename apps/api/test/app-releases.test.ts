import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { env } from "../src/config/env";
import { signJwt } from "../src/auth/jwt";
import { startApp } from "./app";
import { PASSWORD, client, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let brand: string;
let superAdmin: string;
let support: string;
const madePlatform: string[] = [];

const platformToken = (id: string) => signJwt({ typ: "access", aud: "platform", sub: id }, env().JWT_SECRET, 600).token;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const appHeaders = (version: string, platform = "android") => ({
  "x-client": "mobile",
  "x-app-brand": brand,
  "x-app-platform": platform,
  "x-app-version": version,
});
const STORE = "https://play.google.com/store/apps/details?id=in.yourerp.test";

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  brand = `t-${w.tag.toLowerCase()}`.slice(0, 40);
  superAdmin = platformToken(w.platform.id);
  const u = await w.db.platform(async (tx) =>
    tx.platformUser.create({
      data: { email: `support-apps-${w.tag}@test.local`, name: "Test support", passwordHash: await hashPassword(PASSWORD), role: "support" },
    }),
  );
  madePlatform.push(u.id);
  support = platformToken(u.id);
  // an app signs people in only once it is registered; this one reaches every school
  await w.db.platform((tx) => tx.appClient.create({ data: { brand, name: "Test app" } }));
});

afterAll(async () => {
  if (w) {
    await w.db.platform(async (tx) => {
      await tx.appRelease.deleteMany({ where: { brand } });
      await tx.appClient.deleteMany({ where: { brand } });
      await tx.platformUser.deleteMany({ where: { id: { in: madePlatform } } });
    });
    await w.cleanup();
  }
  await app?.close();
});

async function setRule(body: Record<string, unknown>, platform = "android", token = superAdmin) {
  return api
    .put(`/api/v2/platform/app-releases/${brand}/${platform}`)
    .set(bearer(token))
    .send({ minVersion: null, latestVersion: null, storeUrl: null, note: null, ...body });
}

async function appSignIn(version: string | null) {
  const res = await api
    .post("/api/v2/auth/password")
    .set(version ? appHeaders(version) : {})
    .send({ identifier: w.people.teacherA.phone!, password: PASSWORD, surface: "app", client: "app" });
  return res;
}

describe("keeping the apps up to date", () => {
  it("tells an app with no rule, or with no app headers, that nothing needs doing", async () => {
    const none = await api.get("/api/v2/public/app-config").set(appHeaders("0.1.0"));
    expect(none.status).toBe(200);
    expect(none.body).toEqual({ update: "none", minSupportedVersion: null, latestVersion: null, storeUrl: null, note: null });
    const bare = await api.get("/api/v2/public/app-config");
    expect(bare.body.update).toBe("none");
  });

  it("lets only super admins set a rule, and checks it", async () => {
    expect((await setRule({ minVersion: "1.2.0", latestVersion: "1.4.0", storeUrl: STORE }, "android", support)).status).toBe(403);
    const school = await appSignIn(null);
    expect((await api.get("/api/v2/platform/app-releases").set(bearer(school.body.tokens.accessToken))).status).toBe(401);

    const noStore = await setRule({ minVersion: "1.2.0", latestVersion: "1.4.0" });
    expect(noStore.status).toBe(422);
    expect(noStore.body.error.message).toMatch(/store link/);
    expect((await setRule({ minVersion: "1.5.0", latestVersion: "1.4.0", storeUrl: STORE })).status).toBe(422);
    expect((await setRule({ minVersion: "1.2", storeUrl: STORE })).status).toBe(422);
    expect(
      (
        await api
          .put(`/api/v2/platform/app-releases/${brand}/windows`)
          .set(bearer(superAdmin))
          .send({ minVersion: null, latestVersion: null, storeUrl: null, note: null })
      ).status,
    ).toBe(404);

    const ok = await setRule({ minVersion: "1.2.0", latestVersion: "1.4.0", storeUrl: STORE, note: "Fees can be paid by UPI" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ brand, platform: "android", minVersion: "1.2.0", latestVersion: "1.4.0", storeUrl: STORE, updatedBy: "Test Super Admin" });
    // the web app needs no store link: reloading the page is its update
    const web = await setRule({ minVersion: null, latestVersion: "1.4.0", storeUrl: STORE }, "web");
    expect(web.status).toBe(200);
    expect(web.body.storeUrl).toBeNull();
  });

  it("answers each version with what to do", async () => {
    const at = async (version: string, platform = "android") => (await api.get("/api/v2/public/app-config").set(appHeaders(version, platform))).body;
    expect(await at("1.1.9")).toEqual({
      update: "required",
      minSupportedVersion: "1.2.0",
      latestVersion: "1.4.0",
      storeUrl: STORE,
      note: "Fees can be paid by UPI",
    });
    expect((await at("1.2.0")).update).toBe("available");
    expect((await at("1.10.0")).update).toBe("none");
    expect(await at("1.3.0", "web")).toMatchObject({ update: "available", storeUrl: null });
    expect((await at("1.0.0", "ios")).update).toBe("none");
  });

  it("knows the app by its X-Client-Id, as by the headers builds from before it send", async () => {
    const byId = (version: string, id: string) => api.get("/api/v2/public/app-config").set({ "x-client-id": id, "x-app-version": version });
    expect((await byId("1.1.9", `app.${brand}.android`)).body).toMatchObject({ update: "required", storeUrl: STORE });
    expect((await byId("1.3.0", `app.${brand}.web`)).body).toMatchObject({ update: "available", storeUrl: null });
    // the X-Client-Id wins when both come; the admin panel and console are never an app
    expect((await byId("1.1.9", `app.${brand}.ios`).set({ "x-app-brand": brand, "x-app-platform": "android" })).body.update).toBe("none");
    expect((await byId("1.1.9", "admin-web").set({ "x-app-brand": brand, "x-app-platform": "android" })).body.update).toBe("none");
    // something that isn't a client id leaves the old headers to say
    expect((await byId("1.1.9", "mobile").set({ "x-app-brand": brand, "x-app-platform": "android" })).body.update).toBe("required");
  });

  it("answers 426 to an app below the oldest working version, but still serves its version check, the health check, renewal and sign-out", async () => {
    const tooOld = await appSignIn("1.1.0");
    expect(tooOld.status).toBe(426);
    expect(tooOld.body.error.code).toBe("APP_UPDATE_REQUIRED");

    const signedIn = await appSignIn("1.3.0");
    expect(signedIn.status).toBe(200);
    const token = signedIn.body.tokens.accessToken as string;
    expect((await api.get("/api/v2/auth/me").set(bearer(token)).set(appHeaders("1.3.0"))).status).toBe(200);
    const blocked = await api.get("/api/v2/auth/me").set(bearer(token)).set(appHeaders("1.1.0"));
    expect(blocked.status).toBe(426);
    expect(blocked.body.error.message).toMatch(/Please update/);
    // the admin panel sends no app headers, so it never meets the rule
    expect((await api.get("/api/v2/auth/me").set(bearer(token))).status).toBe(200);
    expect((await api.get("/api/v2/health").set(appHeaders("1.1.0"))).status).toBe(200);
    expect((await api.get("/api/v2/public/app-config").set(appHeaders("1.1.0"))).body.update).toBe("required");
    // the session is kept while the person updates: renewal still works, and the new token is refused until they do
    const renewed = await api.post("/api/v2/auth/refresh").set(appHeaders("1.1.0")).send({ refreshToken: signedIn.body.tokens.refreshToken, client: "app" });
    expect(renewed.status).toBe(200);
    expect((await api.get("/api/v2/auth/me").set(bearer(renewed.body.tokens.accessToken)).set(appHeaders("1.1.0"))).status).toBe(426);
    expect((await api.get("/api/v2/auth/me").set(bearer(renewed.body.tokens.accessToken)).set(appHeaders("1.3.0"))).status).toBe(200);
    expect((await api.post("/api/v2/auth/sign-out").set(appHeaders("1.1.0")).send({ refreshToken: renewed.body.tokens.refreshToken })).status).toBeLessThan(
      300,
    );
  });

  it("records the app and version on each sign-in and renewal, and counts them for the console", async () => {
    const first = await appSignIn("1.3.0");
    expect(first.status).toBe(200);
    const renewed = await api.post("/api/v2/auth/refresh").set(appHeaders("1.4.0")).send({ refreshToken: first.body.tokens.refreshToken, client: "app" });
    expect(renewed.status).toBe(200);
    // a renewal without app headers keeps the app it was last renewed from
    const again = await api.post("/api/v2/auth/refresh").send({ refreshToken: renewed.body.tokens.refreshToken, client: "app" });
    expect(again.status).toBe(200);
    const other = await appSignIn("1.2.5");
    expect(other.status).toBe(200);

    const list = await api.get("/api/v2/platform/app-releases").set(bearer(support));
    expect(list.status).toBe(200);
    expect(list.body.days).toBe(30);
    expect(list.body.apps[0].brand).toBe("common");
    const mine = list.body.apps.find((a: { brand: string }) => a.brand === brand);
    expect(mine.schools).toEqual(["Test School A"]);
    const android = mine.platforms.find((p: { platform: string }) => p.platform === "android");
    expect(android.inUse).toEqual([
      { version: "1.4.0", count: 1 },
      { version: "1.2.5", count: 1 },
    ]);
    expect(mine.platforms.map((p: { platform: string }) => p.platform)).toEqual(["android", "ios", "web"]);
  });
});
