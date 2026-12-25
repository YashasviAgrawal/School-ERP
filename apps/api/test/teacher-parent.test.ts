import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, PASSWORD, signIn, world, type World } from "./world";

// The design's edge case: "Teacher is also a parent in the same school — the
// teacher app for work, the student/parent app for their child: one account,
// two scopes." The app's first screen says which side the person wants, Home
// moves between them in one tap, and each side sees only its own data.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let child: string;
let teacherPhone: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

type Choice = { membershipId: string; school: { id: string }; role: { key: string | null; audience: string } };

/** The app's SMS sign-in, as a person who picked `as` on the first screen (or nothing). */
const otp = async (phone: string, extra: Record<string, unknown> = {}) => {
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  return api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code, ...extra });
};

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacherPhone = w.people.teacherA.phone!;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 4"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const sectionId = s.body.classes[0].sections[0].id as string;
  // the teacher's daughter is admitted with the teacher's own number as her mother's
  const r = await api
    .post("/api/v2/students")
    .set(auth(admin))
    .send({ name: "Nisha Rao", sectionId, admissionDate: "2026-04-01", guardians: [{ name: "Mother", phone: teacherPhone.slice(3), relation: "mother" }] });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  child = r.body.id;
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("a teacher who is also a parent at the same school", () => {
  it("keeps one account (and their own name) with two roles there", async () => {
    const rows = await w.db.school(w.A.id, (tx) =>
      tx.membership.findMany({ where: { schoolId: w.A.id, userId: w.people.teacherA.id, status: "active" }, include: { role: true } }),
    );
    expect(rows.map((m) => m.role.key).sort()).toEqual(["parent", "teacher"]);
    const user = await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: w.people.teacherA.id } }));
    expect(user.name).toBe("Teacher A");
  });

  it("with no side chosen, picks between them", async () => {
    const res = await otp(teacherPhone);
    expect(res.body.status).toBe("choose");
    expect((res.body.choices as Choice[]).map((c) => c.role.audience).sort()).toEqual(["parent", "staff"]);
    expect(new Set((res.body.choices as Choice[]).map((c) => c.school.id))).toEqual(new Set([w.A.id]));
  });

  it("lands in the side picked on the app's first screen, by SMS code or password", async () => {
    const asTeacher = await otp(teacherPhone, { as: "staff" });
    expect(asTeacher.body.status, JSON.stringify(asTeacher.body)).toBe("signed_in");
    expect(asTeacher.body.me.role.key).toBe("teacher");
    expect(asTeacher.body.me.alsoHere.role).toMatchObject({ key: "parent", audience: "parent" });
    expect(asTeacher.body.me.otherMemberships).toBe(1);

    const asParent = await otp(teacherPhone, { as: "parent" });
    expect(asParent.body.status).toBe("signed_in");
    expect(asParent.body.me.role.key).toBe("parent");
    expect(asParent.body.me.alsoHere.role).toMatchObject({ key: "teacher", audience: "staff" });

    const byPassword = await api
      .post("/api/v2/auth/password")
      .send({ identifier: teacherPhone, password: PASSWORD, client: "app", school: w.A.code, as: "parent" });
    expect(byPassword.body.status).toBe("signed_in");
    expect(byPassword.body.me.role.key).toBe("parent");

    const odd = await api.post("/api/v2/auth/password").send({ identifier: teacherPhone, password: PASSWORD, client: "app", as: "principal" });
    expect(odd.status).toBe(422);
  });

  it("switches sides in one tap, and each side sees only its own data", async () => {
    const teacher = (await otp(teacherPhone, { as: "staff" })).body;
    // the teacher side: their classes, not the family app
    expect((await api.get("/api/v2/students").set(auth(teacher.tokens.accessToken))).status).not.toBe(403);
    expect((await api.get("/api/v2/my/children").set(auth(teacher.tokens.accessToken))).body).toEqual([]);

    const moved = await api
      .post("/api/v2/auth/switch")
      .set(auth(teacher.tokens.accessToken))
      .send({ membershipId: teacher.me.alsoHere.membershipId, client: "app" });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.me.role.key).toBe("parent");
    expect(moved.body.me.alsoHere.membershipId).toBe(teacher.me.membershipId);
    const parent = moved.body.tokens.accessToken as string;
    // the parent side: only her own child, and none of the school's lists
    const kids = await api.get("/api/v2/my/children").set(auth(parent));
    expect(kids.body.map((k: { id: string }) => k.id)).toEqual([child]);
    expect((await api.get("/api/v2/students").set(auth(parent))).status).toBe(403);
    // the old side's sign-in on this device ended with the switch: it can't be renewed
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: teacher.tokens.refreshToken })).status).toBe(401);
  });

  it("a person with one side keeps it whatever the first screen said", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: w.people.adminA.email, password: PASSWORD, client: "app", as: "parent" });
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.role.audience).toBe("staff");
    expect(res.body.me.alsoHere).toBeNull();
  });

  it("loses the parent side when the child leaves and the school keeps no access after", async () => {
    expect((await api.put("/api/v2/parents/leavers").set(auth(admin)).send({ days: 0 })).status).toBe(200);
    const left = await api.put(`/api/v2/students/${child}/status`).set(auth(admin)).send({ status: "left", leftOn: "2026-12-01", reason: "Moved" });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const res = await otp(teacherPhone, { as: "parent" });
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.role.key).toBe("teacher");
    expect(res.body.me.alsoHere).toBeNull();
    expect(res.body.me.otherMemberships).toBe(0);
  });
});
