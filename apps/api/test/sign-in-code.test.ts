import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { trustToken } from "../src/auth/sign-in-code";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

/**
 * The admin panel's second sign-in step: a school asks for a code by SMS
 * after the password (Team access); a browser can be trusted for 30 days;
 * staff with no mobile sign in with the password alone, and are listed.
 */
let app: INestApplication;
let w: World;
let sms: ConsoleSmsSender;
let redis: Redis;
let api: ReturnType<typeof client>;
let adminA: string;
let adminB: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const codeFor = (phone: string) => /(\d{6})/.exec(sms.lastTo(phone)?.text ?? "")?.[1];
const cookies = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"] ?? "");
const trustOf = (res: { headers: Record<string, unknown> }) => /erp_tb=([^;]+)/.exec(cookies(res))?.[1];
/** the code cooldown, so a test can ask again straight away */
const cool = (phone: string) => redis.del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);

const adminPassword = (identifier: string, opts: { trust?: string; password?: string } = {}) => {
  const req = api.post("/api/v2/auth/password");
  if (opts.trust) req.set("cookie", `erp_tb=${opts.trust}`);
  return req.send({ identifier, password: opts.password ?? PASSWORD, surface: "admin", client: "web" });
};
const lastSignIn = async (userId: string) =>
  (
    await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "auth.sign_in", actorId: userId }, orderBy: { createdAt: "desc" } }),
    )
  )?.after as {
    method?: string;
  };

beforeAll(async () => {
  app = await startApp();
  w = await world();
  sms = app.get(SMS_SENDER);
  redis = app.get(REDIS);
  api = client(app);
  adminA = (await signIn(app, w.people.adminA.email!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("the admin panel's sign-in code", () => {
  it("is off until the school turns it on, and lists the staff with no mobile", async () => {
    const a = await api.get("/api/v2/team/sign-in-settings").set(auth(adminA));
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ idleMinutes: 30, signInCode: false, withoutMobile: { count: 0, names: [] } });
    const b = await api.get("/api/v2/team/sign-in-settings").set(auth(adminB));
    expect(b.body.withoutMobile).toEqual({ count: 2, names: ["Accountant B", "Admin B"] });

    const res = await adminPassword(w.people.adminA.email!);
    expect(res.body.status).toBe("signed_in");
  });

  it("is turned on by whoever manages team access, logged, and closed to others", async () => {
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    expect((await api.put("/api/v2/team/sign-in-settings").set(auth(teacher)).send({ signInCode: true })).status).toBe(403);
    expect((await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({})).status).toBe(422);

    const res = await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ signInCode: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ idleMinutes: 30, signInCode: true });
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "team.sign_in_code" } }));
    expect(log).toMatchObject({ before: { signInCode: false }, after: { signInCode: true } });
    // the other school keeps its own
    expect((await api.get("/api/v2/team/sign-in-settings").set(auth(adminB))).body.signInCode).toBe(false);
  });

  it("asks for a code after a right password, sent to the person's own mobile, with no sign-in yet", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const res = await adminPassword(w.people.adminA.email!);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "code", phoneEnding: phone.slice(-4), resendIn: 30, expiresIn: 300 });
    expect(res.body.tokens).toBeUndefined();
    expect(cookies(res)).not.toMatch(/erp_rt=/);
    expect(codeFor(phone)).toMatch(/^\d{6}$/);
    // a wrong password never gets this far
    const wrong = await adminPassword(w.people.adminA.email!, { password: "not-it" });
    expect(wrong.status).toBe(401);
  });

  it("refuses a wrong code and a made-up step", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const code = codeFor(phone)!;
    const wrong = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("WRONG_CODE");
    const madeUp = await api.post("/api/v2/auth/code/verify").send({ stepToken: "x".repeat(40), code });
    expect(madeUp.status).toBe(401);
    expect(madeUp.body.error.code).toBe("SELECTION_EXPIRED");
  });

  it("signs in with the code, and trusts the browser for 30 days when asked", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const res = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: codeFor(phone), trust: true, client: "web" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe("signed_in");
    expect(res.body.me.school.id).toBe(w.A.id);
    const set = cookies(res);
    expect(set).toMatch(/erp_rt=/);
    const tb = ([] as string[]).concat((res.headers["set-cookie"] as unknown as string[]) ?? []).find((c) => c.startsWith("erp_tb="))!;
    expect(tb).toMatch(/Path=\/api\/v2\/auth/);
    expect(tb).toMatch(/HttpOnly/);
    expect(tb).toMatch(/SameSite=Lax/);
    // about 30 days
    const days = (Date.parse(/Expires=([^;]+)/.exec(tb)![1]!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect((await lastSignIn(w.people.adminA.id)).method).toBe("password_code");

    // the code is used up
    const again = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: codeFor(phone), client: "web" });
    expect(again.status).toBe(401);

    // the trusted browser goes straight in, and the log says how
    const trusted = await adminPassword(w.people.adminA.email!, { trust: trustOf(res) });
    expect(trusted.body.status).toBe("signed_in");
    expect((await lastSignIn(w.people.adminA.id)).method).toBe("password_trusted");
  });

  it("doesn't trust a browser unless asked, nor for the app", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const res = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: codeFor(phone), client: "web" });
    expect(res.body.status).toBe("signed_in");
    expect(cookies(res)).not.toMatch(/erp_tb=/);
    // the code is the admin panel's: the app signs in as before
    expect((await signIn(app, w.people.adminA.email!)).accessToken).toBeTruthy();
  });

  it("trusts a browser for its own person only", async () => {
    const teacher = await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: w.people.teacherA.id } }));
    const forTeacher = trustToken(teacher).token;
    await cool(w.people.adminA.phone!);
    const res = await adminPassword(w.people.adminA.email!, { trust: forTeacher });
    expect(res.body.status).toBe("code");
  });

  it("forgets every trusted browser when the person signs out everywhere", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const res = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: codeFor(phone), trust: true, client: "app" });
    // the app gets no trust; take one from the web
    expect(res.body.status).toBe("signed_in");
    await cool(phone);
    const webStep = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const web = await api.post("/api/v2/auth/code/verify").send({ stepToken: webStep, code: codeFor(phone), trust: true, client: "web" });
    const trust = trustOf(web)!;
    expect(trust).toBeTruthy();
    await new Promise((r) => setTimeout(r, 5));

    const out = await api.post("/api/v2/auth/sign-out-everywhere").set(auth(res.body.tokens.accessToken));
    expect(out.status).toBe(204);
    expect(cookies(out)).toMatch(/erp_tb=;/);
    await cool(phone);
    expect((await adminPassword(w.people.adminA.email!, { trust })).body.status).toBe("code");
  });

  it("forgets every trusted browser when the password changes", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const web = await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: codeFor(phone), trust: true, client: "web" });
    const trust = trustOf(web)!;
    expect((await adminPassword(w.people.adminA.email!, { trust })).body.status).toBe("signed_in");

    // a new password (here, set by the school or the platform team)
    await w.db.platform(async (tx) => tx.user.update({ where: { id: w.people.adminA.id }, data: { passwordHash: await hashPassword(PASSWORD) } }));
    await cool(phone);
    expect((await adminPassword(w.people.adminA.email!, { trust })).body.status).toBe("code");
  });

  it("sends another code only after the wait, to the same mobile", async () => {
    const phone = w.people.adminA.phone!;
    await cool(phone);
    const step = (await adminPassword(w.people.adminA.email!)).body.stepToken;
    const first = codeFor(phone);
    const soon = await api.post("/api/v2/auth/code/resend").send({ stepToken: step });
    expect(soon.status).toBe(429);
    await redis.del(`erp:auth:otp:cool:${phone}`);
    const later = await api.post("/api/v2/auth/code/resend").send({ stepToken: step });
    expect(later.status).toBe(200);
    expect(later.body).toEqual({ sent: true, resendIn: 30, expiresIn: 300 });
    const second = codeFor(phone);
    // only the newest code works
    if (first !== second) {
      expect((await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: first, client: "web" })).status).toBe(401);
    }
    expect((await api.post("/api/v2/auth/code/verify").send({ stepToken: step, code: second, client: "web" })).body.status).toBe("signed_in");
    expect((await api.post("/api/v2/auth/code/resend").send({ stepToken: "nope-nope-nope" })).status).toBe(401);
  });

  it("lets staff with no mobile in with the password alone, and says so in the log", async () => {
    expect((await api.put("/api/v2/team/sign-in-settings").set(auth(adminB)).send({ signInCode: true })).status).toBe(200);
    const res = await adminPassword(w.people.adminB.email!);
    expect(res.body.status).toBe("signed_in");
    const log = await w.db.school(w.B.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.B.id, action: "auth.sign_in", actorId: w.people.adminB.id }, orderBy: { createdAt: "desc" } }),
    );
    expect(log?.after).toMatchObject({ method: "password_no_mobile" });
  });

  it("asks a person in two schools when either school asks, then offers both", async () => {
    // the teacher also keeps the accounts at school B, which doesn't ask
    await api.put("/api/v2/team/sign-in-settings").set(auth(adminB)).send({ signInCode: false });
    await w.db.school(w.B.id, (tx) => tx.membership.create({ data: { schoolId: w.B.id, userId: w.people.teacherA.id, roleId: w.B.roles.accountant } }));
    const phone = w.people.teacherA.phone!;
    await cool(phone);
    const res = await adminPassword(phone);
    expect(res.body.status).toBe("code");
    const done = await api.post("/api/v2/auth/code/verify").send({ stepToken: res.body.stepToken, code: codeFor(phone), client: "web" });
    expect(done.body.status).toBe("choose");
    expect(done.body.choices).toHaveLength(2);
  });

  it("stops asking when the school turns it off", async () => {
    expect((await api.put("/api/v2/team/sign-in-settings").set(auth(adminA)).send({ signInCode: false })).body.signInCode).toBe(false);
    expect((await adminPassword(w.people.adminA.email!)).body.status).toBe("signed_in");
  });
});
