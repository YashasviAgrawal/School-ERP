import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, type Tx } from "../src/client";
import { DEV_SECRETS_KEY, decryptSecret, verifyPassword } from "../src/crypto";
import { base32, makeFirstAdmin, temporaryPassword } from "../scripts/platform-admin";
import { ownerUrl } from "./helpers";

const db = createDb(ownerUrl(), { max: 1 });
afterAll(() => db.disconnect());

class Rollback extends Error {}

/**
 * Runs fn in a transaction that is always rolled back, so the shared database
 * is left as it was. Other suites add console users to the same database at
 * the same time (CI runs them together), so new rows are held off until the
 * rollback: what fn sees can't change under it.
 */
async function inRollback(fn: (tx: Tx) => Promise<void>) {
  try {
    await db.platform(async (tx) => {
      await tx.$executeRaw`LOCK TABLE platform_users IN SHARE ROW EXCLUSIVE MODE`;
      await fn(tx);
      throw new Rollback();
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
}

const noSuperAdmins = (tx: Tx) => tx.platformUser.updateMany({ where: { role: "super_admin" }, data: { active: false } });
const someone = () => `first-${randomUUID().slice(0, 8)}@erp.test`;

describe("first console super admin (first-admin script)", () => {
  it("encodes keys as authenticator apps expect (RFC 4648 base32)", () => {
    expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32(Buffer.alloc(20))).toHaveLength(32);
    for (let i = 0; i < 50; i++) expect(temporaryPassword()).toMatch(/^[A-HJ-NP-Za-km-z]{4}(-[A-HJ-NP-Za-km-z]{4}){2}-\d{3}$/);
  });

  it("creates a super admin who must change the password, with a sealed authenticator key", async () => {
    await inRollback(async (tx) => {
      await noSuperAdmins(tx);
      const email = someone();
      const a = await makeFirstAdmin(tx, { email: `  ${email.toUpperCase()} `, name: "  Asha   Verma " }, DEV_SECRETS_KEY);
      expect(a).toMatchObject({ email, name: "Asha Verma", updated: false });
      expect(a.otpauth).toBe(
        `otpauth://totp/School%20ERP%3A${encodeURIComponent(email)}?secret=${a.authenticatorKey}&issuer=School%20ERP&algorithm=SHA1&digits=6&period=30`,
      );

      const u = await tx.platformUser.findUniqueOrThrow({ where: { email } });
      expect(u).toMatchObject({ role: "super_admin", active: true, mustChangePassword: true });
      expect(await verifyPassword(a.password, u.passwordHash)).toBe(true);
      expect(u.totpSecret).not.toContain(a.authenticatorKey);
      expect(decryptSecret(u.totpSecret!, DEV_SECRETS_KEY)).toBe(a.authenticatorKey);

      // once is enough: the next one is added from the console
      await expect(makeFirstAdmin(tx, { email: someone(), name: "Second" }, DEV_SECRETS_KEY)).rejects.toThrow(`${email} is a super admin already`);
    });
  });

  it("refuses while an active super admin exists", async () => {
    await inRollback(async (tx) => {
      await noSuperAdmins(tx);
      const boss = someone();
      await tx.platformUser.create({ data: { email: boss, name: "Boss", passwordHash: "x", role: "super_admin" } });
      await expect(makeFirstAdmin(tx, { email: someone(), name: "New" }, DEV_SECRETS_KEY)).rejects.toThrow(`${boss} is a super admin already`);
    });
  });

  it("makes an existing account the super admin and signs it out everywhere", async () => {
    await inRollback(async (tx) => {
      await noSuperAdmins(tx);
      const email = someone();
      const old = await tx.platformUser.create({ data: { email, name: "Old name", passwordHash: "x", role: "support", active: false } });
      const s = await tx.platformSession.create({
        data: { platformUserId: old.id, familyId: randomUUID(), secretHash: "x", expiresAt: new Date(Date.now() + 86_400_000) },
      });

      const a = await makeFirstAdmin(tx, { email, name: "New name" }, DEV_SECRETS_KEY);
      expect(a.updated).toBe(true);
      const u = await tx.platformUser.findUniqueOrThrow({ where: { email } });
      expect(u).toMatchObject({ id: old.id, name: "New name", role: "super_admin", active: true, mustChangePassword: true });
      expect((await tx.platformSession.findUniqueOrThrow({ where: { id: s.id } })).revokedAt).not.toBeNull();
    });
  });

  it("refuses a bad email or a missing name", async () => {
    await inRollback(async (tx) => {
      await noSuperAdmins(tx);
      await expect(makeFirstAdmin(tx, { email: "not-an-email", name: "A" }, DEV_SECRETS_KEY)).rejects.toThrow("Not an email address");
      await expect(makeFirstAdmin(tx, { email: someone(), name: "   " }, DEV_SECRETS_KEY)).rejects.toThrow("Give the person's name");
    });
  });
});
