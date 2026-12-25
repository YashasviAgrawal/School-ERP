import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * How long staff stay signed in to the admin panel without using it: one
 * setting per school (Team access), carried on the profile the panel loads.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let adminA: string;
let adminB: string;
let teacher: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  adminA = (await signIn(app, w.people.adminA.email!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("signing staff out when idle", () => {
  it("starts at 30 minutes, on the setting and on the profile", async () => {
    const res = await api.get("/api/v2/team/sign-in-settings").set(auth(adminA));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ idleMinutes: 30 });
    const me = await api.get("/api/v2/auth/me").set(auth(teacher));
    expect(me.body.idleMinutes).toBe(30);
  });

  it("is changed by whoever manages team access, for their own school only, and logged", async () => {
    const res = await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ idleMinutes: 60 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ idleMinutes: 60 });

    expect((await api.get("/api/v2/auth/me").set(auth(adminA))).body.idleMinutes).toBe(60);
    expect((await api.get("/api/v2/auth/me").set(auth(teacher))).body.idleMinutes).toBe(60);
    // the other school keeps its own
    expect((await api.get("/api/v2/team/sign-in-settings").set(auth(adminB))).body).toMatchObject({ idleMinutes: 30 });

    const log = await api.get("/api/v2/audit?action=team.idle").set(auth(adminA));
    expect(log.body.items).toHaveLength(1);
    expect(log.body.items[0]).toMatchObject({ action: "team.idle", subject: "Signing out when idle", before: { idleMinutes: 30 }, after: { idleMinutes: 60 } });

    // saving the same again changes nothing, so nothing new is logged
    await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ idleMinutes: 60 });
    expect((await api.get("/api/v2/audit?action=team.idle").set(auth(adminA))).body.items).toHaveLength(1);
  });

  it("takes only the times on offer", async () => {
    for (const idleMinutes of [0, 45, 1440, "30", null]) {
      const res = await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ idleMinutes });
      expect(res.status).toBe(422);
    }
    const bad = await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ idleMinutes: 45 });
    expect(JSON.stringify(bad.body)).toContain("Choose 15, 30, 60, 120 or 240 minutes.");
    // and the database holds the line too
    await expect(w.db.school(w.A.id, (tx) => tx.school.update({ where: { id: w.A.id }, data: { idleMinutes: 45 } }))).rejects.toThrow();
  });

  it("is closed to people without team access", async () => {
    expect((await api.get("/api/v2/team/sign-in-settings").set(auth(teacher))).status).toBe(403);
    expect((await api.put("/api/v2/team/sign-in-settings").set(auth(teacher)).send({ idleMinutes: 240 })).status).toBe(403);
    expect((await api.get("/api/v2/team/sign-in-settings")).status).toBe(401);
  });
});
