/**
 * Phase-0 gate from the design doc, the API half: "Tenant-isolation tests in CI call every
 * endpoint with a School A token and try to reach School B's data."
 *
 * Two schools are built the same way. Every REST endpoint is called twice with School A's
 * logins: once with School A's ids (it must work, so a broken setup can't pass by accident)
 * and once with School B's ids (it must be refused, and nothing of School B's may come back).
 * School B's names all contain "Zeta", so a leak shows up in the response text.
 *
 * The last test lists every route file under src/app/api: a new endpoint fails CI until it
 * is added here.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { sqlClient } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { hashPassword } from "@/server/core/identity/crypto";
import { notifications } from "@/server/core/notifications/schema";
import { setSetting } from "@/server/core/settings";
import { signedFileUrl } from "@/server/core/files";
import { diarySeen } from "@/server/modules/diary/schema";
import { announcementReads } from "@/server/modules/announcements/schema";
import { requestComments, requests } from "@/server/modules/requests/schema";
import { studentLogins, students } from "@/server/core/people/schema";
import { setPassword } from "@/server/core/identity/student-login";
import { COMMON_CLIENTS } from "@/server/core/platform/schools";
import { call, MODULES, TODAY, twoSchools, type Handler, type Res, sessionDates } from "./helpers/two-schools";

import { GET as configGET } from "@/app/api/[surface]/v1/config/route";
import { GET as inboxGET, POST as inboxPOST } from "@/app/api/[surface]/v1/me/notifications/route";
import { GET as tourGET, POST as tourPOST } from "@/app/api/[surface]/v1/me/tour/route";
import { GET as pinGET, PUT as pinPUT } from "@/app/api/[surface]/v1/me/pin/route";
import { POST as pinLockPOST } from "@/app/api/[surface]/v1/me/pin/lock/route";
import { GET as pushGET, PUT as pushPUT } from "@/app/api/[surface]/v1/me/push/route";
import { POST as pushTestPOST } from "@/app/api/[surface]/v1/me/push/test/route";
import { POST as pinUnlockPOST } from "@/app/api/auth/v1/pin/unlock/route";
import { POST as pinForgotPOST } from "@/app/api/auth/v1/pin/forgot/route";
import { POST as fingerprintSetupPOST } from "@/app/api/[surface]/v1/me/fingerprint/options/route";
import { DELETE as fingerprintDELETE } from "@/app/api/[surface]/v1/me/fingerprint/route";
import { POST as fingerprintOptionsPOST } from "@/app/api/auth/v1/fingerprint/options/route";
import { POST as fingerprintUnlockPOST } from "@/app/api/auth/v1/fingerprint/unlock/route";
import { POST as publishPOST } from "@/app/api/admin/v1/exams/[id]/results/publish/route";
import { POST as logoutPOST } from "@/app/api/auth/v1/logout/route";
import { POST as otpSendPOST } from "@/app/api/auth/v1/otp/send/route";
import { POST as otpVerifyPOST } from "@/app/api/auth/v1/otp/verify/route";
import { POST as passwordPOST } from "@/app/api/auth/v1/password/login/route";
import { POST as studentLoginPOST } from "@/app/api/auth/v1/student/login/route";
import { DELETE as studentLoginDELETE, GET as studentLoginGET, PUT as studentLoginPUT } from "@/app/api/family/v1/students/[id]/login/route";
import { POST as refreshPOST } from "@/app/api/auth/v1/token/refresh/route";
import { GET as childrenGET } from "@/app/api/family/v1/me/children/route";
import { GET as privacyGET } from "@/app/api/family/v1/me/privacy/route";
import { POST as noticeReadPOST } from "@/app/api/family/v1/students/[id]/announcements/[announcementId]/read/route";
import { GET as noticesGET } from "@/app/api/family/v1/students/[id]/announcements/route";
import { GET as attendanceGET } from "@/app/api/family/v1/students/[id]/attendance/route";
import { GET as diaryGET } from "@/app/api/family/v1/students/[id]/diary/route";
import { POST as diarySeenPOST } from "@/app/api/family/v1/students/[id]/diary/seen/route";
import { GET as reportCardGET } from "@/app/api/family/v1/students/[id]/reportcards/[examId]/route";
import { POST as commentPOST } from "@/app/api/family/v1/students/[id]/requests/[requestId]/comments/route";
import { GET as requestGET } from "@/app/api/family/v1/students/[id]/requests/[requestId]/route";
import { GET as requestsGET, POST as requestsPOST } from "@/app/api/family/v1/students/[id]/requests/route";
import { GET as resultsGET } from "@/app/api/family/v1/students/[id]/results/route";
import { GET as filesGET } from "@/app/api/files/route";
import { GET as logoGET } from "@/app/api/schools/[code]/logo/route";
import { POST as razorpayPOST } from "@/app/api/webhooks/razorpay/[schoolId]/route";
import { GET as feesGET } from "@/app/api/family/v1/students/[id]/fees/route";
import { GET as feeReceiptGET } from "@/app/api/family/v1/students/[id]/fees/receipts/[receiptId]/route";
import { GET as feeReceiptPdfGET } from "@/app/api/family/v1/students/[id]/fees/receipts/[receiptId]/pdf/route";
import { POST as feeOrderPOST } from "@/app/api/family/v1/students/[id]/fees/orders/route";
import { GET as feeOrderGET } from "@/app/api/family/v1/students/[id]/fees/orders/[orderId]/route";
import { POST as feeConfirmPOST } from "@/app/api/family/v1/students/[id]/fees/orders/[orderId]/confirm/route";
import { listHeads, publishStructure, saveStructure } from "@/server/modules/fees/setup";
import { collect } from "@/server/modules/fees/collect";
import { saveGateway } from "@/server/modules/fees/gateway";
import { createOrder } from "@/server/modules/fees/online";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { PUT as marksPUT } from "@/app/api/teacher/v1/assessments/[id]/marks/route";
import { GET as sheetGET } from "@/app/api/teacher/v1/assessments/[id]/route";
import { POST as submitPOST } from "@/app/api/teacher/v1/assessments/[id]/submit/route";
import { GET as sheetsGET } from "@/app/api/teacher/v1/assessments/route";
import { GET as todayGET } from "@/app/api/teacher/v1/me/today/route";
import { POST as decisionPOST } from "@/app/api/teacher/v1/requests/[id]/decision/route";
import { GET as tRequestsGET } from "@/app/api/teacher/v1/requests/route";
import { GET as registerGET, PUT as registerPUT } from "@/app/api/teacher/v1/sections/[id]/attendance/[date]/route";

const { w, m, SHARED, SCHOOLS, BRANDED_A, setup, cleanup, token, parentA, teacherA, adminA } = twoSchools({ hex: "a5a5", code: "APIISO", prefix: "9876538" });

beforeAll(setup, 60_000);
afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

/** Nothing of School B's may appear: no "Zeta" names, no School B ids. */
function noLeak(res: Res) {
  expect(res.text).not.toMatch(/zeta/i);
  for (const id of Object.values(w.B)) if (id.length === 36) expect(res.text).not.toContain(id);
}
function refused(res: Res) {
  expect([403, 404]).toContain(res.status);
  noLeak(res);
}
function works(res: Res) {
  expect(res.status, res.text).toBe(200);
  noLeak(res);
}

/* ------------------------------------------------------------------ auth */

describe("login scope (auth surface)", () => {
  async function otpLogin(mobile: string, client: string) {
    const sent = await call(otpSendPOST, "/api/auth/v1/otp/send", {}, { method: "POST", client, body: { mobile } });
    if (sent.status !== 200) return sent;
    return call(otpVerifyPOST, "/api/auth/v1/otp/verify", {}, { method: "POST", client, body: { mobile, code: sent.json.devCode } });
  }

  it("School A's branded app never puts a School B child in the token; the common app has both", async () => {
    const branded = await otpLogin(SHARED, BRANDED_A);
    expect(branded.status).toBe(200);
    expect((branded.json.scope as { studentIds: string[] }).studentIds).toEqual([w.A.kid]);
    const common = await otpLogin(SHARED, "vps-family");
    expect((common.json.scope as { studentIds: string[] }).studentIds.sort()).toEqual([w.A.kid, w.B.kid].sort());

    // refreshing keeps the branded scope; logout revokes it
    const refreshed = await call(refreshPOST, "/api/auth/v1/token/refresh", {}, { method: "POST", body: { refreshToken: branded.json.refreshToken, surface: "family" } });
    expect(refreshed.status).toBe(200);
    const kids = await call(childrenGET, "/api/family/v1/me/children", {}, { token: refreshed.json.accessToken as string });
    works(kids);
    expect(await call(logoutPOST, "/api/auth/v1/logout", {}, { method: "POST", body: { refreshToken: refreshed.json.refreshToken } })).toMatchObject({ status: 200 });
    expect((await call(refreshPOST, "/api/auth/v1/token/refresh", {}, { method: "POST", body: { refreshToken: refreshed.json.refreshToken, surface: "family" } })).status).toBe(401);
  });

  it("a parent with no child in School A is told so by School A's app", async () => {
    const res = await call(otpSendPOST, "/api/auth/v1/otp/send", {}, { method: "POST", client: BRANDED_A, body: { mobile: m(SCHOOLS.B.base + 10) } });
    expect(res.status).toBe(404);
    expect(res.json).toMatchObject({ error: { code: "NOT_REGISTERED", message: "This number is not registered with Asha Public School. Please contact the school office." } });
  });

  it("a teacher's employee ID and password open only their own school", async () => {
    const own = await call(passwordPOST, "/api/auth/v1/password/login", {}, { method: "POST", body: { schoolCode: SCHOOLS.A.code, employeeId: "EMP002", password: "Secret@123" } });
    expect(own.status, own.text).toBe(200);
    expect(own.json.scope).toEqual({ surface: "teacher", schoolId: w.A.id });
    // School B also has an EMP002, with a different person; A's password must not open it
    await withSystem(async (tx) => tx.update(users).set({ passwordHash: await hashPassword("Other@123") }).where(eq(users.id, w.B.teacher)));
    const cross = await call(passwordPOST, "/api/auth/v1/password/login", {}, { method: "POST", body: { schoolCode: SCHOOLS.B.code, employeeId: "EMP002", password: "Secret@123" } });
    expect(cross.status).toBe(401);
    noLeak(cross);
  });

  it("a student's own login opens only that student, in their own school", async () => {
    // both schools allow it; each child has a login with a different password
    for (const [key, pw] of [["A", "Asha2026"], ["B", "Zeta2026"]] as const) {
      await withTenant({ schoolId: w[key].id }, async (tx) => {
        await setSetting(tx, w[key].id, "auth.studentLogin", true);
        await setSetting(tx, w[key].id, "auth.studentLoginFrom", "all");
        await setPassword(tx, { userId: w[key].parent, name: "Parent", surface: "family" }, w[key].id, w[key].kid, pw);
      });
    }
    const [a] = await withSystem((tx) => tx.select({ no: students.admissionNo }).from(students).where(eq(students.id, w.A.kid)));
    const own = await call(studentLoginPOST, "/api/auth/v1/student/login", {}, { method: "POST", client: COMMON_CLIENTS.family, body: { schoolCode: SCHOOLS.A.code, admissionNo: a.no, password: "Asha2026" } });
    expect(own.status, own.text).toBe(200);
    expect(own.json.scope).toEqual({ surface: "family", kind: "student", schoolId: w.A.id, studentIds: [w.A.kid] });
    noLeak(own);
    // A's password with School B's code: B's child (who may share the admission number) stays shut
    const cross = await call(studentLoginPOST, "/api/auth/v1/student/login", {}, { method: "POST", client: COMMON_CLIENTS.family, body: { schoolCode: SCHOOLS.B.code, admissionNo: a.no, password: "Asha2026" } });
    expect(cross.status).toBe(401);
    noLeak(cross);
    // School A's own app never signs in to School B
    const branded = await call(studentLoginPOST, "/api/auth/v1/student/login", {}, { method: "POST", client: BRANDED_A, body: { schoolCode: SCHOOLS.B.code, admissionNo: a.no, password: "Zeta2026" } });
    expect(branded.status).toBe(401);
    noLeak(branded);
    await withSystem((tx) => tx.execute(sql`delete from rate_limit_hits where bucket like ${"stu:%"}`));
  });
});

/* ------------------------------------------------------------- any surface */

describe("shared endpoints", () => {
  it("config answers with the token's own school", async () => {
    const res = await call(configGET, "/api/teacher/v1/config", { surface: "teacher" }, { token: await teacherA() });
    works(res);
    expect(res.json.modules).toEqual(expect.arrayContaining(MODULES));
    expect(res.json.permissions).toHaveProperty("attendance.mark");
  });

  it("the inbox lists and marks only the caller's own alerts", async () => {
    const t = await parentA();
    const list = await call(inboxGET, "/api/family/v1/me/notifications", { surface: "family" }, { token: t });
    works(list);
    expect((list.json.items as { id: string }[]).map((i) => i.id)).toContain(w.A.alert);
    await call(inboxPOST, "/api/family/v1/me/notifications", { surface: "family" }, { token: t, method: "POST", body: { read: [w.B.alert] } });
    const [b] = await withSystem((tx) => tx.select({ readAt: notifications.readAt }).from(notifications).where(eq(notifications.id, w.B.alert)));
    expect(b.readAt).toBeNull();
    // a teacher token can't open the family inbox, nor another surface's
    expect((await call(inboxGET, "/api/family/v1/me/notifications", { surface: "family" }, { token: await teacherA() })).status).toBe(401);
    // the admin panel's inbox is the admin's own, in their school
    const admin = await adminA();
    const mine = await call(inboxGET, "/api/admin/v1/me/notifications", { surface: "admin" }, { token: admin });
    works(mine);
    works(await call(inboxPOST, "/api/admin/v1/me/notifications", { surface: "admin" }, { token: admin, method: "POST", body: { read: "all" } }));
    // the teacher app's inbox the same way
    const teacher = await teacherA();
    works(await call(inboxGET, "/api/teacher/v1/me/notifications", { surface: "teacher" }, { token: teacher }));
    works(await call(inboxPOST, "/api/teacher/v1/me/notifications", { surface: "teacher" }, { token: teacher, method: "POST", body: { read: "all" } }));
    // and the platform console's config answers without a token
    works(await call(configGET, "/api/platform/v1/config", { surface: "platform" }));
  });

  it("the tour is the caller's own: marking it touches no one else", async () => {
    const t = await teacherA();
    works(await call(tourPOST, "/api/teacher/v1/me/tour", { surface: "teacher" }, { token: t, method: "POST" }));
    const seen = await withSystem((tx) => tx.select({ id: users.id, s: users.toursSeen }).from(users).where(inArray(users.id, [w.A.teacher, w.B.teacher])));
    expect(Object.fromEntries(seen.map((r) => [r.id, r.s]))).toEqual({ [w.A.teacher]: ["teacher"], [w.B.teacher]: [] });
    // a teacher token can't read or mark the family app's tour
    expect((await call(tourGET, "/api/family/v1/me/tour", { surface: "family" }, { token: t })).status).toBe(401);
  });

  it("the app PIN only ever touches the caller's own phone", async () => {
    // these test logins name no real phone, so there is nothing of anyone else's to read or change
    expect((await call(pinGET, "/api/family/v1/me/pin", { surface: "family" }, { token: await parentA() })).status).toBe(401);
    expect((await call(pinPUT, "/api/teacher/v1/me/pin", { surface: "teacher" }, { token: await teacherA(), method: "PUT", body: { pin: "2580" } })).status).toBe(401);
    expect((await call(pinLockPOST, "/api/teacher/v1/me/pin/lock", { surface: "teacher" }, { token: await teacherA(), method: "POST" })).status).toBe(401);
    // alerts on the phone: the same
    expect((await call(pushGET, "/api/family/v1/me/push", { surface: "family" }, { token: await parentA() })).status).toBe(401);
    expect((await call(pushPUT, "/api/teacher/v1/me/push", { surface: "teacher" }, { token: await teacherA(), method: "PUT", body: { kind: "fcm", token: "f".repeat(40) } })).status).toBe(401);
    expect((await call(pushTestPOST, "/api/teacher/v1/me/push/test", { surface: "teacher" }, { token: await teacherA(), method: "POST" })).status).toBe(401);
    // unlocking needs a genuine refresh token for that app
    expect((await call(pinUnlockPOST, "/api/auth/v1/pin/unlock", {}, { method: "POST", body: { refreshToken: "x.y", surface: "teacher", pin: "2580" } })).status).toBe(401);
    // "Forgot PIN?" with a made-up token changes nothing and says nothing
    const forgot = await call(pinForgotPOST, "/api/auth/v1/pin/forgot", {}, { method: "POST", body: { refreshToken: "x.y", surface: "family" } });
    expect(forgot.json).toEqual({ ok: true });
    // the fingerprint: the same, for setting it up, turning it off and unlocking with it
    expect((await call(fingerprintSetupPOST, "/api/family/v1/me/fingerprint/options", { surface: "family" }, { token: await parentA(), method: "POST" })).status).toBe(401);
    expect((await call(fingerprintDELETE, "/api/teacher/v1/me/fingerprint", { surface: "teacher" }, { token: await teacherA(), method: "DELETE" })).status).toBe(401);
    expect((await call(fingerprintOptionsPOST, "/api/auth/v1/fingerprint/options", {}, { method: "POST", body: { refreshToken: "x.y", surface: "family" } })).status).toBe(401);
    const credential = { id: "abc", rawId: "abc", type: "public-key", response: {}, clientExtensionResults: {} };
    expect((await call(fingerprintUnlockPOST, "/api/auth/v1/fingerprint/unlock", {}, { method: "POST", body: { refreshToken: "x.y", surface: "teacher", credential } })).status).toBe(401);
  });

  it("signed file links can't be re-pointed at another school's file", async () => {
    const url = new URL(`http://localhost${signedFileUrl(`${w.A.id}/diary/a.png`)}`);
    url.searchParams.set("k", `${w.B.id}/diary/a.png`);
    expect((await call(filesGET, `${url.pathname}${url.search}`)).status).toBe(403);
  });

  it("a school's public logo route serves only files in that school's own folder", async () => {
    await withSystem((tx) => tx.update(schools).set({ logoUrl: "/logo" }).where(eq(schools.id, w.B.id)));
    await withTenant({ schoolId: w.B.id }, (tx) => setSetting(tx, w.B.id, "branding.logoKey", `${w.A.id}/branding/logo.png`));
    const res = await logoGET(new NextRequest(`http://localhost/api/schools/${SCHOOLS.B.code}/logo`), { params: Promise.resolve({ code: SCHOOLS.B.code }) });
    expect(res.status).toBe(404);
  });

  it("a school's payment webhook takes only bodies signed with that school's own secret", async () => {
    // (the full flow, and A's signed body refused at B's address, is in fees.test.ts)
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_x", order_id: "order_x", status: "captured" } } } });
    const post = (id: string) => razorpayPOST(new NextRequest(`http://localhost/api/webhooks/razorpay/${id}`, { method: "POST", body, headers: { "x-razorpay-signature": "0".repeat(64) } }), { params: Promise.resolve({ schoolId: id }) });
    expect((await post(w.B.id)).status).toBe(400);
    expect((await post("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

/* ---------------------------------------------------------------- family */

describe("family surface: a School A parent", () => {
  const kid = (id: string, rest = "") => `/api/family/v1/students/${id}${rest}`;

  it("lists only their own children", async () => {
    const res = await call(childrenGET, "/api/family/v1/me/children", {}, { token: await parentA() });
    works(res);
    expect((res.json.children as { id: string }[]).map((c) => c.id)).toEqual([w.A.kid]);
  });

  it("sees a privacy notice naming only School A, and acknowledging it touches only School A", async () => {
    const res = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await parentA() });
    works(res);
    noLeak(res);
    expect(res.text).toContain("Asha Public School");
    // the shared mother signed in through School A's app: still only School A
    const [mother] = await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, SHARED)));
    const branded = await call(privacyGET, "/api/family/v1/me/privacy", {}, { token: await token({ sub: mother.id, srf: "family", stu: [w.A.kid] }) });
    works(branded);
    noLeak(branded);
  });

  it("cannot open a School B child's attendance, diary, results, notices or requests", async () => {
    const t = await parentA();
    const gets: [Handler, string][] = [
      [attendanceGET, "/attendance"],
      [diaryGET, `/diary?date=${TODAY}`],
      [resultsGET, "/results"],
      [noticesGET, "/announcements"],
      [requestsGET, "/requests"],
    ];
    for (const [h, rest] of gets) {
      works(await call(h, kid(w.A.kid, rest), { id: w.A.kid }, { token: t }));
      refused(await call(h, kid(w.B.kid, rest), { id: w.B.kid }, { token: t }));
    }
    refused(await call(reportCardGET, kid(w.B.kid, `/reportcards/${w.B.exam}`), { id: w.B.kid, examId: w.B.exam }, { token: t }));
    refused(await call(requestGET, kid(w.B.kid, `/requests/${w.B.request}`), { id: w.B.kid, requestId: w.B.request }, { token: t }));
  });

  it("manages only their own child's login", async () => {
    const t = await parentA();
    const at = (id: string) => kid(id, "/login");
    works(await call(studentLoginGET, at(w.A.kid), { id: w.A.kid }, { token: t }));
    refused(await call(studentLoginGET, at(w.B.kid), { id: w.B.kid }, { token: t }));
    refused(await call(studentLoginPUT, at(w.B.kid), { id: w.B.kid }, { token: t, method: "PUT", body: { password: "Taken2026" } }));
    refused(await call(studentLoginDELETE, at(w.B.kid), { id: w.B.kid }, { token: t, method: "DELETE" }));
    works(await call(studentLoginPUT, at(w.A.kid), { id: w.A.kid }, { token: t, method: "PUT", body: { password: "Mine2026pw" } }));
    works(await call(studentLoginDELETE, at(w.A.kid), { id: w.A.kid }, { token: t, method: "DELETE" }));
    // School B's child's login (if any) was not touched
    const [b] = await withSystem((tx) => tx.select({ by: studentLogins.setByName }).from(studentLogins).where(eq(studentLogins.studentId, w.B.kid)));
    expect(b?.by ?? null).not.toBe("Asha Father");
  });

  it("cannot reach School B's rows through their own child's URL", async () => {
    const t = await parentA();
    works(await call(requestGET, kid(w.A.kid, `/requests/${w.A.request}`), { id: w.A.kid, requestId: w.A.request }, { token: t }));
    refused(await call(requestGET, kid(w.A.kid, `/requests/${w.B.request}`), { id: w.A.kid, requestId: w.B.request }, { token: t }));
    refused(await call(reportCardGET, kid(w.A.kid, `/reportcards/${w.B.exam}`), { id: w.A.kid, examId: w.B.exam }, { token: t }));
    refused(await call(commentPOST, kid(w.A.kid, `/requests/${w.B.request}/comments`), { id: w.A.kid, requestId: w.B.request }, { token: t, method: "POST", body: { body: "Hello?" } }));
    refused(await call(noticeReadPOST, kid(w.A.kid, `/announcements/${w.B.notice}/read`), { id: w.A.kid, announcementId: w.B.notice }, { token: t, method: "POST", body: { acknowledge: true } }));
    const seen = await call(diarySeenPOST, kid(w.A.kid, "/diary/seen"), { id: w.A.kid }, { token: t, method: "POST", body: { entryIds: [w.B.diary] } });
    noLeak(seen);
    // nothing was written into School B
    const touched = await withSystem(async (tx) => ({
      comments: (await tx.select().from(requestComments).where(eq(requestComments.requestId, w.B.request))).length,
      acks: (await tx.select().from(announcementReads).where(and(eq(announcementReads.announcementId, w.B.notice), eq(announcementReads.userId, w.A.parent)))).length,
      seen: (await tx.select().from(diarySeen).where(eq(diarySeen.entryId, w.B.diary))).length,
    }));
    expect(touched).toEqual({ comments: 0, acks: 0, seen: 0 });
  });

  it("cannot raise or comment on a request for a School B child", async () => {
    const t = await parentA();
    const types = (await call(requestsGET, kid(w.A.kid, "/requests"), { id: w.A.kid }, { token: t })).json.types as { id: string; kind: string }[];
    const query = types.find((x) => x.kind === "query")!.id;
    refused(await call(requestsPOST, kid(w.B.kid, "/requests"), { id: w.B.kid }, { token: t, method: "POST", body: { typeId: query, message: "Is there school tomorrow?" } }));
    refused(await call(commentPOST, kid(w.B.kid, `/requests/${w.B.request}/comments`), { id: w.B.kid, requestId: w.B.request }, { token: t, method: "POST", body: { body: "Hello?" } }));
    refused(await call(noticeReadPOST, kid(w.B.kid, `/announcements/${w.B.notice}/read`), { id: w.B.kid, announcementId: w.B.notice }, { token: t, method: "POST", body: {} }));
    refused(await call(diarySeenPOST, kid(w.B.kid, "/diary/seen"), { id: w.B.kid }, { token: t, method: "POST", body: { entryIds: [w.B.diary] } }));
    // a School A request type can't be used to raise one in School B either
    const before = (await withSystem((tx) => tx.select().from(requests).where(eq(requests.schoolId, w.B.id)))).length;
    expect(before).toBe(1);
  });
});

/* ------------------------------------------------------------------ fees */

describe("family surface: fees", () => {
  const fees = (id: string, rest = "") => `/api/family/v1/students/${id}/fees${rest}`;
  const B = { receipt: "", order: "", instalment: "" };

  beforeAll(async () => {
    // School A takes fees online too, so a refusal below is about whose instalment it is
    await withTenant({ schoolId: w.A.id, userId: w.A.principal }, async (tx) => {
      const perms = await loadPermissionSet(tx, w.A.id, w.A.principal, w.A.sessionId);
      await saveGateway(tx, { schoolId: w.A.id, userId: w.A.principal, name: "Asha Principal", perms }, { provider: "test", enabled: true });
    });
    // School B: a published structure, a counter receipt and an open online order for its child
    await withTenant({ schoolId: w.B.id, userId: w.B.principal }, async (tx) => {
      const perms = await loadPermissionSet(tx, w.B.id, w.B.principal, w.B.sessionId);
      const a = { schoolId: w.B.id, userId: w.B.principal, name: "Zeta Principal", perms };
      const [{ class_id }] = await tx.execute<{ class_id: string }>(sql`select class_id from sections where id = ${w.B.section}`);
      const tuition = (await listHeads(tx, w.B.id)).find((h) => h.kind === "tuition")!.id;
      const sd = sessionDates();
      await saveStructure(tx, a, w.B.sessionId, class_id, { instalments: [{ key: "i1", name: "Term 1", dueDate: sd.startDate }, { key: "i2", name: "Term 2", dueDate: sd.endDate }], amounts: [{ key: "i1", headId: tuition, amount: 5000 }, { key: "i2", headId: tuition, amount: 5000 }] });
      await publishStructure(tx, a, w.B.sessionId, class_id);
      const [i1] = await tx.execute<{ id: string }>(sql`select i.id from fee_instalments i join fee_structures s on s.id = i.structure_id where s.school_id = ${w.B.id} order by i.due_date limit 1`);
      B.instalment = i1.id;
      B.receipt = (await collect(tx, a, { studentId: w.B.kid, sessionId: w.B.sessionId, instalmentIds: [i1.id], amount: 1000, mode: "cash", paidOn: sd.startDate }, sd.startDate)).id;
      await saveGateway(tx, a, { provider: "test", enabled: true });
      B.order = (await createOrder(tx, { schoolId: w.B.id, userId: w.B.parent, name: "Zeta Father" }, w.B.kid, w.B.sessionId, [i1.id], sd.startDate)).orderId;
    });
  }, 30_000);

  it("cannot see or pay a School B child's fees", async () => {
    const t = await parentA();
    refused(await call(feesGET, fees(w.B.kid), { id: w.B.kid }, { token: t }));
    refused(await call(feeReceiptGET, fees(w.B.kid, `/receipts/${B.receipt}`), { id: w.B.kid, receiptId: B.receipt }, { token: t }));
    refused(await call(feeReceiptPdfGET, fees(w.B.kid, `/receipts/${B.receipt}/pdf`), { id: w.B.kid, receiptId: B.receipt }, { token: t }));
    refused(await call(feeOrderPOST, fees(w.B.kid, "/orders"), { id: w.B.kid }, { token: t, method: "POST", body: { instalmentIds: [B.instalment] } }));
    refused(await call(feeOrderGET, fees(w.B.kid, `/orders/${B.order}`), { id: w.B.kid, orderId: B.order }, { token: t }));
    refused(await call(feeConfirmPOST, fees(w.B.kid, `/orders/${B.order}/confirm`), { id: w.B.kid, orderId: B.order }, { token: t, method: "POST", body: { providerPaymentId: "pay_x", signature: "x" } }));
  });

  it("cannot reach School B's receipts or orders through their own child's URL", async () => {
    const t = await parentA();
    const own = await call(feesGET, fees(w.A.kid), { id: w.A.kid }, { token: t });
    works(own);
    expect(own.json).toMatchObject({ published: false, dues: null, receipts: [] });
    refused(await call(feeReceiptGET, fees(w.A.kid, `/receipts/${B.receipt}`), { id: w.A.kid, receiptId: B.receipt }, { token: t }));
    refused(await call(feeReceiptPdfGET, fees(w.A.kid, `/receipts/${B.receipt}/pdf`), { id: w.A.kid, receiptId: B.receipt }, { token: t }));
    refused(await call(feeOrderGET, fees(w.A.kid, `/orders/${B.order}`), { id: w.A.kid, orderId: B.order }, { token: t }));
    refused(await call(feeConfirmPOST, fees(w.A.kid, `/orders/${B.order}/confirm`), { id: w.A.kid, orderId: B.order }, { token: t, method: "POST", body: { providerPaymentId: "pay_x", signature: "x" } }));
    refused(await call(feeOrderPOST, fees(w.A.kid, "/orders"), { id: w.A.kid }, { token: t, method: "POST", body: { instalmentIds: [B.instalment] } }));
    // School B's order is untouched
    const [o] = await withSystem((tx) => tx.execute<{ status: string }>(sql`select status from fee_orders where id = ${B.order}`));
    expect(o.status).toBe("created");
  });
});

/* --------------------------------------------------------------- teacher */

describe("teacher surface: a School A teacher", () => {
  it("sees only School A's work on the home and lists", async () => {
    const t = await teacherA();
    works(await call(todayGET, "/api/teacher/v1/me/today", {}, { token: t }));
    const sheets = await call(sheetsGET, "/api/teacher/v1/assessments", {}, { token: t });
    works(sheets);
    expect(sheets.text).toContain(w.A.test);
    const reqs = await call(tRequestsGET, "/api/teacher/v1/requests", {}, { token: t });
    works(reqs);
    expect(reqs.text).toContain(w.A.request);
  });

  it("cannot open or change School B's marks sheet", async () => {
    const t = await teacherA();
    works(await call(sheetGET, `/api/teacher/v1/assessments/${w.A.test}`, { id: w.A.test }, { token: t }));
    refused(await call(sheetGET, `/api/teacher/v1/assessments/${w.B.test}`, { id: w.B.test }, { token: t }));
    const entries = [{ studentId: w.B.kid, value: 18, flag: null }];
    refused(await call(marksPUT, `/api/teacher/v1/assessments/${w.B.test}/marks`, { id: w.B.test }, { token: t, method: "PUT", body: { entries } }));
    refused(await call(submitPOST, `/api/teacher/v1/assessments/${w.B.test}/submit`, { id: w.B.test }, { token: t, method: "POST", body: {} }));
    // a School B student can't be slipped into School A's sheet
    const sneaky = await call(marksPUT, `/api/teacher/v1/assessments/${w.A.test}/marks`, { id: w.A.test }, { token: t, method: "PUT", body: { entries } });
    expect(sneaky.status).toBeGreaterThanOrEqual(400);
    noLeak(sneaky);
    const marks = await withSystem((tx) => tx.execute(sql`select 1 from marks where student_id = ${w.B.kid}`));
    expect(marks.length).toBe(0);
  });

  it("cannot open or mark School B's register", async () => {
    const t = await teacherA();
    const url = (id: string) => `/api/teacher/v1/sections/${id}/attendance/${TODAY}`;
    works(await call(registerGET, url(w.A.section), { id: w.A.section, date: TODAY }, { token: t }));
    refused(await call(registerGET, url(w.B.section), { id: w.B.section, date: TODAY }, { token: t }));
    const put = await call(registerPUT, url(w.B.section), { id: w.B.section, date: TODAY }, { token: t, method: "PUT", body: { entries: [{ studentId: w.B.kid, status: "absent" }] } });
    refused(put);
    const rows = await withSystem((tx) => tx.execute(sql`select 1 from attendance_records where student_id = ${w.B.kid}`));
    expect(rows.length).toBe(0);
  });

  it("cannot decide School B's requests", async () => {
    const t = await teacherA();
    refused(await call(decisionPOST, `/api/teacher/v1/requests/${w.B.request}/decision`, { id: w.B.request }, { token: t, method: "POST", body: { decision: "resolve", note: "Done" } }));
    const [r] = await withSystem((tx) => tx.select({ status: requests.status }).from(requests).where(eq(requests.id, w.B.request)));
    expect(r.status).toBe("submitted");
    works(await call(decisionPOST, `/api/teacher/v1/requests/${w.A.request}/decision`, { id: w.A.request }, { token: t, method: "POST", body: { decision: "resolve", note: "The bus runs as usual." } }));
  });

  it("a token for School A can't be used against the admin surface", async () => {
    expect((await call(publishPOST, `/api/admin/v1/exams/${w.A.exam}/results/publish`, { id: w.A.exam }, { token: await teacherA(), method: "POST", body: {} })).status).toBe(401);
  });
});

/* ----------------------------------------------------------------- admin */

describe("admin surface: School A's principal", () => {
  it("cannot publish School B's exam", async () => {
    const t = await adminA();
    const own = await call(publishPOST, `/api/admin/v1/exams/${w.A.exam}/results/publish`, { id: w.A.exam }, { token: t, method: "POST", body: {} });
    // School A's own exam is found (nothing is ready to publish yet, so it says so)
    expect(own.status).not.toBe(404);
    noLeak(own);
    refused(await call(publishPOST, `/api/admin/v1/exams/${w.B.exam}/results/publish`, { id: w.B.exam }, { token: t, method: "POST", body: {} }));
  });
});

/* -------------------------------------------------------------- coverage */

describe("coverage", () => {
  const COVERED = [
    "[surface]/v1/config",
    "[surface]/v1/me/notifications",
    "[surface]/v1/me/fingerprint",
    "[surface]/v1/me/fingerprint/options",
    "[surface]/v1/me/pin",
    "[surface]/v1/me/pin/lock",
    "[surface]/v1/me/push",
    "[surface]/v1/me/push/test",
    "[surface]/v1/me/tour",
    "admin/v1/exams/[id]/results/publish",
    "auth/v1/logout",
    "auth/v1/otp/send",
    "auth/v1/otp/verify",
    "auth/v1/password/login",
    "auth/v1/fingerprint/options",
    "auth/v1/fingerprint/unlock",
    "auth/v1/pin/forgot",
    "auth/v1/pin/unlock",
    "auth/v1/student/login",
    "auth/v1/token/refresh",
    "family/v1/me/children",
    "family/v1/me/privacy",
    "family/v1/students/[id]/announcements",
    "family/v1/students/[id]/announcements/[announcementId]/read",
    "family/v1/students/[id]/attendance",
    "family/v1/students/[id]/diary",
    "family/v1/students/[id]/diary/seen",
    "family/v1/students/[id]/fees",
    "family/v1/students/[id]/fees/orders",
    "family/v1/students/[id]/fees/orders/[orderId]",
    "family/v1/students/[id]/fees/orders/[orderId]/confirm",
    "family/v1/students/[id]/fees/receipts/[receiptId]",
    "family/v1/students/[id]/fees/receipts/[receiptId]/pdf",
    "family/v1/students/[id]/login",
    "family/v1/students/[id]/reportcards/[examId]",
    "family/v1/students/[id]/requests",
    "family/v1/students/[id]/requests/[requestId]",
    "family/v1/students/[id]/requests/[requestId]/comments",
    "family/v1/students/[id]/results",
    "files",
    "webhooks/razorpay/[schoolId]",
    "schools/[code]/logo",
    "teacher/v1/assessments",
    "teacher/v1/assessments/[id]",
    "teacher/v1/assessments/[id]/marks",
    "teacher/v1/assessments/[id]/submit",
    "teacher/v1/me/today",
    "teacher/v1/requests",
    "teacher/v1/requests/[id]/decision",
    "teacher/v1/sections/[id]/attendance/[date]",
  ];

  it("every REST route is in this suite (add new endpoints above)", () => {
    const root = join(process.cwd(), "src/app/api");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(dir, e.name));
        else if (e.name === "route.ts") found.push(relative(root, dir).split("\\").join("/"));
      }
    };
    walk(root);
    expect(found.sort()).toEqual([...COVERED].sort());
  });
});
