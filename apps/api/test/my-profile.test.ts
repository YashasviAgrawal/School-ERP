import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * The design's profile for staff: "employee ID, name, photo, contact,
 * qualifications, joining date, this session's assignments", and "teachers
 * can change their own photo and contact details; everything else goes
 * through the admin". From the app: their own profile, their address and
 * their photo; the office keeps the rest, and their sign-in.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let adminB: string;
let teacher: string;
let parent: string;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;
const audit = async (action: string) =>
  (await api.get(`/api/v2/audit?action=${action}`).set(auth(admin))).body.items as {
    subject: string;
    actor: { name: string };
    before: unknown;
    after: unknown;
  }[];

async function otp(phone: string) {
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  const r = await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.tokens.accessToken as string;
}

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  parent = await otp(w.people.parent.phone!);
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A"], subjects: ["Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  await api.put(`/api/v2/academics/sections/${s.body.classes[0].sections[0].id}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });
  await api
    .patch(`/api/v2/staff/${w.m.teacherA.id}`)
    .set(auth(admin))
    .send({ employeeNo: "emp-7", designation: "TGT Mathematics", qualification: "M.Sc., B.Ed.", joinedOn: "2019-07-01" });
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("a member of staff's own profile", () => {
  it("shows what the school keeps and what they teach this year", async () => {
    const r = await api.get("/api/v2/my/profile").set(auth(teacher));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      membershipId: w.m.teacherA.id,
      name: "Teacher A",
      phone: w.people.teacherA.phone,
      employeeNo: "EMP-7",
      designation: "TGT Mathematics",
      qualification: "M.Sc., B.Ed.",
      joinedOn: "2019-07-01",
      classTeacherOf: ["6 A"],
      address: null,
      photoUrl: null,
    });
  });

  it("is for staff only", async () => {
    const p = await api.get("/api/v2/my/profile").set(auth(parent));
    expect(p.status).toBe(404);
    expect((await api.patch("/api/v2/my/profile").set(auth(parent)).send({ address: "Somewhere" })).status).toBe(404);
    expect((await api.post("/api/v2/my/profile/photo/upload").set(auth(parent)).send({ contentType: "image/png", size: PNG.length })).status).toBe(404);
    expect((await api.get("/api/v2/my/profile")).status).toBe(401);
  });

  it("changes their address, and nothing the office keeps", async () => {
    const r = await api
      .patch("/api/v2/my/profile")
      .set(auth(teacher))
      .send({ address: "  12, Civil Lines, Jaipur  ", designation: "Principal", employeeNo: "EMP-1", name: "Someone else" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ address: "12, Civil Lines, Jaipur", designation: "TGT Mathematics", employeeNo: "EMP-7", name: "Teacher A" });
    // the office sees it on the staff profile
    expect((await api.get(`/api/v2/staff/${w.m.teacherA.id}`).set(auth(admin))).body.address).toBe("12, Civil Lines, Jaipur");
    const [entry] = await audit("profile.update");
    expect(entry).toMatchObject({
      subject: "Teacher A",
      actor: { name: "Teacher A" },
      before: { address: null },
      after: { address: "12, Civil Lines, Jaipur" },
    });

    // saving it unchanged leaves no entry; clearing it is allowed
    await api.patch("/api/v2/my/profile").set(auth(teacher)).send({ address: "12, Civil Lines, Jaipur" });
    expect(await audit("profile.update")).toHaveLength(1);
    expect(
      (
        await api
          .patch("/api/v2/my/profile")
          .set(auth(teacher))
          .send({ address: "x".repeat(301) })
      ).status,
    ).toBe(422);
    expect((await api.patch("/api/v2/my/profile").set(auth(teacher)).send({ address: "" })).body.address).toBeNull();
    await api.patch("/api/v2/my/profile").set(auth(teacher)).send({ address: "12, Civil Lines, Jaipur" });
  });

  it("changes their photo: a picture only, from their school's own folder", async () => {
    expect((await api.post("/api/v2/my/profile/photo/upload").set(auth(teacher)).send({ contentType: "application/pdf", size: 100 })).status).toBe(422);
    expect(
      (
        await api
          .post("/api/v2/my/profile/photo/upload")
          .set(auth(teacher))
          .send({ contentType: "image/png", size: 6 * 1024 * 1024 })
      ).status,
    ).toBe(422);
    // the office's own upload route still needs "Add and edit staff"
    expect((await api.post("/api/v2/uploads").set(auth(teacher)).send({ purpose: "staff-photo", contentType: "image/png", size: PNG.length })).status).toBe(
      403,
    );

    const ticket = await api.post("/api/v2/my/profile/photo/upload").set(auth(teacher)).send({ contentType: "image/png", size: PNG.length, name: "me.png" });
    expect(ticket.status, JSON.stringify(ticket.body)).toBe(200);
    expect(ticket.body.key).toMatch(new RegExp(`^schools/${w.A.id}/staff-photo/`));
    expect((await api.put(pathOf(ticket.body.url)).set("content-type", "image/png").send(PNG)).status).toBe(201);

    const foreign = await api
      .put("/api/v2/my/profile/photo")
      .set(auth(teacher))
      .send({ key: `schools/${w.B.id}/staff-photo/${randomUUID()}.png`, contentType: "image/png", size: PNG.length });
    expect(foreign.status).toBe(403);

    const set = await api
      .put("/api/v2/my/profile/photo")
      .set(auth(teacher))
      .send({ key: ticket.body.key, contentType: "image/png", size: PNG.length, name: "me.png" });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.photoUrl).toBeTruthy();
    expect((await api.get(pathOf(set.body.photoUrl))).status).toBe(200);
    expect((await api.get(`/api/v2/staff/${w.m.teacherA.id}`).set(auth(admin))).body.photoUrl).toBeTruthy();
    const [entry] = await audit("profile.photo");
    expect(entry).toMatchObject({ subject: "Teacher A", actor: { name: "Teacher A" }, after: { photo: true } });
  });

  it("is their own school's: another school's admin can't see it", async () => {
    // School B's admin has a profile there (or none), never School A's teacher
    const b = await api.get("/api/v2/my/profile").set(auth(adminB));
    expect(b.status).toBe(200);
    expect(b.body.membershipId).not.toBe(w.m.teacherA.id);
    expect(b.body.address).toBeNull();
  });
});
