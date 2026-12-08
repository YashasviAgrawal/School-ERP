/**
 * Platform console & onboarding: a new school starts in "onboarding" with its
 * principal ready to sign in, can only go live once the checklist is done, and
 * every VPS support visit is time-boxed and shows up in the school's own audit log.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { sqlClient } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools, schoolModules } from "@/server/core/platform/schema";
import { devices, refreshTokens, users } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { verifyPassword } from "@/server/core/identity/crypto";
import { endSupport, liveGrant, onboardSchool, openSupport, setSchoolStatus, type PlatformActor } from "@/server/core/platform/console";
import { getSetupChecklist, goLive } from "@/server/core/platform/setup";

const CODES = ["PLTTEST1", "PLTTEST2"];
const MOBILES = ["9876511001", "9876511002", "9876511003"];
let vps: PlatformActor;
let other: PlatformActor;
let tempPassword: string;

const onboard = (code: string, mobile: string, extra: Partial<{ subdomain: string; modules: string[] }> = {}) =>
  withSystem((tx) =>
    onboardSchool(tx, vps, {
      school: { code, name: `${code} Public School`, board: "CBSE", planKey: "standard", modules: extra.modules ?? ["attendance", "diary", "not_a_module"], subdomain: extra.subdomain ?? null, brandColor: "#4f46e5" },
      principal: { name: "Dr. Test Principal", mobile, email: `${code.toLowerCase()}@school.test` },
    }),
  );

async function cleanup() {
  await withSystem(async (tx) => {
    const ids = (await tx.select({ id: schools.id }).from(schools).where(inArray(schools.code, CODES))).map((s) => s.id);
    if (ids.length) {
      await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, ids));
      await tx.delete(schools).where(inArray(schools.id, ids));
    }
    await tx.delete(users).where(inArray(users.mobile, MOBILES));
  });
}

beforeAll(async () => {
  await cleanup();
  await withSystem(async (tx) => {
    const [a, b] = await tx
      .insert(users)
      .values([
        { mobile: MOBILES[1], name: "Vikram VPS" },
        { mobile: MOBILES[2], name: "Other Agent" },
      ])
      .returning();
    vps = { userId: a.id, name: a.name };
    other = { userId: b.id, name: b.name };
  });
});

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

describe("onboarding a school", () => {
  let schoolId: string;

  it("creates the school in onboarding with only the modules the plan allows", async () => {
    const res = await onboard(CODES[0], MOBILES[0]);
    schoolId = res.schoolId;
    expect(res.code).toBe(CODES[0]);
    expect(res.existingAccount).toBe(false);
    expect(res.tempPassword).toMatch(/^Vps@/);
    tempPassword = res.tempPassword!;
    expect(res.principal.mobile).not.toContain(MOBILES[0]); // masked

    const { school, modules } = await withSystem(async (tx) => ({
      school: (await tx.select().from(schools).where(eq(schools.id, schoolId)))[0],
      modules: await tx.select().from(schoolModules).where(eq(schoolModules.schoolId, schoolId)),
    }));
    expect(school.status).toBe("onboarding");
    const on = modules.filter((m) => m.enabled).map((m) => m.moduleKey).sort();
    expect(on).toEqual(["attendance", "diary"]);
  });

  it("the principal can sign in with the temporary password and holds every permission", async () => {
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, MOBILES[0])));
    expect(await verifyPassword(tempPassword, u.passwordHash)).toBe(true);
    const perms = await withTenant({ schoolId }, (tx) => loadPermissionSet(tx, schoolId, u.id, null));
    expect(perms.canUseAdminPanel()).toBe(true);
    expect(perms.has("roles.manage")).toBe(true);
    expect(perms.has("settings.manage")).toBe(true);
    // Modules the school does not have stay off even for the principal.
    expect(perms.moduleEnabled("timetable")).toBe(false);
  });

  it("the school code must be unique", async () => {
    await expect(onboard(CODES[0], MOBILES[0])).rejects.toMatchObject({ code: "CODE_TAKEN" });
  });

  it("a principal who already has a login keeps it — no new password is issued", async () => {
    const res = await onboard(CODES[1], MOBILES[0]);
    expect(res.existingAccount).toBe(true);
    expect(res.tempPassword).toBeNull();
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, MOBILES[0])));
    // The password from the first school still works.
    expect(await verifyPassword(tempPassword, u.passwordHash)).toBe(true);
  });

  it("cannot go live until the required setup steps are done", async () => {
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, MOBILES[0])));
    const actor = { schoolId, userId: u.id, name: u.name };
    const list = await withTenant({ schoolId, userId: u.id }, (tx) => getSetupChecklist(tx, schoolId));
    expect(list.canGoLive).toBe(false);
    expect(list.requiredTotal).toBeGreaterThanOrEqual(8);
    expect(list.steps.find((s) => s.key === "roles")?.required).toBe(false);
    await expect(withTenant({ schoolId, userId: u.id }, (tx) => goLive(tx, actor))).rejects.toMatchObject({ code: "SETUP_INCOMPLETE" });

    // Forced go-live (used by VPS for pilots) works once, and is audited.
    await withTenant({ schoolId, userId: u.id }, (tx) => goLive(tx, actor, { force: true }));
    await expect(withTenant({ schoolId, userId: u.id }, (tx) => goLive(tx, actor, { force: true }))).rejects.toMatchObject({ code: "ALREADY_LIVE" });
    const [school] = await withSystem((tx) => tx.select().from(schools).where(eq(schools.id, schoolId)));
    expect(school.status).toBe("active");
    expect(school.goLiveAt).not.toBeNull();
    const logged = await withTenant({ schoolId }, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "school.went_live")));
    expect(logged).toHaveLength(1);
  });
});

describe("support access", () => {
  let schoolId: string;
  beforeAll(async () => {
    [{ id: schoolId }] = await withSystem((tx) => tx.select({ id: schools.id }).from(schools).where(eq(schools.code, CODES[0])));
  });

  it("needs a real reason and one of the fixed durations", async () => {
    await expect(withSystem((tx) => openSupport(tx, vps, { schoolId, reason: "pls", minutes: 60 }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(withSystem((tx) => openSupport(tx, vps, { schoolId, reason: "Checking the 7-B import", minutes: 600 }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("is live for its owner only, ends on request, and the school sees both events", async () => {
    const grant = await withSystem((tx) => openSupport(tx, vps, { schoolId, reason: "Principal reports missing students in 7-B", ticketRef: "SUP-1", minutes: 30 }));
    expect(grant.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);

    expect((await withSystem((tx) => liveGrant(tx, vps.userId, grant.id)))?.live).toBe(true);
    expect(await withSystem((tx) => liveGrant(tx, other.userId, grant.id))).toBeNull();
    await expect(withSystem((tx) => endSupport(tx, other, grant.id))).rejects.toMatchObject({ code: "NOT_FOUND" });

    await withSystem((tx) => endSupport(tx, vps, grant.id));
    expect((await withSystem((tx) => liveGrant(tx, vps.userId, grant.id)))?.live).toBe(false);

    const seen = await withTenant({ schoolId }, (tx) =>
      tx.select({ action: auditLogs.action }).from(auditLogs).where(inArray(auditLogs.action, ["support.opened", "support.closed"])),
    );
    expect(seen.map((r) => r.action).sort()).toEqual(["support.closed", "support.opened"]);
  });
});

describe("suspending a school", () => {
  it("needs a reason and signs every staff member out", async () => {
    const [{ id: schoolId }] = await withSystem((tx) => tx.select({ id: schools.id }).from(schools).where(eq(schools.code, CODES[0])));
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, MOBILES[0])));
    await withSystem(async (tx) => {
      const [d] = await tx.insert(devices).values({ userId: u.id, clientId: "vps-admin" }).returning();
      const later = new Date(Date.now() + 86_400_000);
      await tx.insert(refreshTokens).values({ userId: u.id, deviceId: d.id, clientId: "vps-admin", surface: "admin", schoolId, familyId: d.id, tokenHash: "x", expiresAt: later, absoluteExpiresAt: later });
    });

    await expect(withSystem((tx) => setSchoolStatus(tx, vps, schoolId, "suspended", "no"))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await withSystem((tx) => setSchoolStatus(tx, vps, schoolId, "suspended", "Fees unpaid since August"));

    const live = await withSystem((tx) => tx.select().from(refreshTokens).where(and(eq(refreshTokens.schoolId, schoolId), isNull(refreshTokens.revokedAt))));
    expect(live).toHaveLength(0);
    const [s] = await withSystem((tx) => tx.select().from(schools).where(eq(schools.id, schoolId)));
    expect(s.status).toBe("suspended");
  });
});
