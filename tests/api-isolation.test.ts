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
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { appClients, schoolModules, schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { hashPassword } from "@/server/core/identity/crypto";
import { signAccessToken, type AccessClaims } from "@/server/core/identity/tokens";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { notifications } from "@/server/core/notifications/schema";
import { notify } from "@/server/core/notifications";
import { userRoles } from "@/server/core/rbac/schema";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { createSession } from "@/server/core/academics/sessions";
import { addStandardClasses, createSections, createSubjects, listClasses } from "@/server/core/academics/structure";
import { setTeacher } from "@/server/core/academics/assignments";
import { staff } from "@/server/core/people/schema";
import { admitStudent } from "@/server/core/people/students";
import { addStaff } from "@/server/core/people/staff";
import { setSetting } from "@/server/core/settings";
import { signedFileUrl } from "@/server/core/files";
import "@/server/modules/handlers";
import { createTest } from "@/server/modules/assessments/tests";
import { saveExam } from "@/server/modules/assessments/exams";
import { postEntry } from "@/server/modules/diary/service";
import { diarySeen } from "@/server/modules/diary/schema";
import { createAnnouncement } from "@/server/modules/announcements/service";
import { announcementReads } from "@/server/modules/announcements/schema";
import { familyActorFor, listTypes, raiseRequest } from "@/server/modules/requests/service";
import { requestComments, requests } from "@/server/modules/requests/schema";
import { todayISO } from "@/lib/dates";

import { GET as configGET } from "@/app/api/[surface]/v1/config/route";
import { GET as inboxGET, POST as inboxPOST } from "@/app/api/[surface]/v1/me/notifications/route";
import { POST as publishPOST } from "@/app/api/admin/v1/exams/[id]/results/publish/route";
import { POST as logoutPOST } from "@/app/api/auth/v1/logout/route";
import { POST as otpSendPOST } from "@/app/api/auth/v1/otp/send/route";
import { POST as otpVerifyPOST } from "@/app/api/auth/v1/otp/verify/route";
import { POST as passwordPOST } from "@/app/api/auth/v1/password/login/route";
import { POST as refreshPOST } from "@/app/api/auth/v1/token/refresh/route";
import { GET as childrenGET } from "@/app/api/family/v1/me/children/route";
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
import { PUT as marksPUT } from "@/app/api/teacher/v1/assessments/[id]/marks/route";
import { GET as sheetGET } from "@/app/api/teacher/v1/assessments/[id]/route";
import { POST as submitPOST } from "@/app/api/teacher/v1/assessments/[id]/submit/route";
import { GET as sheetsGET } from "@/app/api/teacher/v1/assessments/route";
import { GET as todayGET } from "@/app/api/teacher/v1/me/today/route";
import { POST as decisionPOST } from "@/app/api/teacher/v1/requests/[id]/decision/route";
import { GET as tRequestsGET } from "@/app/api/teacher/v1/requests/route";
import { GET as registerGET, PUT as registerPUT } from "@/app/api/teacher/v1/sections/[id]/attendance/[date]/route";

const TZ = "Asia/Kolkata";
const TODAY = todayISO(TZ);
const PREFIX = "9876538";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
const SHARED = m(999); // a mother with one child in each school
const MODULES = ["attendance", "calendar", "timetable", "diary", "tests", "exams", "marks", "announcements", "requests"];

/** The academic year around today, so the suite runs on any date. */
function sessionDates() {
  const y = Number(TODAY.slice(0, 4));
  const start = Number(TODAY.slice(5, 7)) >= 4 ? y : y - 1;
  return { name: `${start}-${String((start + 1) % 100).padStart(2, "0")}`, startDate: `${start}-04-01`, endDate: `${start + 1}-03-31` };
}

type World = {
  id: string;
  code: string;
  principal: string;
  teacher: string;
  parent: string;
  kid: string;
  section: string;
  test: string;
  exam: string;
  request: string;
  notice: string;
  diary: string;
  alert: string;
};

const SCHOOLS = {
  A: { id: "a5a50000-0000-4000-8000-0000000000a1", code: "APIISO-A", name: "Asha Public School", mark: "Asha", base: 0 },
  B: { id: "a5a50000-0000-4000-8000-0000000000b1", code: "APIISO-B", name: "Zeta Public School", mark: "Zeta", base: 100 },
} as const;
const w: Record<"A" | "B", World> = {} as never;
const BRANDED_A = "apiiso-a-family";

async function cleanup() {
  const ids = [SCHOOLS.A.id, SCHOOLS.B.id];
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, ids));
    await tx.delete(outboxEvents).where(inArray(outboxEvents.schoolId, ids));
    await tx.delete(notifications).where(inArray(notifications.schoolId, ids));
    // a device signed in through School A's app points at its app client: remove it first
    await tx.execute(sql`delete from devices where client_id = ${BRANDED_A}`);
    await tx.delete(appClients).where(eq(appClients.id, BRANDED_A));
    await tx.delete(schools).where(inArray(schools.id, ids));
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
    await tx.execute(sql`delete from rate_limit_hits where bucket like ${`%${PREFIX}%`} or bucket like ${"pw:%"}`);
  });
}

async function build(key: "A" | "B"): Promise<World> {
  const s = SCHOOLS[key];
  const mark = s.mark;
  await withSystem(async (tx) => {
    await tx.insert(schools).values({ id: s.id, code: s.code, name: s.name, timeZone: TZ, status: "active" });
    await tx.insert(schoolModules).values(MODULES.map((moduleKey) => ({ schoolId: s.id, moduleKey, enabled: true })));
  });
  const [p] = await withSystem((tx) => tx.insert(users).values({ mobile: m(s.base + 1), name: `${mark} Principal` }).returning());
  const principal = { schoolId: s.id, userId: p.id, name: p.name };
  const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: s.id, userId: p.id }, fn);
  await run(async (tx) => {
    const roles = await seedDefaultRoles(tx, s.id);
    await tx.insert(staff).values({ schoolId: s.id, userId: p.id, employeeNo: "EMP001", designation: "Principal" });
    await tx.insert(userRoles).values({ schoolId: s.id, userId: p.id, roleId: roles.principal });
  });
  const sessionId = await run(async (tx) => {
    const sid = (await createSession(tx, principal, sessionDates())).id;
    await addStandardClasses(tx, principal, ["Class 7"]);
    const class7 = (await listClasses(tx, s.id)).find((c) => c.name === "Class 7")!.id;
    await createSections(tx, principal, sid, class7, ["A"]);
    await createSubjects(tx, principal, sid, class7, [{ name: "Mathematics", color: "#2563eb" }]);
    return sid;
  });
  const [{ section, subject, classId }] = await run((tx) =>
    tx.execute<{ section: string; subject: string; classId: string }>(
      sql`select se.id as section, su.id as subject, se.class_id as "classId" from sections se join subjects su on su.class_id = se.class_id and su.session_id = se.session_id where se.school_id = ${s.id}`,
    ),
  );
  const ids = await run(async (tx) => {
    const kid = (
      await admitStudent(
        tx,
        principal,
        {
          firstName: mark,
          lastName: "Kid",
          sectionId: section,
          admissionDate: sessionDates().startDate,
          dateOfBirth: "2014-02-11",
          addressLine: "4 Park Lane",
          city: "Lucknow",
          pincode: "226010",
          guardians: [
            { mobile: m(s.base + 10), relation: "father", name: `${mark} Father` },
            { mobile: SHARED, relation: "mother", name: "Shared Mother" },
          ],
        },
        { silent: true },
      )
    ).student.id;
    const t = await addStaff(tx, principal, { name: `${mark} Teacher`, mobile: m(s.base + 2), designation: "Teacher", employeeNo: "EMP002" }, { silent: true });
    await setTeacher(tx, principal, { sectionId: section, subjectId: null, staffId: t.staff.id });
    await setTeacher(tx, principal, { sectionId: section, subjectId: subject, staffId: t.staff.id });
    return { kid, teacher: t.userId };
  });
  // the teacher can also sign in with employee ID + password
  await withSystem(async (tx) => tx.update(users).set({ passwordHash: await hashPassword("Secret@123") }).where(eq(users.id, ids.teacher)));
  const perms = (userId: string) => withTenant({ schoolId: s.id, userId }, (tx) => loadPermissionSet(tx, s.id, userId, sessionId));
  const teacherActor = { schoolId: s.id, userId: ids.teacher, name: `${mark} Teacher`, timeZone: TZ, surface: "teacher" as const, perms: await perms(ids.teacher) };
  const parentId = (await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, m(s.base + 10)))))[0].id;

  const test = (await run((tx) => createTest(tx, teacherActor, { sectionId: section, subjectId: subject, title: `${mark} test`, date: TODAY, maxMarks: 20 }, TODAY))).id;
  const exam = (await run((tx) => saveExam(tx, principal, { sessionId, name: `${mark} exam`, classIds: [classId], weight: 50 }))).id;
  const diary = (await run((tx) => postEntry(tx, teacherActor, { sectionId: section, subjectId: subject, date: TODAY, type: "homework", body: `${mark} homework: exercise 4.1` }, [], TODAY))).id;
  const notice = (
    await run(async (tx) =>
      createAnnouncement(
        tx,
        { schoolId: s.id, sessionId, userId: p.id, name: p.name, perms: await perms(p.id), surface: "admin" },
        { title: `${mark} notice`, body: `${mark} news for every family.`, audience: { kind: "school" }, needsAck: true },
        null,
      ),
    )
  ).id;
  const request = (
    await withTenant({ schoolId: s.id, userId: parentId }, async (tx) => {
      const actor = await familyActorFor(tx, s.id, parentId, ids.kid);
      const query = (await listTypes(tx, s.id)).find((t) => t.kind === "query")!.id;
      return raiseRequest(tx, actor, { typeId: query, message: `${mark} question about the bus` }, null, TODAY);
    })
  ).id;
  const [alert] = await withSystem(async (tx) => {
    await notify(tx, s.id, [{ userId: parentId, studentId: ids.kid }], { audience: "family", type: "announcement.published", title: `${mark} alert`, link: "/family/notices" });
    return tx.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.userId, parentId), eq(notifications.title, `${mark} alert`)));
  });
  return { id: s.id, code: s.code, principal: p.id, teacher: ids.teacher, parent: parentId, kid: ids.kid, section, test, exam, request, notice, diary, alert: alert.id };
}

beforeAll(async () => {
  await cleanup();
  w.A = await build("A");
  w.B = await build("B");
  await withSystem((tx) => tx.insert(appClients).values({ id: BRANDED_A, name: "Asha Public School app", type: "family", schoolId: SCHOOLS.A.id }));
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

/* ---------------------------------------------------------------- helpers */

type Handler = (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Res = { status: number; text: string; json: Record<string, unknown> };
async function call(h: Handler, url: string, params: Record<string, string> = {}, init: { token?: string; method?: string; body?: unknown; client?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.client) headers["x-client-id"] = init.client;
  const res = await h(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }), { params: Promise.resolve(params) });
  const text = res.headers.get("content-type")?.includes("json") ? await res.text() : `[${res.headers.get("content-type")}]`;
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* a file */
  }
  return { status: res.status, text, json };
}

const token = (claims: Omit<AccessClaims, "cid" | "did">) => signAccessToken({ cid: "test-app", did: "test-device", ...claims });
const parentA = () => token({ sub: w.A.parent, srf: "family", stu: [w.A.kid] });
const teacherA = () => token({ sub: w.A.teacher, srf: "teacher", sch: w.A.id });
const adminA = () => token({ sub: w.A.principal, srf: "admin", sch: w.A.id });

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
});

/* ---------------------------------------------------------------- family */

describe("family surface: a School A parent", () => {
  const kid = (id: string, rest = "") => `/api/family/v1/students/${id}${rest}`;

  it("lists only their own children", async () => {
    const res = await call(childrenGET, "/api/family/v1/me/children", {}, { token: await parentA() });
    works(res);
    expect((res.json.children as { id: string }[]).map((c) => c.id)).toEqual([w.A.kid]);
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
    "admin/v1/exams/[id]/results/publish",
    "auth/v1/logout",
    "auth/v1/otp/send",
    "auth/v1/otp/verify",
    "auth/v1/password/login",
    "auth/v1/token/refresh",
    "family/v1/me/children",
    "family/v1/students/[id]/announcements",
    "family/v1/students/[id]/announcements/[announcementId]/read",
    "family/v1/students/[id]/attendance",
    "family/v1/students/[id]/diary",
    "family/v1/students/[id]/diary/seen",
    "family/v1/students/[id]/reportcards/[examId]",
    "family/v1/students/[id]/requests",
    "family/v1/students/[id]/requests/[requestId]",
    "family/v1/students/[id]/requests/[requestId]/comments",
    "family/v1/students/[id]/results",
    "files",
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
