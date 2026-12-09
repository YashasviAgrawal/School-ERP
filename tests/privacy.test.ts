/**
 * The privacy notice (doc, Security & privacy: "Build in: a privacy notice on
 * a parent's first login"). The notice names only the schools this login can
 * see, is recorded once per version, and each school gets its own audit entry.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { PRIVACY_NOTICE_VERSION, privacyNotice } from "@/server/core/privacy/notice";
import { GET as privacyGET, POST as privacyPOST } from "@/app/api/family/v1/me/privacy/route";
import { GET as configGET } from "@/app/api/[surface]/v1/config/route";
import { call, twoSchools } from "./helpers/two-schools";

const { w, SHARED, setup, cleanup, token, parentA } = twoSchools({ hex: "d1d1", code: "PRIVACY", prefix: "9876540" });
let shared = "";

beforeAll(async () => {
  await setup();
  shared = (await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, SHARED))))[0].id;
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

/** The mother of one child in each school, signed in through the common app. */
const sharedCommon = () => token({ sub: shared, srf: "family", stu: [w.A.kid, w.B.kid] });
/** The same mother, signed in through School A's own app: only that child. */
const sharedBranded = () => token({ sub: shared, srf: "family", stu: [w.A.kid] });

describe("privacy notice", () => {
  it("the content covers what DPDP asks a notice to say, in English and Hindi", () => {
    for (const lang of ["en", "hi"] as const) {
      const n = privacyNotice(lang, [{ school: "Asha Public School", phone: "0522 400 1234", email: "office@asha.test" }]);
      expect(n.version).toBe(PRIVACY_NOTICE_VERSION);
      expect(n.sections).toHaveLength(7);
      expect(n.intro).toContain("Asha Public School");
      if (lang === "en") expect(n.intro).toContain("Asha Public School uses this app");
      for (const s of n.sections) expect(s.points.length).toBeGreaterThan(0);
      expect(n.contacts[0].phone).toBe("0522 400 1234");
    }
    const en = JSON.stringify(privacyNotice("en", []));
    for (const must of ["Digital Personal Data Protection Act", "never sold", "Teachers see only the classes", "erased", "breach", "Data Protection Board"]) expect(en).toContain(must);
    const hi = privacyNotice("hi", []);
    expect(hi.accept).not.toBe("I understand");
    expect(/[ऀ-ॿ]/.test(hi.title)).toBe(true);
  });

  it("a new parent has not read it; config says so", async () => {
    const res = await call(configGET, "/api/family/v1/config", { surface: "family" }, { token: await parentA() });
    expect(res.status, res.text).toBe(200);
    expect(res.json.privacyNotice).toEqual({ version: PRIVACY_NOTICE_VERSION, acknowledged: false });
    const notice = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await parentA() });
    expect(notice.json.acknowledged).toBe(false);
    expect(notice.json.acknowledgedAt).toBeNull();
  });

  it("the common app names both of a mother's schools; a school's own app names only that school", async () => {
    const common = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await sharedCommon() });
    expect(common.status, common.text).toBe(200);
    const n = common.json.notice as { intro: string; contacts: { school: string }[] };
    expect(n.contacts.map((c) => c.school)).toEqual(["Asha Public School", "Zeta Public School"]);
    expect(n.intro).toContain("Asha Public School and Zeta Public School use this app");

    const branded = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await sharedBranded() });
    expect(branded.text).toContain("Asha Public School");
    expect(branded.text).not.toContain("Zeta");
  });

  it("answers in Hindi when asked, otherwise in the parent's own language", async () => {
    const hi = await call(privacyGET, "/api/family/v1/me/privacy?lang=hi", {}, { token: await parentA() });
    expect((hi.json.notice as { language: string }).language).toBe("hi");
    await withSystem((tx) => tx.update(users).set({ preferredLanguage: "hi" }).where(eq(users.id, w.A.parent)));
    const own = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await parentA() });
    expect((own.json.notice as { language: string }).language).toBe("hi");
    await withSystem((tx) => tx.update(users).set({ preferredLanguage: "en" }).where(eq(users.id, w.A.parent)));
  });

  it("an old version is refused and nothing is recorded", async () => {
    const res = await call(privacyPOST, "/api/family/v1/me/privacy", {}, { token: await parentA(), method: "POST", body: { version: "2020-01" } });
    expect(res.status).toBe(422);
    expect((res.json.error as { code: string }).code).toBe("VALIDATION_FAILED");
    const [u] = await withSystem((tx) => tx.select({ v: users.privacyNoticeVersion }).from(users).where(eq(users.id, w.A.parent)));
    expect(u.v).toBeNull();
  });

  it("needs a family token", async () => {
    const res = await call(privacyGET, "/api/family/v1/me/privacy", {});
    expect(res.status).toBe(401);
  });

  it("tapping I understand records the version, and each school the parent sees gets an audit entry", async () => {
    const res = await call(privacyPOST, "/api/family/v1/me/privacy", {}, { token: await sharedCommon(), method: "POST", body: { version: PRIVACY_NOTICE_VERSION } });
    expect(res.status, res.text).toBe(200);
    expect(res.json.acknowledged).toBe(true);

    const [u] = await withSystem((tx) => tx.select({ v: users.privacyNoticeVersion, at: users.privacyAcceptedAt }).from(users).where(eq(users.id, shared)));
    expect(u.v).toBe(PRIVACY_NOTICE_VERSION);
    expect(u.at).toBeInstanceOf(Date);

    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.action, "privacy.acknowledged"), eq(auditLogs.actorId, shared))));
    expect(logs.map((l) => l.schoolId).sort()).toEqual([w.A.id, w.B.id].sort());
    expect(logs[0].summary).toContain(PRIVACY_NOTICE_VERSION);

    const config = await call(configGET, "/api/family/v1/config", { surface: "family" }, { token: await sharedCommon() });
    expect(config.json.privacyNotice).toEqual({ version: PRIVACY_NOTICE_VERSION, acknowledged: true });
    const again = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await sharedCommon() });
    expect(again.json.acknowledged).toBe(true);
    expect(again.json.acknowledgedAt).toBeTruthy();
  });

  it("through a school's own app, only that school's audit log hears about it", async () => {
    const before = await withSystem((tx) => tx.select().from(auditLogs).where(eq(auditLogs.actorId, w.A.parent)));
    expect(before.filter((l) => l.action === "privacy.acknowledged")).toHaveLength(0);
    const res = await call(privacyPOST, "/api/family/v1/me/privacy", {}, { token: await parentA(), method: "POST", body: { version: PRIVACY_NOTICE_VERSION } });
    expect(res.status, res.text).toBe(200);
    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.action, "privacy.acknowledged"), eq(auditLogs.actorId, w.A.parent))));
    expect(logs.map((l) => l.schoolId)).toEqual([w.A.id]);
  });

  it("teacher and admin config carry no privacy notice field", async () => {
    const res = await call(configGET, "/api/teacher/v1/config", { surface: "teacher" }, { token: await token({ sub: w.A.teacher, srf: "teacher", sch: w.A.id }) });
    expect(res.status).toBe(200);
    expect(res.json.privacyNotice).toBeUndefined();
  });
});
