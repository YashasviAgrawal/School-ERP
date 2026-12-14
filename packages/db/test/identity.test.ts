import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_ROLES, PERMISSION_KEYS } from "@erp/contracts";
import { createDb, decryptSecret, DEV_SECRETS_KEY, effectivePermissions, encryptSecret, ensureDefaultRoles, hashPassword, verifyPassword, type Db } from "../src";
import { appUrl, connect, reportUrl, twoSchools } from "./helpers";

let app: Db;
let s: Awaited<ReturnType<typeof twoSchools>>;
let person: string;
let stranger: string;
let roles: { a: Record<string, string>; b: Record<string, string> };

beforeAll(async () => {
  app = createDb(appUrl(), { max: 2 });
  s = await twoSchools();
  roles = {
    a: await app.school(s.a, (tx) => ensureDefaultRoles(tx, s.a)),
    b: await app.school(s.b, (tx) => ensureDefaultRoles(tx, s.b)),
  };
  person = (await app.platform((tx) => tx.user.create({ data: { name: "Parent in two schools" } }))).id;
  stranger = (await app.platform((tx) => tx.user.create({ data: { name: "Someone else" } }))).id;
  await app.school(s.a, (tx) => tx.membership.create({ data: { schoolId: s.a, userId: person, roleId: roles.a.parent! } }));
  await app.school(s.b, (tx) => tx.membership.create({ data: { schoolId: s.b, userId: person, roleId: roles.b.parent! } }));
  await app.school(s.a, (tx) => tx.membership.create({ data: { schoolId: s.a, userId: stranger, roleId: roles.a.teacher! } }));
});

afterAll(async () => {
  await app.platform((tx) => tx.user.deleteMany({ where: { id: { in: [person, stranger] } } })).catch(() => undefined);
  await app?.disconnect();
  await s?.cleanup();
});

describe("default roles", () => {
  it("gives a school the seven default roles once, with their permissions", async () => {
    const again = await app.school(s.a, (tx) => ensureDefaultRoles(tx, s.a));
    expect(again).toEqual(roles.a);
    const rows = await app.school(s.a, (tx) => tx.role.findMany({ include: { permissions: true } }));
    expect(rows.map((r) => r.key).sort()).toEqual(DEFAULT_ROLES.map((r) => r.key).sort());
    const admin = rows.find((r) => r.key === "school_admin")!;
    expect(admin.permissions.map((p) => p.permission).sort()).toEqual([...PERMISSION_KEYS].sort());
    const teacher = rows.find((r) => r.key === "teacher")!;
    expect(teacher.permissions.find((p) => p.permission === "attendance.mark")?.scope).toBe("assigned");
    expect(rows.find((r) => r.key === "parent")!.editable).toBe(false);
  });

  it("keeps permissions outside the plan stored but not in effect", () => {
    const grants = [
      { permission: "fees.collect", scope: "all" as const },
      { permission: "students.view", scope: "assigned" as const },
      { permission: "roles.manage", scope: "all" as const },
    ];
    expect(effectivePermissions(grants, ["people"])).toEqual({ "students.view": "assigned", "roles.manage": "all" });
  });
});

describe("signing in before a school is chosen (db.user)", () => {
  it("shows the person's own memberships in every school, and their roles", async () => {
    const mine = await app.user(person, (tx) => tx.membership.findMany({ include: { role: true } }));
    expect(mine.map((m) => m.schoolId).sort()).toEqual([s.a, s.b].sort());
    expect(mine.every((m) => m.role.key === "parent")).toBe(true);
  });

  it("shows nobody else's memberships, roles, permissions or tokens", async () => {
    const all = await app.user(person, (tx) => tx.membership.findMany());
    expect(all.some((m) => m.userId === stranger)).toBe(false);
    const visibleRoles = await app.user(person, (tx) => tx.role.findMany());
    expect(visibleRoles.map((r) => r.id).sort()).toEqual([roles.a.parent, roles.b.parent].sort());
    expect(await app.user(person, (tx) => tx.rolePermission.count())).toBe(0);
    expect(await app.user(person, (tx) => tx.refreshToken.count())).toBe(0);
  });

  it("can't write anything without a school", async () => {
    await expect(app.user(person, (tx) => tx.membership.create({ data: { schoolId: s.a, userId: person, roleId: roles.a.teacher! } }))).rejects.toThrow();
    const upd = await app.user(person, (tx) => tx.membership.updateMany({ data: { status: "suspended" } }));
    expect(upd.count).toBe(0);
  });

  it("inside a school, the person's other school stays hidden", async () => {
    const inA = await app.school(s.a, (tx) => tx.membership.findMany({ where: { userId: person } }), { userId: person });
    expect(inA.map((m) => m.schoolId)).toEqual([s.a]);
  });

  it("refuses db.user without a proper id", async () => {
    await expect(app.user("nope", async () => 1)).rejects.toThrow(/person's id/);
  });
});

describe("credentials", () => {
  it("hashes passwords with scrypt and checks them", async () => {
    const h = await hashPassword("Secret123");
    expect(h).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await verifyPassword("Secret123", h)).toBe(true);
    expect(await verifyPassword("secret123", h)).toBe(false);
    expect(await verifyPassword("Secret123", null)).toBe(false);
  });

  it("seals secrets with AES-GCM and notices tampering", () => {
    const sealed = encryptSecret("JBSWY3DPEHPK3PXP", DEV_SECRETS_KEY);
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(sealed, DEV_SECRETS_KEY)).toBe("JBSWY3DPEHPK3PXP");
    const [v, iv, tag, data] = sealed.split(".");
    const flipped = [v, iv, tag, (data![0] === "A" ? "B" : "A") + data!.slice(1)].join(".");
    expect(() => decryptSecret(flipped, DEV_SECRETS_KEY)).toThrow();
  });
});

describe("the report role and secrets", () => {
  it("reads people's counts but no password, token or code hashes", async () => {
    const r = await connect(reportUrl());
    try {
      const { rows } = await r.query("select count(*)::int as n from users where active");
      expect(rows[0].n).toBeGreaterThan(0);
      await expect(r.query("select password_hash from users limit 1")).rejects.toThrow(/permission denied/);
      for (const t of ["refresh_tokens", "otp_codes", "platform_sessions", "student_logins"]) {
        await expect(r.query(`select * from ${t} limit 1`), t).rejects.toThrow(/permission denied/);
      }
    } finally {
      await r.end();
    }
  });
});

