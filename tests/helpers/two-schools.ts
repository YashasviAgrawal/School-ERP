/**
 * Two schools built the same way, for the API tests: School A ("Asha") and School B ("Zeta").
 * Each has a principal, a class teacher of 7-A who also teaches Maths, a parent and a child,
 * a class test, an exam, a diary post, a notice, a request and an alert. A mother has one
 * child in each school. School B's names all contain "Zeta", so a leak shows in any reply.
 */
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { observe } from "./contract";
import { type Tx } from "@/server/db/client";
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
import "@/server/modules/handlers";
import { createTest } from "@/server/modules/assessments/tests";
import { saveExam } from "@/server/modules/assessments/exams";
import { postEntry } from "@/server/modules/diary/service";
import { createAnnouncement } from "@/server/modules/announcements/service";
import { familyActorFor, listTypes, raiseRequest } from "@/server/modules/requests/service";
import { removeSchoolStorage } from "@/server/core/files";
import { todayISO } from "@/lib/dates";

export const TZ = "Asia/Kolkata";
export const TODAY = todayISO(TZ);
export const MODULES = ["attendance", "calendar", "timetable", "diary", "tests", "exams", "marks", "announcements", "requests", "fees"];

/** The academic year around today, so the suites run on any date. */
export function sessionDates() {
  const y = Number(TODAY.slice(0, 4));
  const start = Number(TODAY.slice(5, 7)) >= 4 ? y : y - 1;
  return { name: `${start}-${String((start + 1) % 100).padStart(2, "0")}`, startDate: `${start}-04-01`, endDate: `${start + 1}-03-31` };
}

export type World = {
  id: string;
  code: string;
  sessionId: string;
  principal: string;
  teacher: string;
  parent: string;
  kid: string;
  section: string;
  subject: string;
  test: string;
  exam: string;
  request: string;
  notice: string;
  diary: string;
  alert: string;
};

/**
 * `tag` keeps two suites apart: ids, school codes, mobiles and the branded app differ.
 * Call `setup()` in beforeAll and `cleanup()` in afterAll.
 */
export function twoSchools(tag: { hex: string; code: string; prefix: string }) {
  const PREFIX = tag.prefix;
  const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
  const SHARED = m(999); // a mother with one child in each school
  const SCHOOLS = {
    A: { id: `${tag.hex}0000-0000-4000-8000-0000000000a1`, code: `${tag.code}-A`, name: "Asha Public School", mark: "Asha", base: 0 },
    B: { id: `${tag.hex}0000-0000-4000-8000-0000000000b1`, code: `${tag.code}-B`, name: "Zeta Public School", mark: "Zeta", base: 100 },
  } as const;
  const BRANDED_A = `${tag.code.toLowerCase()}-a-family`;
  const w: Record<"A" | "B", World> = {} as never;

  async function cleanup() {
    const ids = [SCHOOLS.A.id, SCHOOLS.B.id];
    await withSystem(async (tx) => {
      await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, ids));
      await tx.delete(outboxEvents).where(inArray(outboxEvents.schoolId, ids));
      await tx.delete(notifications).where(inArray(notifications.schoolId, ids));
      // a device signed in through School A's app points at its app client: remove it first
      await tx.execute(sql`delete from devices where client_id = ${BRANDED_A}`);
      await tx.delete(appClients).where(eq(appClients.id, BRANDED_A));
      // students' own logins have accounts without a mobile number
      await tx.execute(sql`delete from users where id in (select user_id from student_logins where school_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}))`);
      await tx.delete(schools).where(inArray(schools.id, ids));
      await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
      await tx.execute(sql`delete from rate_limit_hits where bucket like ${`%${PREFIX}%`} or bucket like ${"pw:%"} or bucket like ${"stu:%"}`);
    });
    for (const id of ids) await removeSchoolStorage(id);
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
    return { id: s.id, code: s.code, sessionId, principal: p.id, teacher: ids.teacher, parent: parentId, kid: ids.kid, section, subject, test, exam, request, notice, diary, alert: alert.id };
  }

  async function setup() {
    await cleanup();
    w.A = await build("A");
    w.B = await build("B");
    await withSystem((tx) => tx.insert(appClients).values({ id: BRANDED_A, name: "Asha Public School app", type: "family", schoolId: SCHOOLS.A.id }));
  }

  const token = (claims: Omit<AccessClaims, "cid" | "did">) => signAccessToken({ cid: "test-app", did: "test-device", ...claims });
  return {
    w,
    m,
    SHARED,
    SCHOOLS,
    BRANDED_A,
    setup,
    cleanup,
    token,
    parentA: () => token({ sub: w.A.parent, srf: "family", stu: [w.A.kid] }),
    teacherA: () => token({ sub: w.A.teacher, srf: "teacher", sch: w.A.id }),
    adminA: () => token({ sub: w.A.principal, srf: "admin", sch: w.A.id }),
  };
}

/* -------------------------------------------------------- calling a route */

export type Handler = (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
export type Res = { status: number; text: string; json: Record<string, unknown> };

export async function call(h: Handler, url: string, params: Record<string, string> = {}, init: { token?: string; method?: string; body?: unknown; client?: string } = {}): Promise<Res> {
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
  observe(init.method ?? "GET", url, res.status, text.startsWith("[") ? null : json, res.headers.get("content-type"));
  return { status: res.status, text, json };
}
