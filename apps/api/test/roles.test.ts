import "reflect-metadata";
import { Controller, Get, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { Permission } from "../src/auth/decorators";
import { configureApp } from "../src/bootstrap";
import { PASSWORD, client, signIn, world, type World } from "./world";

/** A route that needs a fees permission, to see the plan switch it off. */
@Controller("test-only")
class FeesProbe {
  @Permission("fees.collect")
  @Get("fees")
  fees() {
    return { ok: true };
  }
}

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule], controllers: [FeesProbe] }).compile();
  app = configureApp(mod.createNestApplication({ logger: false }));
  await app.init();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("roles", () => {
  it("lists the school's seven roles in order, with members", async () => {
    const res = await api.get("/api/v2/roles").set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.map((r: { key: string }) => r.key)).toEqual(["school_admin", "principal", "accountant", "front_office", "teacher", "student", "parent"]);
    const teacher = res.body.find((r: { key: string }) => r.key === "teacher");
    expect(teacher.memberCount).toBe(1);
    expect(teacher.members[0].name).toBe("Teacher A");
  });

  it("is only for people who can manage roles", async () => {
    const teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
    const res = await api.get("/api/v2/roles").set(auth(teacher));
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/manage roles and team access/);
  });

  let custom: string;
  it("creates a role from a copy of another, and refuses a duplicate name", async () => {
    const res = await api.post("/api/v2/roles").set(auth(admin)).send({ name: "Exam cell", color: "#7c3aed", copyFrom: w.A.roles.accountant });
    expect(res.status).toBe(201);
    custom = res.body.id;
    expect(res.body.grants["fees.collect"]).toBe("all");
    expect(res.body.editable).toBe(true);
    const dup = await api.post("/api/v2/roles").set(auth(admin)).send({ name: "exam CELL", color: "#7c3aed" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("ROLE_NAME_TAKEN");
  });

  it("sets permissions, with 'own classes only' where it means something, and audits the change", async () => {
    const bad = await api.put(`/api/v2/roles/${custom}/permissions`).set(auth(admin)).send({ grants: { "fees.collect": "assigned" } });
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toMatch(/can't be limited to own classes/);
    const unknown = await api.put(`/api/v2/roles/${custom}/permissions`).set(auth(admin)).send({ grants: { "fees.steal": "all" } });
    expect(unknown.status).toBe(422);

    const ok = await api.put(`/api/v2/roles/${custom}/permissions`).set(auth(admin)).send({ grants: { "exams.manage": "all", "marks.enter": "assigned" } });
    expect(ok.status).toBe(200);
    expect(ok.body.grants).toEqual({ "exams.manage": "all", "marks.enter": "assigned" });

    const log = await api.get("/api/v2/audit?action=role.permissions").set(auth(admin));
    const entry = log.body.items.find((i: { entityId: string }) => i.entityId === custom);
    expect(entry.actor.name).toBe("Admin A");
    expect(entry.subject).toBe("Exam cell");
    expect(entry.before.permissions["fees.collect"]).toBe("all");
    expect(entry.after.permissions["marks.enter"]).toBe("assigned");
  });

  it("renames a role but not the fixed family roles", async () => {
    expect((await api.patch(`/api/v2/roles/${custom}`).set(auth(admin)).send({ name: "Exam office" })).body.name).toBe("Exam office");
    const fixed = await api.patch(`/api/v2/roles/${w.A.roles.parent}`).set(auth(admin)).send({ name: "Guardian" });
    expect(fixed.status).toBe(409);
    expect(fixed.body.error.code).toBe("ROLE_FIXED");
  });

  it("deletes only an unused role of the school's own", async () => {
    expect((await api.delete(`/api/v2/roles/${w.A.roles.teacher}`).set(auth(admin))).body.error.code).toBe("ROLE_DEFAULT");
    expect((await api.delete(`/api/v2/roles/${custom}`).set(auth(admin))).status).toBe(204);
    expect((await api.get(`/api/v2/roles/${custom}`).set(auth(admin))).status).toBe(404);
  });
});

describe("the school's plan limits permissions", () => {
  it("can't give a permission outside the plan, and keeps the ones the role already had", async () => {
    const adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
    const before = await api.get(`/api/v2/roles/${w.B.roles.accountant}`).set(auth(adminB));
    expect(before.body.grants["fees.collect"]).toBe("all");
    expect(before.body.modules).toEqual(["people"]);
    // in effect: only students.view, guardians.view and calendar.view (fees aren't in the plan)
    expect(before.body.permissionCount).toBe(3);

    const refused = await api.put(`/api/v2/roles/${w.B.roles.accountant}/permissions`).set(auth(adminB)).send({ grants: { "fees.collect": "all" } });
    expect(refused.status).toBe(422);
    expect(refused.body.error.message).toMatch(/isn't part of your school's plan/);

    const ok = await api.put(`/api/v2/roles/${w.B.roles.accountant}/permissions`).set(auth(adminB)).send({ grants: { "students.view": "all" } });
    expect(ok.status).toBe(200);
    expect(ok.body.grants["fees.collect"]).toBe("all");
    expect(ok.body.grants["guardians.view"]).toBeUndefined();
  });

  it("answers a route outside the plan with 'not part of your plan', and one inside it normally", async () => {
    const accountantB = (await signIn(app, w.people.accountantB.email!)).accessToken;
    const off = await api.get("/api/v2/test-only/fees").set(auth(accountantB));
    expect(off.status).toBe(403);
    expect(off.body.error.code).toBe("MODULE_DISABLED");
    expect(off.body.error.message).toBe("Fees and receipts isn't part of your school's plan.");
    expect((await api.get("/api/v2/test-only/fees").set(auth(admin))).status).toBe(200);
  });
});

describe("team access", () => {
  let newcomer: string;
  const newPhone = `+918${String(Date.now()).slice(-9)}`;
  it("gives a new person a staff role with a first password, and they can sign in", async () => {
    const res = await api.post("/api/v2/team").set(auth(admin)).send({ name: "Neha Kapoor", phone: newPhone.slice(3), roleId: w.A.roles.front_office, password: "Welcome123" });
    expect(res.status).toBe(201);
    expect(res.body.existingPerson).toBe(false);
    expect(res.body.passwordSet).toBe(true);
    newcomer = res.body.member.membershipId;
    const signed = await api.post("/api/v2/auth/password").send({ identifier: res.body.member.phone, password: "Welcome123", surface: "admin" });
    expect(signed.status).toBe(200);
    expect(signed.body.me.role.key).toBe("front_office");
  });

  it("adds someone who already has an account as they are, never setting their password", async () => {
    const res = await api.post("/api/v2/team").set(auth(admin)).send({ name: "Another name", phone: w.people.parent.phone, roleId: w.A.roles.teacher, password: "Takeover123" });
    expect(res.status).toBe(201);
    expect(res.body.existingPerson).toBe(true);
    expect(res.body.passwordSet).toBe(false);
    expect(res.body.member.name).toBe("Parent of two");
    const stillNone = await w.db.platform((tx) => tx.user.findUnique({ where: { id: w.people.parent.id } }));
    expect(stillNone?.passwordHash).toBeNull();
    const again = await api.post("/api/v2/team").set(auth(admin)).send({ name: "Same person", phone: w.people.parent.phone, roleId: w.A.roles.teacher });
    expect(again.status).toBe(409);
  });

  it("lists staff with their roles, and finds them by name", async () => {
    const res = await api.get("/api/v2/team?q=neha").set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.map((m: { name: string }) => m.name)).toEqual(["Neha Kapoor"]);
    const all = await api.get("/api/v2/team").set(auth(admin));
    expect(all.body.find((m: { isYou: boolean }) => m.isYou).name).toBe("Admin A");
  });

  it("changes a role, suspends (signing them out) and restores, all audited", async () => {
    const t = await api.post("/api/v2/auth/password").send({ identifier: newPhone, password: "Welcome123", client: "app" });
    expect(t.status).toBe(200);
    const role = await api.patch(`/api/v2/team/${newcomer}`).set(auth(admin)).send({ roleId: w.A.roles.accountant });
    expect(role.body.role.name).toBe("Accountant");
    const off = await api.patch(`/api/v2/team/${newcomer}`).set(auth(admin)).send({ status: "suspended" });
    expect(off.body.status).toBe("suspended");
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: t.body.tokens.refreshToken })).status).toBe(401);
    expect((await api.get("/api/v2/auth/me").set(auth(t.body.tokens.accessToken))).status).toBe(401);
    expect((await api.patch(`/api/v2/team/${newcomer}`).set(auth(admin)).send({ status: "active" })).body.status).toBe("active");
    const log = await api.get("/api/v2/audit?entity=membership").set(auth(admin));
    const actions = log.body.items.filter((i: { entityId: string }) => i.entityId === newcomer).map((i: { action: string }) => i.action);
    expect(actions).toEqual(expect.arrayContaining(["member.add", "member.role", "member.status"]));
    // each entry names the person, though only the role or status changed
    const moved = log.body.items.find((i: { entityId: string; action: string }) => i.entityId === newcomer && i.action === "member.role");
    expect(moved.subject).toBe("Neha Kapoor");
    expect(moved.before).toEqual({ role: "Front office" });
    expect(moved.after).toEqual({ role: "Accountant" });
  });

  it("signs a lost phone out", async () => {
    const phone = await signIn(app, w.people.teacherA.phone!);
    expect((await api.post(`/api/v2/team/${w.m.teacherA.id}/sign-out`).set(auth(admin))).status).toBe(204);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: phone.refreshToken })).status).toBe(401);
  });
});

describe("the last-admin guard", () => {
  it("won't take 'manage roles' from the only person who has it, in any of three ways", async () => {
    const noManage = await api.put(`/api/v2/roles/${w.A.roles.school_admin}/permissions`).set(auth(admin)).send({ grants: { "audit.view": "all" } });
    expect(noManage.status).toBe(409);
    expect(noManage.body.error.code).toBe("LAST_ADMIN");
    const demote = await api.patch(`/api/v2/team/${w.m.adminA.id}`).set(auth(admin)).send({ roleId: w.A.roles.teacher });
    expect(demote.body.error.code).toBe("LAST_ADMIN");
    const suspend = await api.patch(`/api/v2/team/${w.m.adminA.id}`).set(auth(admin)).send({ status: "suspended" });
    expect(suspend.body.error.code).toBe("LAST_ADMIN");
    // nothing changed
    const me = await api.get("/api/v2/auth/me").set(auth(admin));
    expect(me.body.permissions["roles.manage"]).toBe("all");
  });

  it("allows it once someone else can manage roles", async () => {
    await api.patch(`/api/v2/team/${w.m.teacherA.id}`).set(auth(admin)).send({ roleId: w.A.roles.school_admin });
    const demote = await api.patch(`/api/v2/team/${w.m.adminA.id}`).set(auth(admin)).send({ roleId: w.A.roles.principal });
    expect(demote.status).toBe(200);
    // and the change takes effect at the very next request
    expect((await api.get("/api/v2/roles").set(auth(admin))).status).toBe(403);
  });
});

describe("audit log", () => {
  it("pages newest first and filters by person", async () => {
    const principal = admin; // now a Principal, who may see the audit log
    const first = await api.get("/api/v2/audit?limit=2").set(auth(principal));
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await api.get(`/api/v2/audit?limit=2&cursor=${first.body.nextCursor}`).set(auth(principal));
    expect(second.body.items[0].id < first.body.items[1].id).toBe(true);
    const mine = await api.get(`/api/v2/audit?actorId=${w.people.adminA.id}`).set(auth(principal));
    expect(mine.body.items.every((i: { actor: { name: string } }) => i.actor.name === "Admin A")).toBe(true);
    expect(JSON.stringify(mine.body)).not.toContain(PASSWORD);
  });
});
