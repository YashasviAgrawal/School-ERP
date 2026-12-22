import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * People > Parents: every parent of the school's students, one row per
 * person, with their children and how they use the app; a teacher sees the
 * parents of their own sections only. A parent's new mobile number is
 * confirmed with a code and ends their sign-ins here.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let sms: ConsoleSmsSender;
let redis: Redis;
let admin: string;
let teacher: string;
let accountant: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const sections: Record<string, string> = {};
let n = 0;
const made: string[] = [];
/** a fresh mobile number as typed (10 digits) */
const mobile = () => {
  const m = `8${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};
const codeFor = (phone: string) => /(\d{6})/.exec(sms.lastTo(phone)?.text ?? "")?.[1];
const cool = (phone: string) => redis.del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);

type Item = {
  userId: string;
  name: string;
  phone: string | null;
  app: string;
  children: { name: string; classLabel: string | null; relation: string; status: string }[];
};
const list = async (token: string, query = "") => {
  const res = await api.get(`/api/v2/parents${query}`).set(auth(token));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { items: Item[]; total: number; nextCursor: string | null; counts: Record<string, number> };
};
/** A parent signs in to the app with an SMS code; returns the refresh token. */
const appSignIn = async (phone: string) => {
  await cool(phone);
  await api.post("/api/v2/auth/otp/request").send({ phone, surface: "app" });
  const res = await api.post("/api/v2/auth/otp/verify").send({ phone, code: codeFor(phone), surface: "app", client: "app", school: w.A.code });
  expect(res.body.status, JSON.stringify(res.body)).toBe("signed_in");
  return res.body.tokens.refreshToken as string;
};

const rakesh = mobile();
const neha = mobile();
let rakeshId: string;
let nehaId: string;
let kabirId: string;
let rakeshRefresh: string;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  sms = app.get(SMS_SENDER);
  redis = app.get(REDIS);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6", "Class 7"], sections: ["A", "B"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const x of k.sections) sections[`${k.name.replace("Class ", "")} ${x.name}`] = x.id;
  // the teacher is class teacher of 6 A only
  await api.put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;

  const admit = async (name: string, section: string, guardians: { name: string; phone: string; relation: string }[]) => {
    const res = await api.post("/api/v2/students").set(auth(admin)).send({ name, gender: "male", sectionId: sections[section], guardians });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; guardians: { userId: string; name: string }[] };
  };
  const aarav = await admit("Aarav Sharma", "6 A", [
    { name: "Rakesh Sharma", phone: rakesh, relation: "father" },
    { name: "Typed Differently", phone: w.people.parent.phone!, relation: "mother" },
  ]);
  rakeshId = aarav.guardians.find((g) => g.name === "Rakesh Sharma")!.userId;
  await admit("Diya Sharma", "7 B", [{ name: "Rakesh Sharma", phone: rakesh, relation: "father" }]);
  const kabir = await admit("Kabir Mehta", "7 A", [{ name: "Neha Mehta", phone: neha, relation: "mother" }]);
  kabirId = kabir.id;
  nehaId = kabir.guardians[0]!.userId;

  // an accountant: sees parents' numbers, can't edit students
  const email = `parents-acc-${w.tag}@test.local`;
  await api.post("/api/v2/team").set(auth(admin)).send({ name: "Accounts Here", email, roleId: w.A.roles.accountant, password: "Test@1234" });
  accountant = (await signIn(app, email)).accessToken;
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ phone: { in: made } }, { email: { contains: w.tag } }] } }));
  await w?.cleanup();
  await app?.close();
});

describe("the parents list", () => {
  it("has one row per person, with every child of theirs and this year's class", async () => {
    const page = await list(admin);
    expect(page.items.map((p) => p.name)).toEqual(["Neha Mehta", "Parent of two", "Rakesh Sharma"]);
    const r = page.items.find((p) => p.userId === rakeshId)!;
    expect(r.phone).toBe(`+91${rakesh}`);
    expect(r.children.map((c) => [c.name, c.classLabel, c.relation])).toEqual([
      ["Aarav Sharma", "6 A", "father"],
      ["Diya Sharma", "7 B", "father"],
    ]);
    // the parent in two schools shows this school's child only
    expect(page.items.find((p) => p.name === "Parent of two")!.children.map((c) => c.name)).toEqual(["Aarav Sharma"]);
    expect(page.counts).toEqual({ all: 3, using: 0, never: 3, closed: 0 });
    expect(page.items.every((p) => p.app === "never")).toBe(true);
  });

  it("tells who uses the app, and who no longer has a child here", async () => {
    rakeshRefresh = await appSignIn(`+91${rakesh}`);
    const using = await list(admin, "?app=using");
    expect(using.items.map((p) => p.name)).toEqual(["Rakesh Sharma"]);
    expect(using.items[0]!.app).toBe("using");

    // no read-only time after leaving at this school, so access ends at once
    expect((await api.put("/api/v2/parents/leavers").set(auth(admin)).send({ days: 0 })).body).toMatchObject({ days: 0 });
    const left = await api.put(`/api/v2/students/${kabirId}/status`).set(auth(admin)).send({ status: "left", leftOn: "2026-12-01", reason: "Moved to Delhi" });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const closed = await list(admin, "?app=closed");
    expect(closed.items.map((p) => [p.name, p.app, p.children[0]!.status])).toEqual([["Neha Mehta", "closed", "left"]]);
    expect(closed.counts).toEqual({ all: 3, using: 1, never: 1, closed: 1 });
  });

  it("finds a parent by name, child, admission number or part of the number", async () => {
    expect((await list(admin, "?q=diya")).items.map((p) => p.name)).toEqual(["Rakesh Sharma"]);
    expect((await list(admin, `?q=${rakesh.slice(-5)}`)).items.map((p) => p.name)).toEqual(["Rakesh Sharma"]);
    expect((await list(admin, "?q=neha")).items.map((p) => p.name)).toEqual(["Neha Mehta"]);
    const page = await list(admin, "?q=sharma");
    expect(page.items.map((p) => p.name)).toEqual(["Parent of two", "Rakesh Sharma"]);
    expect(page.counts.all).toBe(2);
  });

  it("pages through the list", async () => {
    const first = await list(admin, "?limit=2");
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe("2");
    const second = await list(admin, `?limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((p) => p.name)).toEqual(["Rakesh Sharma"]);
    expect(second.nextCursor).toBeNull();
  });

  it("shows a teacher the parents of their own sections only", async () => {
    const page = await list(teacher);
    expect(page.items.map((p) => p.name)).toEqual(["Parent of two", "Rakesh Sharma"]);
    // and only the children they teach
    expect(page.items.find((p) => p.userId === rakeshId)!.children.map((c) => c.name)).toEqual(["Aarav Sharma"]);
    expect((await api.get(`/api/v2/parents/${nehaId}`).set(auth(teacher))).status).toBe(404);
  });
});

describe("a parent's page", () => {
  it("has their children, how many phones are signed in, and whether they use another school", async () => {
    const r = await api.get(`/api/v2/parents/${rakeshId}`).set(auth(admin));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "Rakesh Sharma", app: "using", devices: 1, otherSchools: false });
    expect(r.body.children).toHaveLength(2);
    const shared = await api.get(`/api/v2/parents/${w.people.parent.id}`).set(auth(admin));
    expect(shared.body.otherSchools).toBe(true);
    // staff, students and made-up ids aren't parents here
    for (const id of [w.people.adminA.id, w.people.student.id, "00000000-0000-7000-8000-000000000000", "nope"]) {
      expect((await api.get(`/api/v2/parents/${id}`).set(auth(admin))).status).toBe(404);
    }
  });
});

describe("changing a parent's mobile number", () => {
  it("is for whoever edits students, and not for a number already in use or the same one", async () => {
    expect((await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(accountant)).send({ phone: mobile() })).status).toBe(403);
    expect((await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(teacher)).send({ phone: mobile() })).status).toBe(403);
    const taken = await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(admin)).send({ phone: neha });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe("PHONE_TAKEN");
    expect((await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(admin)).send({ phone: rakesh })).status).toBe(422);
    expect((await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(admin)).send({ phone: "12345" })).status).toBe(422);
  });

  it("isn't done here for a parent who uses another school", async () => {
    const res = await api.post(`/api/v2/parents/${w.people.parent.id}/number-code`).set(auth(admin)).send({ phone: mobile() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("USES_ANOTHER_SCHOOL");
  });

  it("needs the code sent to the new number, then ends the parent's sign-ins and logs it", async () => {
    const next = mobile();
    const full = `+91${next}`;
    await cool(full);
    const sent = await api.post(`/api/v2/parents/${rakeshId}/number-code`).set(auth(admin)).send({ phone: next });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ sent: true, resendIn: 30, expiresIn: 300 });
    const code = codeFor(full)!;
    expect(code).toMatch(/^\d{6}$/);

    const wrong = await api
      .put(`/api/v2/parents/${rakeshId}/phone`)
      .set(auth(admin))
      .send({ phone: next, code: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("WRONG_CODE");

    const done = await api.put(`/api/v2/parents/${rakeshId}/phone`).set(auth(admin)).send({ phone: next, code });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ phone: full, devices: 0 });
    // the old sign-in is over; the new number signs in
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: rakeshRefresh })).status).toBe(401);
    rakeshRefresh = await appSignIn(full);

    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "guardian.phone" } }));
    expect(log).toMatchObject({ subject: "Rakesh Sharma", before: { phoneEnding: rakesh.slice(-4) }, after: { phoneEnding: next.slice(-4), devices: 1 } });
  });
});

describe("signing a parent out", () => {
  it("ends their app sign-ins here, for whoever edits students, and logs it", async () => {
    expect((await api.post(`/api/v2/parents/${rakeshId}/sign-out`).set(auth(accountant))).status).toBe(403);
    const res = await api.post(`/api/v2/parents/${rakeshId}/sign-out`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.devices).toBe(0);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: rakeshRefresh })).status).toBe(401);
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "guardian.sign_out" } }));
    expect(log).toMatchObject({ subject: "Rakesh Sharma", after: { devices: 1 } });
  });

  it("lets an accountant see the list", async () => {
    expect((await list(accountant)).counts.all).toBe(3);
  });
});
