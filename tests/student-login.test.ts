/**
 * Optional student login (doc "Login methods": "Student (optional, senior classes) · Admission
 * number + password set by the parent · Sees only their own record, no switcher"; "Student ·
 * Homework, timetable, marks · Same app, read-only, no switcher"; open decision "Student login:
 * a separate login for senior students, or parent login only?" — the school's setting).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { studentLogins, students } from "@/server/core/people/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { setSetting } from "@/server/core/settings";
import { signAccessToken } from "@/server/core/identity/tokens";
import { refreshSession } from "@/server/core/identity/service";
import { eligibility, loginStatus, setPassword, turnOff } from "@/server/core/identity/student-login";
import { COMMON_CLIENTS } from "@/server/core/platform/schools";
import { POST as studentLoginPOST } from "@/app/api/auth/v1/student/login/route";
import { DELETE as loginDELETE, GET as loginGET, PUT as loginPUT } from "@/app/api/family/v1/students/[id]/login/route";
import { GET as childrenGET } from "@/app/api/family/v1/me/children/route";
import { GET as diaryGET } from "@/app/api/family/v1/students/[id]/diary/route";
import { POST as seenPOST } from "@/app/api/family/v1/students/[id]/diary/seen/route";
import { GET as resultsGET } from "@/app/api/family/v1/students/[id]/results/route";
import { GET as attendanceGET } from "@/app/api/family/v1/students/[id]/attendance/route";
import { GET as requestsGET, POST as requestsPOST } from "@/app/api/family/v1/students/[id]/requests/route";
import { GET as noticesGET } from "@/app/api/family/v1/students/[id]/announcements/route";
import { GET as privacyGET } from "@/app/api/family/v1/me/privacy/route";
import { PUT as pinPUT } from "@/app/api/[surface]/v1/me/pin/route";
import { call, twoSchools } from "./helpers/two-schools";

const { w, setup, cleanup, parentA, BRANDED_A } = twoSchools({ hex: "f8f8", code: "STULOG", prefix: "9876547" });
const PASSWORD = "Ganit2026";
let admissionA = "";
let admissionB = "";

const clearTries = () => withSystem((tx) => tx.execute(sql`delete from rate_limit_hits where bucket like ${"stu:%"}`));

beforeAll(async () => {
  await setup();
  await clearTries();
  const adm = async (schoolId: string, id: string) => (await withSystem((tx) => tx.select({ no: students.admissionNo }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, id)))))[0].no;
  admissionA = await adm(w.A.id, w.A.kid);
  admissionB = await adm(w.B.id, w.B.kid);
}, 60_000);

afterAll(async () => {
  await clearTries();
  await cleanup();
  await sqlClient.end();
});

const setting = (schoolId: string, on: boolean, from: "all" | "middle" | "secondary" | "senior_secondary" = "secondary") =>
  withSystem(async (tx) => {
    await setSetting(tx, schoolId, "auth.studentLogin", on);
    await setSetting(tx, schoolId, "auth.studentLoginFrom", from);
  });
const asParentA = { userId: "", name: "Asha Father", surface: "family" as const };
const signIn = (body: Record<string, unknown>, client: string = COMMON_CLIENTS.family) => call(studentLoginPOST, "/api/auth/v1/student/login", {}, { method: "POST", body, client });
const studentToken = async (res: { json: Record<string, unknown> }) => res.json.accessToken as string;

describe("whether a child can have a login", () => {
  it("is off until the school turns it on, then only for the classes it chose", async () => {
    const check = () => withTenant({ schoolId: w.A.id }, (tx) => eligibility(tx, w.A.id, w.A.kid));
    expect(await check()).toMatchObject({ ok: false, why: "off" });
    // Class 7 is in the middle wing; the default is Class 9 and up
    await setting(w.A.id, true);
    expect(await check()).toMatchObject({ ok: false, why: "class", from: "secondary" });
    await setting(w.A.id, true, "middle");
    expect(await check()).toMatchObject({ ok: true });
    await setting(w.A.id, true, "all");
    expect(await check()).toMatchObject({ ok: true });
  });

  it("refuses a password the school doesn't allow, with the reason", async () => {
    asParentA.userId = w.A.parent;
    await setting(w.A.id, false);
    await expect(withTenant({ schoolId: w.A.id }, (tx) => setPassword(tx, asParentA, w.A.id, w.A.kid, PASSWORD))).rejects.toMatchObject({ code: "STUDENT_LOGIN_OFF" });
    await setting(w.A.id, true, "senior_secondary");
    await expect(withTenant({ schoolId: w.A.id }, (tx) => setPassword(tx, asParentA, w.A.id, w.A.kid, PASSWORD))).rejects.toMatchObject({
      code: "STUDENT_LOGIN_CLASS",
      message: expect.stringContaining("Class 11 and up"),
    });
    await setting(w.A.id, true, "middle");
  });
});

describe("a parent sets it up", () => {
  it("answers how it stands, before anything is set", async () => {
    const res = await call(loginGET, `/api/family/v1/students/${w.A.kid}/login`, { id: w.A.kid }, { token: await parentA() });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ available: true, on: false, admissionNo: admissionA, schoolCode: w.A.code, setByName: null });
  });

  it("keeps the password rules: 8 characters, letters and numbers, not the admission number", async () => {
    for (const bad of ["short1", "onlyletters", "12345678", admissionA.toLowerCase()]) {
      const res = await call(loginPUT, `/api/family/v1/students/${w.A.kid}/login`, { id: w.A.kid }, { token: await parentA(), method: "PUT", body: { password: bad } });
      expect(res.status, bad).toBe(422);
    }
  });

  it("turns the login on with the password, gives the child an account of their own, and logs it", async () => {
    const res = await call(loginPUT, `/api/family/v1/students/${w.A.kid}/login`, { id: w.A.kid }, { token: await parentA(), method: "PUT", body: { password: PASSWORD } });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ on: true, setByName: "Asha Father", setByUserId: w.A.parent, lastSignInAt: null });
    const [row] = await withSystem((tx) => tx.select().from(studentLogins).where(eq(studentLogins.studentId, w.A.kid)));
    expect(row.passwordHash).not.toContain(PASSWORD);
    const [account] = await withSystem((tx) => tx.select().from(users).where(eq(users.id, row.userId)));
    expect(account).toMatchObject({ mobile: null, email: null, passwordHash: null, name: "Asha Kid" });
    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.entityId, w.A.kid), eq(auditLogs.action, "student_login.turned_on"))));
    expect(logs).toHaveLength(1);
    expect(logs[0].actorId).toBe(w.A.parent);
  });

  it("is not for a parent of another school's child", async () => {
    const res = await call(loginPUT, `/api/family/v1/students/${w.B.kid}/login`, { id: w.B.kid }, { token: await parentA(), method: "PUT", body: { password: PASSWORD } });
    expect(res.status).toBe(403);
  });
});

describe("the student signs in", () => {
  it("with the admission number (any case) and password; the common app also sends the school code", async () => {
    const res = await signIn({ schoolCode: w.A.code, admissionNo: admissionA.toLowerCase(), password: PASSWORD, deviceName: "Asha's phone" });
    expect(res.status).toBe(200);
    expect(res.json.scope).toEqual({ surface: "family", kind: "student", schoolId: w.A.id, studentIds: [w.A.kid] });
    const status = await withTenant({ schoolId: w.A.id }, (tx) => loginStatus(tx, w.A.id, w.A.kid));
    expect(status.lastSignInAt).not.toBeNull();
  });

  it("in a school's own app without the school code; that app only ever signs in to its own school", async () => {
    expect((await signIn({ admissionNo: admissionA, password: PASSWORD }, BRANDED_A)).status).toBe(200);
    const elsewhere = await signIn({ schoolCode: w.B.code, admissionNo: admissionA, password: PASSWORD }, BRANDED_A);
    expect((elsewhere.json.scope as { schoolId: string }).schoolId).toBe(w.A.id);
  });

  it("gets the same answer for a wrong password and an unknown admission number", async () => {
    const wrong = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Wrong2026" });
    const unknown = await signIn({ schoolCode: w.A.code, admissionNo: "NOPE0000", password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.json.error).toEqual(unknown.json.error);
    // a child with no login set up looks the same as a wrong password
    expect((await signIn({ schoolCode: w.B.code, admissionNo: admissionB, password: PASSWORD })).status).toBe(401);
    expect((await signIn({ schoolCode: "NO-SUCH", admissionNo: admissionA, password: PASSWORD })).status).toBe(404);
  });
});

describe("what a student's own login can do", () => {
  let token = "";
  beforeAll(async () => {
    token = await studentToken(await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: PASSWORD }));
  });
  const url = (path: string) => `/api/family/v1/students/${w.A.kid}${path}`;

  it("sees only themselves, with no switcher", async () => {
    const res = await call(childrenGET, "/api/family/v1/me/children", {}, { token });
    expect(res.status).toBe(200);
    expect(res.json.kind).toBe("student");
    expect((res.json.children as { id: string }[]).map((c) => c.id)).toEqual([w.A.kid]);
    const parent = await call(childrenGET, "/api/family/v1/me/children", {}, { token: await parentA() });
    expect(parent.json.kind).toBe("parent");
  });

  it("reads homework, marks and attendance", async () => {
    for (const [h, path] of [
      [diaryGET, "/diary"],
      [resultsGET, "/results"],
      [attendanceGET, "/attendance"],
    ] as const) {
      const res = await call(h, url(path), { id: w.A.kid }, { token });
      expect(res.status, path).toBe(200);
    }
  });

  it("can't send or change anything", async () => {
    const seen = await call(seenPOST, url("/diary/seen"), { id: w.A.kid }, { token, method: "POST", body: { entryIds: [w.A.diary] } });
    expect(seen.status).toBe(403);
    expect((seen.json.error as { code: string }).code).toBe("STUDENT_READ_ONLY");
    const pin = await call(pinPUT, "/api/family/v1/me/pin", { surface: "family" }, { token, method: "PUT", body: { pin: "2580" } });
    expect(pin.status).toBe(403);
    expect((pin.json.error as { code: string }).code).toBe("STUDENT_LOGIN");
  });

  it("doesn't see a parent's requests, notices or privacy notice, or manage the login", async () => {
    for (const [h, u, method] of [
      [requestsGET, url("/requests"), "GET"],
      [requestsPOST, url("/requests"), "POST"],
      [noticesGET, url("/announcements"), "GET"],
      [privacyGET, "/api/family/v1/me/privacy", "GET"],
      [loginGET, url("/login"), "GET"],
      [loginDELETE, url("/login"), "DELETE"],
    ] as const) {
      const res = await call(h, u, { id: w.A.kid }, { token, method, body: method === "POST" ? { typeId: w.A.request, message: "hi" } : undefined });
      expect(res.status, `${method} ${u}`).toBe(403);
      expect((res.json.error as { code: string }).code).toBe("PARENTS_ONLY");
    }
  });

  it("can't reach another student, even with a token that names one", async () => {
    const forged = await signAccessToken({ sub: (await withSystem((tx) => tx.select().from(studentLogins).where(eq(studentLogins.studentId, w.A.kid))))[0].userId, srf: "family", cid: COMMON_CLIENTS.family, did: "x", knd: "student", stu: [w.B.kid] });
    const res = await call(diaryGET, `/api/family/v1/students/${w.B.kid}/diary`, { id: w.B.kid }, { token: forged });
    expect(res.status).toBe(403);
  });
});

describe("the parent and the school stay in charge", () => {
  // every try counts towards the limit, the good ones too
  beforeEach(clearTries);
  it("a new password signs the child out on every phone", async () => {
    const first = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: PASSWORD });
    const refresh = first.json.refreshToken as string;
    const again = await refreshSession(refresh, "family");
    expect(again?.claims).toMatchObject({ knd: "student", stu: [w.A.kid], sch: w.A.id });
    await withTenant({ schoolId: w.A.id }, (tx) => setPassword(tx, asParentA, w.A.id, w.A.kid, "Naya2027pass"));
    expect(await refreshSession(again!.refreshToken, "family")).toBeNull();
    expect((await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: PASSWORD })).status).toBe(401);
    expect((await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" })).status).toBe(200);
    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.entityId, w.A.kid), eq(auditLogs.action, "student_login.password_changed"))));
    expect(logs).toHaveLength(1);
  });

  it("the school turning it off ends sessions at the next refresh and stops sign-in", async () => {
    const s = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" });
    await setting(w.A.id, false);
    expect(await refreshSession(s.json.refreshToken as string, "family")).toBeNull();
    const res = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" });
    expect(res.status).toBe(403);
    expect((res.json.error as { code: string }).code).toBe("STUDENT_LOGIN_OFF");
    await setting(w.A.id, true, "middle");
  });

  it("a student who has left can't sign in", async () => {
    await withSystem((tx) => tx.update(students).set({ status: "left" }).where(eq(students.id, w.A.kid)));
    const res = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" });
    expect((res.json.error as { code: string }).code).toBe("STUDENT_LOGIN_LEFT");
    await withSystem((tx) => tx.update(students).set({ status: "active" }).where(eq(students.id, w.A.kid)));
  });

  it("a parent turns it off: signed out everywhere, and the password no longer works", async () => {
    const s = await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" });
    const res = await call(loginDELETE, `/api/family/v1/students/${w.A.kid}/login`, { id: w.A.kid }, { token: await parentA(), method: "DELETE" });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ on: false, available: true });
    expect(await refreshSession(s.json.refreshToken as string, "family")).toBeNull();
    expect((await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: "Naya2027pass" })).status).toBe(401);
  });

  it("the office can turn it off too, and it's logged as the office", async () => {
    await withTenant({ schoolId: w.A.id }, (tx) => setPassword(tx, asParentA, w.A.id, w.A.kid, PASSWORD));
    const out = await withTenant({ schoolId: w.A.id }, (tx) => turnOff(tx, { userId: w.A.principal, name: "Asha Principal", surface: "admin" }, w.A.id, w.A.kid));
    expect(out.on).toBe(false);
    const [log] = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.entityId, w.A.kid), eq(auditLogs.action, "student_login.turned_off"), eq(auditLogs.surface, "admin"))));
    expect(log.actorName).toBe("Asha Principal");
  });

  it("too many wrong passwords are slowed down", async () => {
    await withTenant({ schoolId: w.A.id }, (tx) => setPassword(tx, asParentA, w.A.id, w.A.kid, PASSWORD));
    await clearTries();
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) codes.push((await signIn({ schoolCode: w.A.code, admissionNo: admissionA, password: `Wrong${i}abc` })).status);
    expect(codes.slice(0, 8).every((c) => c === 401)).toBe(true);
    expect(codes[8]).toBe(429);
  });
});
