import type { INestApplication } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signJwt } from "../src/auth/jwt";
import { env } from "../src/config/env";
import { letterheadOf } from "../src/files/pdf-kit";
import type { FileStore } from "../src/files/store";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * Settings > School profile: the school keeps its contact, address, board,
 * logo and colour up to date; the platform's own fields are shown, not changed.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let adminA: string;
let adminB: string;
let teacher: string;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;
const audit = (action: string) => api.get(`/api/v2/audit?action=${action}`).set(auth(adminA));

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

describe("the school profile", () => {
  it("shows what the school keeps and what the platform keeps", async () => {
    expect((await api.get("/api/v2/school/profile").set(auth(adminA))).body.currentYear).toBeNull();
    await w.db.school(w.A.id, (tx) =>
      tx.academicSession.create({
        data: { schoolId: w.A.id, name: "2026-27", startsOn: new Date("2026-04-01T00:00:00Z"), endsOn: new Date("2027-03-31T00:00:00Z"), status: "current" },
      }),
    );
    const res = await api.get("/api/v2/school/profile").set(auth(adminA));
    expect(res.status).toBe(200);
    const a = await w.db.platform((tx) => tx.school.findUniqueOrThrow({ where: { id: w.A.id } }));
    expect(res.body).toMatchObject({ name: a.name, code: a.code, contact: null, logoUrl: null, status: a.status });
    expect(res.body.adminUrl).toMatch(/^https?:\/\//);
    expect(res.body.currentYear).toMatchObject({ name: "2026-27", startsOn: "2026-04-01", endsOn: "2027-03-31" });
  });

  it("saves the contact, address, board and colour, and logs only what changed", async () => {
    const res = await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({
        board: "CBSE",
        address: { line1: "12 Civil Lines", city: "Jaipur", state: "Rajasthan", pincode: "302006" },
        contact: { phone: "0141 2345678", email: "Office@School.test", website: "www.school.test" },
        color: "#0f766e",
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      board: "CBSE",
      address: { line1: "12 Civil Lines", city: "Jaipur", pincode: "302006" },
      contact: { phone: "0141 2345678", email: "Office@School.test", website: "www.school.test" },
      color: "#0f766e",
    });
    // the panel's colour follows at once
    expect((await api.get("/api/v2/auth/me").set(auth(teacher))).body.school.color).toBe("#0f766e");

    // only the phone changes: only the phone is logged
    await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "98290 12345", email: "Office@School.test", website: "www.school.test" } });
    const log = (await audit("school.profile")).body.items;
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ before: { phone: "0141 2345678" }, after: { phone: "98290 12345", fields: ["phone"] } });
    expect(log[1].after.fields).toEqual(["board", "address", "phone", "email", "website", "color"]);

    // the same again changes nothing and logs nothing
    await api.put("/api/v2/school/profile").set(auth(adminA)).send({ board: "CBSE", color: "#0f766e" });
    expect((await audit("school.profile")).body.items).toHaveLength(2);

    // emptied fields are cleared
    const cleared = await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "", email: "", website: "" }, board: null });
    expect(cleared.body).toMatchObject({ contact: null, board: null });
  });

  it("shows the platform console the contact the school keeps", async () => {
    const platform = signJwt({ typ: "access", aud: "platform", sub: w.platform.id }, env().JWT_SECRET, 600).token;
    const consoleView = async () => (await api.get(`/api/v2/platform/schools/${w.A.id}`).set(auth(platform))).body;
    await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "0141 2345678", email: "office@school.test", website: "www.school.test" } });
    expect((await consoleView()).contact).toEqual({ phone: "0141 2345678", email: "office@school.test", website: "www.school.test" });
    // and in the list of schools
    const listed = (await api.get("/api/v2/platform/schools").set(auth(platform))).body.find((x: { id: string }) => x.id === w.A.id);
    expect(listed.contact.phone).toBe("0141 2345678");
    // only what the school gave
    await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "", email: "office@school.test", website: "" } });
    expect((await consoleView()).contact).toEqual({ email: "office@school.test" });
    await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "", email: "", website: "" } });
    expect((await consoleView()).contact).toBeNull();
    // a bad row written by hand doesn't break the page
    await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { contact: { phone: 12 } } }));
    expect((await consoleView()).contact).toBeNull();
    await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { contact: Prisma.DbNull } }));
  });

  it("refuses what isn't a phone, an email, a web address, a PIN code or a colour", async () => {
    for (const body of [
      { contact: { phone: "12" } },
      { contact: { phone: "call the office" } },
      { contact: { email: "office@" } },
      { contact: { website: "not a site" } },
      { address: { pincode: "3020" } },
      { color: "teal" },
      { board: "Hogwarts" },
    ]) {
      const res = await api.put("/api/v2/school/profile").set(auth(adminA)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
  });

  it("is for the school's own profile only, and for people who manage settings", async () => {
    await api
      .put("/api/v2/school/profile")
      .set(auth(adminA))
      .send({ contact: { phone: "0141 2345678" } });
    const b = await api.get("/api/v2/school/profile").set(auth(adminB));
    const bName = (await w.db.platform((tx) => tx.school.findUniqueOrThrow({ where: { id: w.B.id } }))).name;
    expect(b.body).toMatchObject({ name: bName, contact: null });
    expect((await api.get("/api/v2/school/profile").set(auth(teacher))).status).toBe(403);
    expect((await api.put("/api/v2/school/profile").set(auth(teacher)).send({ color: "#000000" })).status).toBe(403);
    expect((await api.post("/api/v2/school/logo/upload").set(auth(teacher)).send({ contentType: "image/png", size: 10 })).status).toBe(403);
    expect((await api.get("/api/v2/school/profile")).status).toBe(401);
  });

  it("uploads, replaces and removes the logo in the school's own folder", async () => {
    expect((await api.post("/api/v2/school/logo/upload").set(auth(adminA)).send({ contentType: "image/gif", size: 10 })).status).toBe(422);
    const ticket = await api.post("/api/v2/school/logo/upload").set(auth(adminA)).send({ contentType: "image/png", size: PNG.length, name: "crest.png" });
    expect(ticket.status).toBe(200);
    expect(ticket.body.key).toMatch(new RegExp(`^schools/${w.A.id}/school-logo/`));
    expect((await api.put(pathOf(ticket.body.url)).set("content-type", "image/png").send(PNG)).status).toBe(201);

    // another school's key is refused
    const foreign = await api
      .put("/api/v2/school/logo")
      .set(auth(adminA))
      .send({ key: `schools/${w.B.id}/school-logo/${randomUUID()}.png`, contentType: "image/png", size: PNG.length });
    expect(foreign.status).toBe(403);

    const set = await api
      .put("/api/v2/school/logo")
      .set(auth(adminA))
      .send({ key: ticket.body.key, contentType: "image/png", size: PNG.length, name: "crest.png" });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.logoUrl).toContain(`/api/v2/public/schools/${w.A.id}/logo?v=`);
    expect((await api.get("/api/v2/auth/me").set(auth(teacher))).body.school.logoUrl).toBe(set.body.logoUrl);

    const entries = (await audit("school.logo")).body.items;
    expect(entries[0]).toMatchObject({ action: "school.logo", after: { logo: true, file: "crest.png" } });
    expect(entries[0].actor.type).toBe("user");

    const removed = await api.delete("/api/v2/school/logo").set(auth(adminA));
    expect(removed.body.logoUrl).toBeNull();
    expect((await audit("school.logo")).body.items[0]).toMatchObject({ after: { logo: false } });
  });
});

describe("the letterhead", () => {
  const store = {} as FileStore;
  it("prints the office's phone, email and website under the address", async () => {
    const lh = await letterheadOf(store, {
      name: "St. Test",
      board: "CBSE",
      address: { city: "Jaipur" },
      contact: { phone: "0141 2345678", email: "office@school.test", website: "https://www.school.test" },
      brand: {},
    });
    expect(lh.contact).toBe("Phone 0141 2345678  ·  office@school.test  ·  www.school.test");
    expect((await letterheadOf(store, { name: "St. Test", board: null, address: null, contact: null, brand: {} })).contact).toBeNull();
    // a hand-edited row can't break a PDF
    expect((await letterheadOf(store, { name: "St. Test", board: null, address: null, contact: { phone: 12 }, brand: {} })).contact).toBeNull();
  });
});
