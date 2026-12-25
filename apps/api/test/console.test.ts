import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@erp/db";
import { env } from "../src/config/env";
import { signJwt } from "../src/auth/jwt";
import { totp } from "../src/auth/totp";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";
import { strFromU8, unzipSync } from "fflate";
import { ExportService } from "../src/console/export.service";
import { ROUTES } from "./isolation/routes";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
const made = { schools: [] as string[], users: [] as string[], plans: [] as string[], platform: [] as string[] };

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const reason = (r: string) => ({ "x-erp-reason": encodeURIComponent(r) });
const platformToken = (id: string) => signJwt({ typ: "access", aud: "platform", sub: id }, env().JWT_SECRET, 600).token;

let superAdmin: string;
let onboarding: string;
let support: string;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  superAdmin = platformToken(w.platform.id);
  const hash = await hashPassword(PASSWORD);
  for (const role of ["onboarding", "support"] as const) {
    const u = await w.db.platform((tx) =>
      tx.platformUser.create({ data: { email: `${role}-${w.tag}@test.local`, name: `Test ${role}`, passwordHash: hash, role } }),
    );
    made.platform.push(u.id);
    if (role === "onboarding") onboarding = platformToken(u.id);
    else support = platformToken(u.id);
  }
});

afterAll(async () => {
  if (w) {
    await w.db.platform(async (tx) => {
      // the test schools carry visits by the console users made here
      await tx.school.deleteMany({ where: { id: { in: [...made.schools, w.A.id, w.B.id] } } });
      await tx.user.deleteMany({ where: { id: { in: made.users } } });
      await tx.plan.deleteMany({ where: { id: { in: made.plans } } });
      await tx.platformUser.deleteMany({ where: { id: { in: made.platform } } });
    });
    await w.cleanup();
  }
  await app?.close();
});

const newSchool = (n: string, extra: Record<string, unknown> = {}) => ({
  name: `Console Test School ${n}`,
  code: `C${n}${w.tag}`.toUpperCase().slice(0, 20),
  slug: `c-${n}-${w.tag}`,
  board: "CBSE",
  address: { city: "Jaipur", state: "Rajasthan" },
  planId: "",
  brand: { color: "#0f766e", appName: "Test App" },
  admin: { name: "Priya Admin", email: `priya-${n}-${w.tag}@test.local` },
  ...extra,
});

async function planOf(schoolId: string) {
  return (await w.db.platform((tx) => tx.school.findUniqueOrThrow({ where: { id: schoolId } }))).planId!;
}

describe("console: who may call it", () => {
  it("refuses a school's token on every console route", async () => {
    const school = (await signIn(app, w.people.adminA.email!)).accessToken;
    const routes = Object.entries(ROUTES).filter(([k, r]) => r.kind === "platform" && !k.includes("/platform/auth/"));
    const open: string[] = [];
    for (const [route] of routes) {
      const [method, path] = route.split(" ") as [string, string];
      const res = await api[method.toLowerCase() as "get"](path.replace(/:\w+/g, w.A.id)).set(bearer(school)).set(reason("Trying from a school")).send({});
      if (res.status !== 401) open.push(`${route} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });

  it("lets support read but not change schools; onboarding sets schools up; plans and the team are for super admins", async () => {
    expect((await api.get("/api/v2/platform/schools").set(bearer(support))).status).toBe(200);
    expect((await api.post("/api/v2/platform/schools").set(bearer(support)).send({})).status).toBe(403);
    expect(
      (await api.put(`/api/v2/platform/schools/${w.B.id}/status`).set(bearer(support)).send({ status: "suspended", reason: "Testing access" })).status,
    ).toBe(403);
    expect((await api.post("/api/v2/platform/plans").set(bearer(onboarding)).send({})).status).toBe(403);
    expect((await api.get("/api/v2/platform/team").set(bearer(onboarding))).status).toBe(403);
    expect((await api.get("/api/v2/platform/team").set(bearer(superAdmin))).status).toBe(200);
  });
});

describe("console: setting up a school", () => {
  let schoolId: string;
  let temp: string;
  let adminEmail: string;

  it("checks the form: reserved address, a sign-in contact, a known plan", async () => {
    const planId = await planOf(w.A.id);
    const reserved = await api
      .post("/api/v2/platform/schools")
      .set(bearer(onboarding))
      .send(newSchool("r", { slug: "console", planId }));
    expect(reserved.status).toBe(422);
    const noContact = await api
      .post("/api/v2/platform/schools")
      .set(bearer(onboarding))
      .send(newSchool("n", { planId, admin: { name: "Nobody" } }));
    expect(noContact.status).toBe(422);
    const avail = await api.get(`/api/v2/platform/schools/availability?code=${w.A.code}&slug=free-${w.tag}`).set(bearer(onboarding));
    expect(avail.body).toMatchObject({ code: false, slug: true });
    expect(avail.body.adminUrl).toContain(`free-${w.tag}`);
  });

  it("creates the school with its roles, plan, brand and first admin, with a temporary password shown once", async () => {
    const body = newSchool("x", { planId: await planOf(w.A.id) });
    adminEmail = body.admin.email;
    const res = await api.post("/api/v2/platform/schools").set(bearer(onboarding)).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    schoolId = res.body.school.id;
    made.schools.push(schoolId);
    temp = res.body.admin.temporaryPassword;
    expect(temp).toMatch(/^[A-Za-z]+-\d{3}$/);
    expect(res.body.admin).toMatchObject({ name: "Priya Admin", existingPerson: false });
    expect(res.body.school).toMatchObject({ code: body.code, slug: body.slug, status: "trial", brand: { color: "#0f766e", appName: "Test App" } });
    expect(res.body.school.adminUrl).toContain(body.slug);
    const items = Object.fromEntries(res.body.school.checklist.map((c: { key: string; done: boolean; upcoming: string | null }) => [c.key, c]));
    expect(items.details.done && items.brand.done && items.plan.done && items.admin.done).toBe(true);
    expect(items["admin-signed-in"].done).toBe(false);
    expect(items.classes).toMatchObject({ done: false, upcoming: null });
    // the plan has fees: nothing published yet
    expect(items.fees).toMatchObject({ done: false, upcoming: null });
    const year = await w.db.school(schoolId, (tx) => tx.academicSession.findMany({ where: { schoolId } }));
    expect(year.map((y) => y.status)).toEqual(["current"]);
    const user = await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { email: adminEmail } }));
    made.users.push(user.id);
    expect(user.mustChangePassword).toBe(true);
    const roles = await w.db.school(schoolId, (tx) => tx.role.count({ where: { schoolId } }));
    expect(roles).toBe(7);
  });

  it("refuses a second school with the same code", async () => {
    const dup = await api
      .post("/api/v2/platform/schools")
      .set(bearer(onboarding))
      .send(newSchool("x", { planId: await planOf(w.A.id), slug: `other-${w.tag}` }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("CODE_TAKEN");
  });

  it("makes the new admin choose their own password before anything else", async () => {
    const res = await api.post("/api/v2/auth/password").send({ identifier: adminEmail, password: temp, surface: "admin", client: "app" });
    expect(res.status).toBe(200);
    const token = res.body.tokens.accessToken;
    expect(res.body.me.user.mustChangePassword).toBe(true);
    const blocked = await api.get("/api/v2/roles").set(bearer(token));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect((await api.get("/api/v2/auth/me").set(bearer(token))).status).toBe(200);
    expect((await api.put("/api/v2/auth/password").set(bearer(token)).send({ current: temp, next: "MyOwnPass99" })).status).toBe(204);
    expect((await api.get("/api/v2/roles").set(bearer(token))).status).toBe(200);
    const me = await api.get("/api/v2/auth/me").set(bearer(token));
    expect(me.body.user.mustChangePassword).toBe(false);
    const detail = await api.get(`/api/v2/platform/schools/${schoolId}`).set(bearer(support));
    expect(detail.body.checklist.find((c: { key: string }) => c.key === "admin-signed-in").done).toBe(true);
  });

  it("opens a school's own data only with a reason, and the school sees every visit", async () => {
    const none = await api.get(`/api/v2/platform/schools/${schoolId}/admins`).set(bearer(support));
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe("REASON_REQUIRED");
    expect((await api.get(`/api/v2/platform/schools/${randomUUID()}/admins`).set(bearer(support)).set(reason("Support ticket 42"))).status).toBe(404);

    const admins = await api.get(`/api/v2/platform/schools/${schoolId}/admins`).set(bearer(support)).set(reason("Support ticket 42: admin can't sign in"));
    expect(admins.status).toBe(200);
    expect(admins.body).toHaveLength(1);
    expect(admins.body[0]).toMatchObject({ name: "Priya Admin", email: adminEmail, mustChangePassword: false });

    const admin =
      (await signIn(app, adminEmail, { surface: "admin" }).catch(() => null))?.accessToken ??
      (await api.post("/api/v2/auth/password").send({ identifier: adminEmail, password: "MyOwnPass99", surface: "admin", client: "app" })).body.tokens
        .accessToken;
    const seen = await api.get("/api/v2/audit/platform-visits").set(bearer(admin));
    expect(seen.status).toBe(200);
    const reasons = seen.body.items.map((v: { reason: string; who: { name: string } }) => `${v.who.name}: ${v.reason}`);
    expect(reasons).toContain("Test support: Support ticket 42: admin can't sign in");
    expect(reasons).toContain("Test onboarding: Set up the school");

    // the console sees the same log, without adding a visit for reading it
    const log = await api.get(`/api/v2/platform/schools/${schoolId}/visits`).set(bearer(support));
    expect(log.body.items.length).toBe(seen.body.items.length);

    // and the school's audit log names the platform as the actor
    const auditLog = await api.get("/api/v2/audit").set(bearer(admin));
    const create = auditLog.body.items.find((e: { action: string }) => e.action === "school.create");
    expect(create.actor.name).toBe("Test onboarding (platform)");
  });

  it("gives a locked-out admin a new temporary password and signs out their devices", async () => {
    const before = (await api.post("/api/v2/auth/password").send({ identifier: adminEmail, password: "MyOwnPass99", surface: "admin", client: "app" })).body
      .tokens;
    const admins = await api.get(`/api/v2/platform/schools/${schoolId}/admins`).set(bearer(onboarding)).set(reason("Setting up the school"));
    const reset = await api
      .post(`/api/v2/platform/schools/${schoolId}/admins/${admins.body[0].membershipId}/reset-password`)
      .set(bearer(onboarding))
      .set(reason("Admin forgot the password"));
    expect(reset.status).toBe(200);
    expect(reset.body.temporaryPassword).toMatch(/-\d{3}$/);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: before.refreshToken })).status).toBe(401);
    const again = await api
      .post("/api/v2/auth/password")
      .send({ identifier: adminEmail, password: reset.body.temporaryPassword, surface: "admin", client: "app" });
    expect(again.body.me.user.mustChangePassword).toBe(true);
    // another school's membership id answers 404, as if it didn't exist
    const other = await api
      .post(`/api/v2/platform/schools/${schoolId}/admins/${w.m.adminA.id}/reset-password`)
      .set(bearer(onboarding))
      .set(reason("Admin forgot the password"));
    expect(other.status).toBe(404);
  });

  it("adds an existing person as a second admin without changing their password", async () => {
    const res = await api
      .post(`/api/v2/platform/schools/${schoolId}/admins`)
      .set(bearer(onboarding))
      .set(reason("Setting up the school"))
      .send({ name: "Someone", email: w.people.adminB.email });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Admin B", existingPerson: true, temporaryPassword: null });
  });

  it("changes details and brand, audited in the school", async () => {
    const res = await api
      .patch(`/api/v2/platform/schools/${schoolId}`)
      .set(bearer(onboarding))
      .send({ name: "Console Test School Renamed", brand: { color: "#1d4ed8" }, customDomain: `admin.${w.tag}.example.in` });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Console Test School Renamed",
      brand: { color: "#1d4ed8", appName: "Test App" },
      customDomain: `admin.${w.tag}.example.in`,
    });
    const entry = await w.db.school(schoolId, (tx) => tx.auditLog.findFirstOrThrow({ where: { schoolId, action: "school.update" } }));
    expect(entry.before).toMatchObject({ name: "Console Test School x", color: "#0f766e" });
    expect(entry.after).toMatchObject({ name: "Console Test School Renamed", color: "#1d4ed8" });
  });
});

describe("console: status and plan", () => {
  it("lets onboarding take a school live, and only super admins suspend; a suspended school can't be used", async () => {
    // Admin B now also runs the school made above
    const admin = (await signIn(app, w.people.adminB.email!, { surface: "admin", school: w.B.code })).accessToken;
    expect(
      (await api.put(`/api/v2/platform/schools/${w.B.id}/status`).set(bearer(onboarding)).send({ status: "suspended", reason: "Unpaid for three months" }))
        .status,
    ).toBe(403);
    const short = await api.put(`/api/v2/platform/schools/${w.B.id}/status`).set(bearer(superAdmin)).send({ status: "suspended", reason: "no" });
    expect(short.status).toBe(422);
    const off = await api
      .put(`/api/v2/platform/schools/${w.B.id}/status`)
      .set(bearer(superAdmin))
      .send({ status: "suspended", reason: "Unpaid for three months" });
    expect(off.body.status).toBe("suspended");
    const refused = await api.get("/api/v2/auth/me").set(bearer(admin));
    expect(refused.body.error.code).toBe("SCHOOL_PAUSED");
    const on = await api.put(`/api/v2/platform/schools/${w.B.id}/status`).set(bearer(superAdmin)).send({ status: "active", reason: "Paid in full" });
    expect(on.body.status).toBe("active");
    expect((await api.get("/api/v2/auth/me").set(bearer(admin))).status).toBe(200);
    const visits = await api.get(`/api/v2/platform/schools/${w.B.id}/visits`).set(bearer(support));
    expect(visits.body.items.map((v: { reason: string }) => v.reason)).toEqual(expect.arrayContaining(["Unpaid for three months", "Paid in full"]));
  });

  it("moves a school to a smaller plan: grants outside it switch off at once and come back with the plan", async () => {
    const big = await planOf(w.A.id);
    const small = await planOf(w.B.id);
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    const res = await api.put(`/api/v2/platform/schools/${w.A.id}/plan`).set(bearer(onboarding)).send({ planId: small });
    expect(res.status).toBe(200);
    const accountant = res.body.switchedOff.find((r: { role: string }) => r.role === "Accountant");
    expect(accountant.permissions.length).toBeGreaterThan(0);
    const me = await api.get("/api/v2/auth/me").set(bearer(teacher));
    expect(me.body.modules).toEqual(["people"]);
    const back = await api.put(`/api/v2/platform/schools/${w.A.id}/plan`).set(bearer(onboarding)).send({ planId: big });
    expect(back.body.switchedOn.find((r: { role: string }) => r.role === "Accountant").permissions).toEqual(accountant.permissions);
  });

  it("picks a school's features by hand: they win over the plan's until the plan's are chosen again", async () => {
    const planId = await planOf(w.A.id);
    const planModules = (await w.db.platform((tx) => tx.planModule.findMany({ where: { planId } }))).map((m) => m.module).sort();
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    const url = `/api/v2/platform/schools/${w.A.id}/plan`;

    const custom = await api.put(url).set(bearer(onboarding)).send({ planId, modules: ["attendance", "people"] });
    expect(custom.status, JSON.stringify(custom.body)).toBe(200);
    expect(custom.body.school).toMatchObject({ customModules: true, modules: ["people", "attendance"] });
    expect(custom.body.switchedOff.find((r: { role: string }) => r.role === "Accountant").permissions.length).toBeGreaterThan(0);
    // on the very next request, for everyone in the school
    expect((await api.get("/api/v2/auth/me").set(bearer(teacher))).body.modules).toEqual(["people", "attendance"]);
    const list = await api.get("/api/v2/platform/schools").set(bearer(support));
    expect(list.body.find((s: { id: string }) => s.id === w.A.id).customModules).toBe(true);

    // a school needs at least one feature
    expect((await api.put(url).set(bearer(onboarding)).send({ planId, modules: [] })).status).toBe(422);

    // choosing exactly the plan's (or none by hand) makes the school follow its plan again
    const same = await api.put(url).set(bearer(onboarding)).send({ planId, modules: planModules });
    expect(same.body.school.customModules).toBe(false);
    expect([...same.body.school.modules].sort()).toEqual(planModules);
    expect(same.body.switchedOn.find((r: { role: string }) => r.role === "Accountant").permissions.length).toBeGreaterThan(0);
    const stored = await w.db.platform((tx) => tx.school.findUniqueOrThrow({ where: { id: w.A.id }, select: { customModules: true } }));
    expect(stored.customModules).toEqual([]);
  });

  it("sets up a school with features chosen by hand", async () => {
    const body = newSchool("f", { planId: await planOf(w.A.id), modules: ["people", "academics", "notices"] });
    const res = await api.post("/api/v2/platform/schools").set(bearer(onboarding)).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    made.schools.push(res.body.school.id);
    made.users.push((await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { email: body.admin.email } }))).id);
    expect(res.body.school).toMatchObject({ customModules: true, modules: ["people", "academics", "notices"] });
    const items = Object.fromEntries(res.body.school.checklist.map((c: { key: string; detail: string }) => [c.key, c]));
    expect(items.plan.detail).toContain("3 modules, chosen by hand");
    // no fees among the features: no fee step in the checklist
    expect(items.fees).toBeUndefined();
  });
});

describe("console: plans, reports and support", () => {
  it("creates and edits plans (super admins)", async () => {
    const created = await api
      .post("/api/v2/platform/plans")
      .set(bearer(superAdmin))
      .send({ code: `p-${w.tag}`, name: "Starter test", modules: ["people", "attendance"], limits: { students: 300 } });
    expect(created.status).toBe(201);
    made.plans.push(created.body.id);
    expect(created.body).toMatchObject({ modules: ["people", "attendance"], limits: { students: 300 }, active: true, schools: 0 });
    const edited = await api
      .patch(`/api/v2/platform/plans/${created.body.id}`)
      .set(bearer(superAdmin))
      .send({ modules: ["people", "attendance", "notices"], active: false });
    expect(edited.body).toMatchObject({ modules: ["people", "attendance", "notices"], active: false });
  });

  it("counts people across schools with the read-only report role", async () => {
    // students on the rolls: one studying, one who has left (not counted)
    await w.db.school(w.A.id, (tx) =>
      tx.student.createMany({
        data: [
          { schoolId: w.A.id, admissionNo: `C-${w.tag}-1`, name: "On the rolls" },
          { schoolId: w.A.id, admissionNo: `C-${w.tag}-2`, name: "Has left", status: "left" },
        ],
      }),
    );
    const o = await api.get("/api/v2/platform/overview").set(bearer(support));
    expect(o.status).toBe(200);
    const a = o.body.schools.find((s: { id: string }) => s.id === w.A.id);
    expect(a.counts).toMatchObject({ staff: 2, students: 1, parents: 1 });
    expect(o.body.totals.schools).toBeGreaterThanOrEqual(2);
  });

  it("adds up the fees each school has taken: this month, last month, online and this year", async () => {
    // the school's own calendar: months run in its time zone (India here)
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const monthStart = `${today.slice(0, 8)}01`;
    const d = new Date(`${monthStart}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    const lastMonth = d.toISOString().slice(0, 10);
    const day = (s: string) => new Date(`${s}T00:00:00Z`);
    await w.db.school(w.A.id, async (tx) => {
      const current = await tx.academicSession.create({
        data: { schoolId: w.A.id, name: `F-${w.tag}`, startsOn: day("2026-04-01"), endsOn: day("2027-03-31"), status: "current" },
      });
      const closed = await tx.academicSession.create({
        data: { schoolId: w.A.id, name: `F0-${w.tag}`, startsOn: day("2025-04-01"), endsOn: day("2026-03-31"), status: "closed" },
      });
      const student = await tx.student.create({ data: { schoolId: w.A.id, admissionNo: `F-${w.tag}`, name: "Fee Payer" } });
      const receipt = (n: number, amount: number, paidOn: string, extra: object = {}) => ({
        schoolId: w.A.id,
        sessionId: current.id,
        studentId: student.id,
        number: `F/${w.tag}/${n}`,
        amount,
        mode: "cash" as const,
        paidOn: day(paidOn),
        collectedByName: "Office",
        ...extra,
      });
      await tx.feeReceipt.createMany({
        data: [
          receipt(1, 12000, today),
          receipt(2, 5000, monthStart, { source: "online", mode: "upi" }),
          receipt(3, 9999, today, { status: "cancelled", cancelledAt: new Date(), cancelledByName: "Office", cancelReason: "Wrong amount" }), // never counted
          receipt(4, 7000, lastMonth),
          receipt(5, 3000, "2026-03-15", { sessionId: closed.id }), // last year's: not this year
        ],
      });
    });
    const o = await api.get("/api/v2/platform/overview").set(bearer(support));
    expect(o.status).toBe(200);
    const a = o.body.fees.find((f: { schoolId: string }) => f.schoolId === w.A.id);
    expect(a).toEqual({
      schoolId: w.A.id,
      thisMonth: 17000,
      lastMonth: 7000,
      receiptsThisMonth: 2,
      onlineThisMonth: 5000,
      thisYear: 24000,
      yearName: `F-${w.tag}`,
    });
    // a school that took nothing isn't listed; the totals include school A's
    expect(o.body.fees.find((f: { schoolId: string }) => f.schoolId === w.B.id)).toBeUndefined();
    expect(o.body.totals.fees.thisMonth).toBeGreaterThanOrEqual(17000);
    expect(o.body.totals.fees.schoolsTakingFees).toBeGreaterThanOrEqual(1);

    // an archived school's fees leave the overview
    await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { status: "archived" } }));
    const after = await api.get("/api/v2/platform/overview").set(bearer(support));
    expect(after.body.fees.find((f: { schoolId: string }) => f.schoolId === w.A.id)).toBeUndefined();
    expect(after.body.totals.fees.thisMonth).toBe(o.body.totals.fees.thisMonth - 17000);
    await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { status: "active" } }));
  });

  it("shows support a read-only view of a school, with the visit logged", async () => {
    const res = await api.get(`/api/v2/platform/schools/${w.A.id}/support`).set(bearer(support)).set(reason("Checking a problem the school reported"));
    expect(res.status).toBe(200);
    expect(res.body.people).toEqual({ staff: 2, student: 1, parent: 1 });
    expect(res.body.roles.find((r: { name: string }) => r.name === "Teacher").members).toBe(1);
  });
});

describe("console team", () => {
  it("adds a member with a temporary password and authenticator key, who must choose a password first", async () => {
    const add = await api
      .post("/api/v2/platform/team")
      .set(bearer(superAdmin))
      .send({ name: "New Support", email: `new-support-${w.tag}@test.local`, role: "support" });
    expect(add.status).toBe(201);
    made.platform.push(add.body.member.id);
    expect(add.body.totpUri).toMatch(/^otpauth:\/\/totp\//);
    const signedIn = await api
      .post("/api/v2/platform/auth/sign-in")
      .send({ email: `new-support-${w.tag}@test.local`, password: add.body.temporaryPassword, code: totp(add.body.totpSecret) });
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.me.mustChangePassword).toBe(true);
    const token = signedIn.body.tokens.accessToken;
    expect((await api.get("/api/v2/platform/schools").set(bearer(token))).body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect(
      (await api.put("/api/v2/platform/auth/password").set(bearer(token)).send({ current: add.body.temporaryPassword, next: "SupportOwn77" })).status,
    ).toBe(204);
    expect((await api.get("/api/v2/platform/schools").set(bearer(token))).status).toBe(200);
  });

  it("won't let a super admin demote or switch off themselves", async () => {
    const res = await api.patch(`/api/v2/platform/team/${w.platform.id}`).set(bearer(superAdmin)).send({ role: "support" });
    expect(res.status).toBe(422);
  });
});

describe("console: logo, admin address and data export", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  let schoolId: string;
  let slug: string;
  let adminEmail: string;
  let exportId: string;
  const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

  beforeAll(async () => {
    const body = newSchool("l", { planId: await planOf(w.A.id) });
    const res = await api.post("/api/v2/platform/schools").set(bearer(onboarding)).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    schoolId = res.body.school.id;
    slug = body.slug;
    adminEmail = body.admin.email;
    made.schools.push(schoolId);
    made.users.push((await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { email: adminEmail } }))).id);
    expect(
      (
        await api
          .patch(`/api/v2/platform/schools/${schoolId}`)
          .set(bearer(onboarding))
          .send({ customDomain: `erp.l${w.tag}.example.in` })
      ).status,
    ).toBe(200);
  });

  it("uploads the logo to the school's own folder and shows it through the public logo link", async () => {
    const wrongType = await api.post(`/api/v2/platform/schools/${schoolId}/logo/upload`).set(bearer(onboarding)).send({ contentType: "image/gif", size: 10 });
    expect(wrongType.status).toBe(422);
    const tooBig = await api
      .post(`/api/v2/platform/schools/${schoolId}/logo/upload`)
      .set(bearer(onboarding))
      .send({ contentType: "image/png", size: 3 * 1024 * 1024 });
    expect(tooBig.status).toBe(422);
    expect(
      (await api.post(`/api/v2/platform/schools/${schoolId}/logo/upload`).set(bearer(support)).send({ contentType: "image/png", size: PNG.length })).status,
    ).toBe(403);

    const ticket = await api
      .post(`/api/v2/platform/schools/${schoolId}/logo/upload`)
      .set(bearer(onboarding))
      .send({ contentType: "image/png", size: PNG.length, name: "crest.png" });
    expect(ticket.status).toBe(200);
    expect(ticket.body.key).toMatch(new RegExp(`^schools/${schoolId}/school-logo/`));
    expect((await api.put(pathOf(ticket.body.url)).set("content-type", "image/png").send(PNG)).status).toBe(201);

    // a key from another school's folder is refused
    const foreign = await api
      .put(`/api/v2/platform/schools/${schoolId}/logo`)
      .set(bearer(onboarding))
      .send({ key: `schools/${w.A.id}/school-logo/${randomUUID()}.png`, contentType: "image/png", size: PNG.length });
    expect(foreign.status).toBe(403);

    const set = await api
      .put(`/api/v2/platform/schools/${schoolId}/logo`)
      .set(bearer(onboarding))
      .send({ key: ticket.body.key, contentType: "image/png", size: PNG.length, name: "crest.png" });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    const logoUrl: string = set.body.brand.logoUrl;
    expect(logoUrl).toContain(`/api/v2/public/schools/${schoolId}/logo?v=`);

    const link = await api.get(pathOf(logoUrl));
    expect(link.status).toBe(302);
    expect(link.headers["cache-control"]).toContain("max-age=300");
    // shown in <img> on the admin panel and console, which run on other origins
    expect(link.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    const img = await api.get(pathOf(link.headers.location!)).buffer(true);
    expect(img.status).toBe(200);
    expect(img.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);

    const entry = await w.db.school(schoolId, (tx) => tx.auditLog.findFirst({ where: { schoolId, action: "school.logo" } }));
    expect(entry?.actorType).toBe("platform");
    // no logo, no link
    expect((await api.get(`/api/v2/public/schools/${w.B.id}/logo`)).status).toBe(404);
    expect((await api.get("/api/v2/public/schools/not-a-school/logo")).status).toBe(404);
  });

  it("finds the school from its admin panel address or custom domain, for the sign-in screen", async () => {
    const host = new URL(env().ADMIN_URL_PATTERN.replace("{slug}", slug)).host;
    const bySlug = await api.get(`/api/v2/public/schools/by-host?host=${encodeURIComponent(host)}`);
    expect(bySlug.status).toBe(200);
    expect(bySlug.body).toMatchObject({ id: schoolId, slug, color: "#0f766e" });
    expect(bySlug.body.logoUrl).toContain(schoolId);
    expect(Object.keys(bySlug.body).sort()).toEqual(["code", "color", "id", "logoUrl", "name", "slug"]);
    const byDomain = await api.get(`/api/v2/public/schools/by-host?host=erp.l${w.tag}.example.in`);
    expect(byDomain.body.id).toBe(schoolId);
    expect((await api.get(`/api/v2/public/schools/by-host?host=nowhere-${w.tag}.example.in`)).status).toBe(404);
  });

  it("exports the school's data for super admins with a reason, without secrets or other schools' data", async () => {
    expect((await api.post(`/api/v2/platform/schools/${schoolId}/exports`).set(bearer(onboarding)).set(reason("The school is leaving"))).status).toBe(403);
    expect((await api.post(`/api/v2/platform/schools/${schoolId}/exports`).set(bearer(superAdmin))).status).toBe(400);
    const asked = await api.post(`/api/v2/platform/schools/${schoolId}/exports`).set(bearer(superAdmin)).set(reason("The school asked for a copy"));
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    expect(asked.body).toMatchObject({ status: "queued", reason: "The school asked for a copy", requestedBy: "Test Super Admin" });
    exportId = asked.body.id;
    const again = await api.post(`/api/v2/platform/schools/${schoolId}/exports`).set(bearer(superAdmin)).set(reason("The school asked for a copy"));
    expect(again.body.error.code).toBe("EXPORT_RUNNING");
    expect(
      (await api.get(`/api/v2/platform/schools/${schoolId}/exports/${exportId}/download`).set(bearer(superAdmin)).set(reason("Handing the data over"))).body
        .error.code,
    ).toBe("EXPORT_NOT_READY");

    // what the worker does
    await app.get(ExportService).run(schoolId, exportId);

    const list = await api.get(`/api/v2/platform/schools/${schoolId}/exports`).set(bearer(superAdmin));
    expect(list.body[0]).toMatchObject({ id: exportId, status: "ready" });
    expect(list.body[0].size).toBeGreaterThan(0);
    const link = await api
      .get(`/api/v2/platform/schools/${schoolId}/exports/${exportId}/download`)
      .set(bearer(superAdmin))
      .set(reason("Handing the data over"));
    expect(link.status).toBe(200);
    const zipRes = await api
      .get(pathOf(link.body.url))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers["content-disposition"]).toContain(`${slug}-data-`);

    const files = unzipSync(new Uint8Array(zipRes.body as Buffer));
    const names = Object.keys(files);
    expect(names).toEqual(
      expect.arrayContaining([
        "school.json",
        "README.txt",
        "data/people.csv",
        "data/roles.csv",
        "data/memberships.csv",
        "data/audit_log.csv",
        "data/platform_access_log.csv",
        "data/files.csv",
      ]),
    );
    expect(names).not.toContain("data/refresh_tokens.csv");
    const logo = names.find((n) => n.startsWith("files/school-logo/"));
    expect(logo).toBeTruthy();
    expect(Buffer.compare(Buffer.from(files[logo!]!), PNG)).toBe(0);

    const text = names
      .filter((n) => n.endsWith(".csv") || n.endsWith(".json"))
      .map((n) => strFromU8(files[n]!))
      .join("\n");
    expect(JSON.parse(strFromU8(files["school.json"]!))).toMatchObject({ id: schoolId, slug });
    expect(text).toContain(adminEmail);
    expect(text).toContain("The school asked for a copy");
    expect(text).not.toContain(w.A.id);
    expect(text).not.toContain(w.people.adminA.email!);
    for (const n of names.filter((x) => x.endsWith(".csv"))) {
      const header = strFromU8(files[n]!)
        .replace(/^\ufeff/, "")
        .split("\r\n")[0]!;
      expect(header, n).not.toMatch(/hash|secret|token/i);
    }

    // the school sees why its data was opened
    const visits = await api.get(`/api/v2/platform/schools/${schoolId}/visits`).set(bearer(support));
    expect(visits.body.items.map((v: { reason: string }) => v.reason)).toEqual(
      expect.arrayContaining(["The school asked for a copy", "Handing the data over"]),
    );
  });

  it("deletes an export after its keep date", async () => {
    await w.db.school(schoolId, (tx) => tx.schoolExport.update({ where: { id: exportId }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    const res = await app.get(ExportService).expire();
    expect(res.expired).toBeGreaterThanOrEqual(1);
    const link = await api
      .get(`/api/v2/platform/schools/${schoolId}/exports/${exportId}/download`)
      .set(bearer(superAdmin))
      .set(reason("Handing the data over"));
    expect(link.body.error.code).toBe("EXPORT_NOT_READY");
    const e = await w.db.school(schoolId, (tx) => tx.schoolExport.findUniqueOrThrow({ where: { id: exportId }, include: { file: true } }));
    expect(e.status).toBe("expired");
    expect(e.file?.deletedAt).toBeTruthy();
  });

  it("removes the logo", async () => {
    const res = await api.delete(`/api/v2/platform/schools/${schoolId}/logo`).set(bearer(onboarding));
    expect(res.status).toBe(200);
    expect(res.body.brand.logoUrl).toBeNull();
    expect((await api.get(`/api/v2/public/schools/${schoolId}/logo`)).status).toBe(404);
  });
});
