/**
 * People: students, guardians (parent logins) and staff, plus the Excel import.
 * Acceptance from the plan: a 40-row import creates students, enrollments,
 * parent accounts and sibling links.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { and, eq, inArray, isNull, like, sql } from "drizzle-orm";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools } from "@/server/core/platform/schema";
import { devices, refreshTokens, users } from "@/server/core/identity/schema";
import { rateLimitHits } from "@/server/core/http/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { notifications } from "@/server/core/notifications/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { enrollments, teacherAssignments } from "@/server/core/academics/schema";
import type { AcademicActor } from "@/server/core/academics/common";
import { createSession } from "@/server/core/academics/sessions";
import { addStandardClasses, createSections, listClasses } from "@/server/core/academics/structure";
import { setTeacher } from "@/server/core/academics/assignments";
import { withdrawStudent } from "@/server/core/academics/enrollment";
import { drainOutbox } from "@/server/core/events/dispatcher";
import "@/server/core/people/handlers";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { changeUserMobile, linkGuardian, listGuardians, lookupGuardian, removeGuardian, requestMobileChange } from "@/server/core/people/guardians";
import { admitStudent, contactVisibility, getStudentProfile, listStudents, markLeft, readmitStudent, siblingsOf, studentCounts, suggestAdmissionNo, updateStudent } from "@/server/core/people/students";
import { addStaff, listStaff, setStaffStatus, updateStaff } from "@/server/core/people/staff";
import {
  checkStaffRows,
  checkStudentRows,
  classKey,
  commitStaffRows,
  commitStudentRows,
  mapHeaders,
  parseBloodGroup,
  parseCsv,
  parseDate,
  parseGender,
  readSheet,
  STAFF_FIELDS,
  STUDENT_FIELDS,
  staffTemplate,
  studentTemplate,
  toRawRows,
} from "@/server/core/people/import";

const S = "beef0e0e-0000-4000-8000-0000000000a1";
const OTHER = "beef0e0e-0000-4000-8000-0000000000b2";
const PREFIX = "9876533";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
let actor: AcademicActor;
let sessionId: string;
const sec: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: actor.userId }, fn);

async function cleanup() {
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, [S, OTHER]));
    await tx.delete(outboxEvents).where(inArray(outboxEvents.schoolId, [S, OTHER]));
    await tx.delete(schools).where(inArray(schools.id, [S, OTHER]));
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
    await tx.delete(rateLimitHits).where(like(rateLimitHits.bucket, `otp:mobile:${PREFIX}%`));
  });
}

beforeAll(async () => {
  await cleanup();
  await withSystem((tx) =>
    tx.insert(schools).values([
      { id: S, code: "PPL-T", name: "People Test School" },
      { id: OTHER, code: "PPL-O", name: "Other People School" },
    ]),
  );
  const [p] = await withSystem((tx) => tx.insert(users).values({ mobile: m(0), name: "Pia Principal" }).returning());
  actor = { schoolId: S, userId: p.id, name: p.name };
  await withTenant({ schoolId: S }, async (tx) => {
    const r = await seedDefaultRoles(tx, S);
    await tx.insert(staff).values({ schoolId: S, userId: p.id, employeeNo: "EMP001", designation: "Principal" });
    await tx.insert(userRoles).values({ schoolId: S, userId: p.id, roleId: r.principal });
  });
  await run(async (tx) => {
    sessionId = (await createSession(tx, actor, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" })).id;
    await addStandardClasses(tx, actor, ["Class 6", "Class 7"]);
    const cls = await listClasses(tx, S);
    const c6 = cls.find((c) => c.name === "Class 6")!;
    const c7 = cls.find((c) => c.name === "Class 7")!;
    await createSections(tx, actor, sessionId, c6.id, ["A", "B"]);
    await createSections(tx, actor, sessionId, c7.id, ["A"]);
  });
  const rows = await run((tx) => tx.execute<{ id: string; label: string }>(sql`select s.id, c.short_name || '-' || s.name as label from sections s join classes c on c.id = s.class_id where s.school_id = ${S}`));
  for (const r of rows) sec[r.label] = r.id;
});

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

let aarav: string;
let bela: string;

describe("admission & parent accounts", () => {
  it("admits a student, places them, and creates one login per parent mobile", async () => {
    const res = await run((tx) =>
      admitStudent(tx, actor, {
        firstName: "Aarav",
        lastName: "Mehta",
        gender: "male",
        dateOfBirth: "2014-08-21",
        sectionId: sec["6-A"],
        guardians: [
          { relation: "father", name: "Rohit Mehta", mobile: `+91 ${m(10)}` },
          { relation: "mother", name: "Anita Mehta", mobile: `0${m(11)}` },
        ],
      }),
    );
    aarav = res.student.id;
    expect(res.parentsCreated).toBe(2);
    expect(res.admissionNo).toMatch(/\d{4}$/);
    const profile = await run((tx) => getStudentProfile(tx, S, aarav));
    expect(profile!.current?.label).toBe("6-A");
    expect(profile!.guardians.map((g) => [g.relation, g.isPrimary])).toEqual([
      ["father", true],
      ["mother", false],
    ]);
    const inbox = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.schoolId, S), eq(notifications.studentId, aarav))));
    expect(inbox).toHaveLength(2);
  });

  it("a second child with the same father mobile reuses his login and shows as a sibling", async () => {
    const lookup = await run((tx) => lookupGuardian(tx, S, m(10)));
    expect(lookup).toMatchObject({ exists: true, name: "Rohit Mehta", children: [{ name: "Aarav Mehta", classLabel: "6-A" }] });
    const res = await run((tx) =>
      admitStudent(tx, actor, { firstName: "Bela", lastName: "Mehta", gender: "female", sectionId: sec["7-A"], guardians: [{ relation: "father", name: "Rohit Mehta", mobile: m(10) }] }),
    );
    bela = res.student.id;
    expect(res.parentsCreated).toBe(0);
    const sibs = await run((tx) => siblingsOf(tx, S, bela));
    expect(sibs.map((s) => s.name)).toEqual(["Aarav Mehta"]);
    expect(await run((tx) => suggestAdmissionNo(tx, S))).not.toBe(res.admissionNo);
  });

  it("never reveals another school's parents", async () => {
    const [u] = await withSystem((tx) => tx.insert(users).values({ mobile: m(12), name: "Elsewhere Parent" }).returning());
    await withTenant({ schoolId: OTHER }, async (tx) => {
      const [kid] = await tx.insert(students).values({ schoolId: OTHER, admissionNo: "O1", firstName: "Other" }).returning();
      await tx.insert(guardianLinks).values({ schoolId: OTHER, studentId: kid.id, userId: u.id, relation: "mother" });
    });
    const r = await run((tx) => lookupGuardian(tx, S, m(12)));
    expect(r).toMatchObject({ exists: true, name: null, children: [] });
    expect(await run((tx) => lookupGuardian(tx, S, m(13)))).toMatchObject({ exists: false });
  });

  it("refuses a duplicate admission number and a bad date of birth", async () => {
    const [{ admissionNo }] = await run((tx) => tx.select().from(students).where(eq(students.id, aarav)));
    await expect(run((tx) => admitStudent(tx, actor, { firstName: "Dup", admissionNo, guardians: [] }))).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(run((tx) => admitStudent(tx, actor, { firstName: "Baby", dateOfBirth: "2026-11-01", guardians: [] }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("edits a profile and audits exactly what changed", async () => {
    await run((tx) => updateStudent(tx, actor, aarav, { firstName: "Aarav", lastName: "Mehta", bloodGroup: "B+", city: "Lucknow" }));
    const [log] = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), eq(auditLogs.action, "student.updated"))));
    expect(log.summary).toContain("blood group");
    expect(log.summary).toContain("city");
  });
});

describe("student register", () => {
  it("searches by name, admission no. and parent mobile, and respects a teacher's sections", async () => {
    const all = await run((tx) => listStudents(tx, S, sessionId, "all", { q: "mehta" }));
    expect(all.total).toBe(2);
    const byMobile = await run((tx) => listStudents(tx, S, sessionId, "all", { q: m(11).slice(-6) }));
    expect(byMobile.rows.map((r) => r.firstName)).toEqual(["Aarav"]);
    const sixA = await run((tx) => listStudents(tx, S, sessionId, "all", { sectionId: sec["6-A"] }));
    expect(sixA.rows.map((r) => [r.firstName, r.classLabel, r.rollNumber])).toEqual([["Aarav", "6-A", 1]]);
    const teacherView = await run((tx) => listStudents(tx, S, sessionId, [sec["7-A"]], {}));
    expect(teacherView.rows.map((r) => r.firstName)).toEqual(["Bela"]);
    expect(await run((tx) => studentCounts(tx, S, sessionId, "all"))).toMatchObject({ active: 2, unplaced: 0 });
  });

  it("guardian phone numbers follow guardians.contact and the privacy setting", () => {
    const teacher = { schoolWide: () => false, can: (_k: string, t?: { sectionId?: string | null }) => t?.sectionId === "s1" };
    expect(contactVisibility(teacher, false)("s1")).toBe(true);
    expect(contactVisibility(teacher, false)("s2")).toBe(false);
    expect(contactVisibility(teacher, true)("s1")).toBe(false);
    expect(contactVisibility({ schoolWide: () => true, can: () => true }, true)("s2")).toBe(true);
  });
});

describe("guardians", () => {
  it("removing the primary guardian promotes the other one", async () => {
    const gs = await run((tx) => listGuardians(tx, S, aarav));
    await run((tx) => removeGuardian(tx, actor, gs.find((g) => g.relation === "father")!.linkId));
    const after = await run((tx) => listGuardians(tx, S, aarav));
    expect(after.map((g) => [g.relation, g.isPrimary])).toEqual([["mother", true]]);
    // ...and Bela still has her father
    expect((await run((tx) => listGuardians(tx, S, bela))).map((g) => g.relation)).toEqual(["father"]);
    // re-adding brings the same login back
    await run((tx) => linkGuardian(tx, actor, aarav, { relation: "father", name: "Rohit Mehta", mobile: m(10) }));
    expect(await run((tx) => listGuardians(tx, S, aarav))).toHaveLength(2);
  });

  it("changes a parent's mobile only with an OTP from the new number, and signs them out everywhere", async () => {
    const [anita] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(11))));
    await withSystem(async (tx) => {
      const [d] = await tx.insert(devices).values({ userId: anita.id, clientId: "vps-family" }).returning();
      const later = new Date(Date.now() + 86_400_000);
      await tx.insert(refreshTokens).values({ userId: anita.id, deviceId: d.id, clientId: "vps-family", surface: "family", familyId: d.id, tokenHash: "x", expiresAt: later, absoluteExpiresAt: later });
    });
    await expect(run((tx) => requestMobileChange(tx, actor, anita.id, m(10)))).rejects.toMatchObject({ code: "MOBILE_TAKEN" });
    const sent = await run((tx) => requestMobileChange(tx, actor, anita.id, m(14)));
    expect(sent.devCode).toMatch(/^\d{6}$/);
    await expect(run((tx) => changeUserMobile(tx, { ...actor, surface: "admin" }, anita.id, m(14), "000000"))).rejects.toMatchObject({ code: "OTP_INVALID" });
    const out = await run((tx) => changeUserMobile(tx, { ...actor, surface: "admin" }, anita.id, m(14), sent.devCode!));
    expect(out.signedOut).toBe(1);
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.id, anita.id)));
    expect(u.mobile).toBe(m(14));
    expect(u.mobileVerifiedAt).not.toBeNull();
  });

  it("refuses to change the login of someone who also uses another school, or who isn't at this school", async () => {
    const [rohit] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(10))));
    await withTenant({ schoolId: OTHER }, async (tx) => {
      const [kid] = await tx.select().from(students).where(eq(students.schoolId, OTHER));
      await tx.insert(guardianLinks).values({ schoolId: OTHER, studentId: kid.id, userId: rohit.id, relation: "father" });
    });
    await expect(run((tx) => requestMobileChange(tx, actor, rohit.id, m(15)))).rejects.toMatchObject({ code: "SHARED_ACCOUNT" });
    const [stranger] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(12))));
    await expect(run((tx) => requestMobileChange(tx, actor, stranger.id, m(15)))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("leaving", () => {
  it("a TC closes the class and keeps parents' read-only access for the leaver period", async () => {
    await run((tx) => markLeft(tx, actor, { studentId: bela, date: "2026-12-01", reason: "Family moved to Pune" }));
    const [s] = await run((tx) => tx.select().from(students).where(eq(students.id, bela)));
    expect(s.status).toBe("left");
    const links = await run((tx) => tx.select().from(guardianLinks).where(eq(guardianLinks.studentId, bela)));
    expect(links.every((l) => !l.active && l.accessUntil === "2027-12-01")).toBe(true);
    // Aarav's links (same father) are untouched
    const aLinks = await run((tx) => tx.select().from(guardianLinks).where(and(eq(guardianLinks.studentId, aarav), isNull(guardianLinks.closedAt))));
    expect(aLinks.every((l) => l.active)).toBe(true);
    await run((tx) => readmitStudent(tx, actor, bela));
    const back = await run((tx) => tx.select().from(guardianLinks).where(eq(guardianLinks.studentId, bela)));
    expect(back.every((l) => l.active && l.accessUntil === null)).toBe(true);
  });

  it("the StudentLeft event closes parent access however the student left", async () => {
    await run((tx) => withdrawStudent(tx, actor, { studentId: bela, date: "2026-12-05", reason: "TC issued" }));
    await drainOutbox();
    const links = await run((tx) => tx.select().from(guardianLinks).where(eq(guardianLinks.studentId, bela)));
    expect(links.every((l) => !l.active && l.accessUntil === "2027-12-05")).toBe(true);
  });
});

describe("staff", () => {
  let meena: string;
  it("adds a teacher with the Teacher role, and reuses an existing parent login", async () => {
    const res = await run((tx) => addStaff(tx, actor, { name: "Meena Verma", mobile: m(20), designation: "TGT", department: "Science" }));
    meena = res.staff.id;
    expect(res.reusedAccount).toBe(false);
    expect(res.staff.employeeNo).toBe("EMP002");
    const list = await run((tx) => listStaff(tx, S, sessionId, { q: "meena" }));
    expect(list[0].roles.map((r) => r.name)).toEqual(["Teacher"]);
    const parentToo = await run((tx) => addStaff(tx, actor, { name: "Rohit M", mobile: m(10), designation: "Office Staff" }));
    expect(parentToo.reusedAccount).toBe(true);
    await expect(run((tx) => addStaff(tx, actor, { name: "Meena Again", mobile: m(20), designation: "TGT" }))).rejects.toMatchObject({ code: "ALREADY_STAFF" });
  });

  it("only renames someone who has never signed in", async () => {
    const r = await run((tx) => updateStaff(tx, actor, meena, { name: "Meena K. Verma", designation: "PGT" }));
    expect(r.nameLocked).toBe(false);
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(20))));
    expect(u.name).toBe("Meena K. Verma");
  });

  it("deactivation removes this year's assignments, signs them out and drops every permission", async () => {
    await run((tx) => setTeacher(tx, actor, { sectionId: sec["6-B"], subjectId: null, staffId: meena }));
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(20))));
    await withSystem(async (tx) => {
      const [d] = await tx.insert(devices).values({ userId: u.id, clientId: "vps-teacher" }).returning();
      const later = new Date(Date.now() + 86_400_000);
      await tx.insert(refreshTokens).values({ userId: u.id, deviceId: d.id, clientId: "vps-teacher", surface: "teacher", schoolId: S, familyId: d.id, tokenHash: "x", expiresAt: later, absoluteExpiresAt: later });
    });
    await expect(run((tx) => setStaffStatus(tx, actor, meena, "inactive"))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const out = await run((tx) => setStaffStatus(tx, actor, meena, "inactive", "Resigned on 30 Nov"));
    expect(out).toEqual({ removedAssignments: 1, signedOut: 1 });
    expect(await run((tx) => tx.select().from(teacherAssignments).where(eq(teacherAssignments.staffId, meena)))).toHaveLength(0);
    const perms = await run((tx) => loadPermissionSet(tx, S, u.id, sessionId));
    expect(perms.grants.size).toBe(0);
    await run((tx) => setStaffStatus(tx, actor, meena, "active"));
    expect((await run((tx) => loadPermissionSet(tx, S, u.id, sessionId))).grants.size).toBeGreaterThan(0);
  });

  it("can't deactivate yourself or the last person who manages roles", async () => {
    const [me] = await run((tx) => tx.select().from(staff).where(and(eq(staff.schoolId, S), eq(staff.userId, actor.userId))));
    await expect(run((tx) => setStaffStatus(tx, actor, me.id, "inactive", "Testing"))).rejects.toMatchObject({ code: "SELF_DEACTIVATE" });
    const other = { ...actor, userId: (await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(20)))))[0].id };
    await expect(run((tx) => setStaffStatus(tx, other, me.id, "inactive", "Testing"))).rejects.toMatchObject({ code: "LAST_ROLE_MANAGER" });
  });
});

describe("parsing what schools actually type", () => {
  it("dates, genders, blood groups, classes and CSV", () => {
    expect(parseDate("21/08/2014")).toBe("2014-08-21");
    expect(parseDate("1-4-15")).toBe("2015-04-01");
    expect(parseDate("21 Aug 2014")).toBe("2014-08-21");
    expect(parseDate("2014-08-21")).toBe("2014-08-21");
    expect(parseDate("41872")).toBe("2014-08-21");
    expect(parseDate("31/02/2014")).toBeNull();
    expect(parseGender("Girl")).toBe("female");
    expect(parseGender("M")).toBe("male");
    expect(parseGender("xyz")).toBeUndefined();
    expect(parseBloodGroup("b +ve")).toBe("B+");
    expect(parseBloodGroup("AB negative")).toBe("AB-");
    expect(parseBloodGroup("B")).toBeUndefined();
    expect(["Class VI", "6th", "Std. 6", "6", "vi"].map(classKey)).toEqual(["6", "6", "6", "6", "6"]);
    expect(classKey("Nur")).toBe("nursery");
    expect(parseCsv('Name,Mobile\n"Sharma, Aarav",98765\r\n"Say ""hi""",1')).toEqual([
      ["Name", "Mobile"],
      ["Sharma, Aarav", "98765"],
      ['Say "hi"', "1"],
    ]);
  });

  it("accepts the headers schools use", () => {
    const { index, unknown } = mapHeaders(["Sr No", "Student Name", "Class", "Sec", "Father's Mobile", "D.O.B.", "Remarks"], STUDENT_FIELDS);
    expect(Object.keys(index).sort()).toEqual(["admissionNo", "className", "dateOfBirth", "fatherMobile", "fullName", "section"].sort());
    expect(unknown).toEqual(["Remarks"]);
  });
});

async function workbook(header: string[], rows: (string | number | Date)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(header);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("Excel import (acceptance)", () => {
  const header = ["Student Name", "Gender", "DOB", "Class", "Sec", "Roll No", "Father Name", "Father's Mobile", "Mother Name", "Mother Mobile"];
  const FIRST = ["Ira", "Kabir", "Myra", "Vihaan", "Anaya", "Reyansh", "Saanvi", "Arjun", "Kiara", "Advik"];

  function rows40() {
    const out: (string | number | Date)[][] = [];
    for (let i = 0; i < 40; i++) {
      const cls = i < 15 ? ["VI", "A"] : i < 30 ? ["6th", "b"] : ["Class 7", "A"];
      // 5 pairs of siblings share a father; one child is Aarav's sibling (existing parent)
      const family = i < 10 ? 400 + Math.floor(i / 2) : i === 10 ? 10 : 500 + i;
      const fatherMobile = m(family);
      out.push([
        `${FIRST[i % 10]} ${["Shah", "Rao", "Gupta", "Khan"][Math.floor(i / 10)]}`,
        i % 2 ? "Girl" : "Boy",
        i % 3 ? `${10 + (i % 18)}/0${1 + (i % 9)}/2014` : new Date(Date.UTC(2014, i % 12, 1 + (i % 27))),
        cls[0],
        cls[1],
        i < 15 ? i + 1 : "",
        `Father ${family}`,
        fatherMobile,
        i % 4 === 0 ? `Mother ${i}` : "",
        i % 4 === 0 ? m(600 + i) : "",
      ]);
    }
    return out;
  }

  it("previews 40 rows: every one ready, siblings found in the file and at the school", async () => {
    const sheet = await readSheet(await workbook(header, rows40()), "students.xlsx");
    const { index } = mapHeaders(sheet.headers, STUDENT_FIELDS);
    const checked = await run((tx) => checkStudentRows(tx, S, sessionId, toRawRows(sheet, index)));
    expect(checked.filter((r) => r.errors.length).map((r) => [r.line, r.errors])).toEqual([]);
    expect(checked.filter((r) => r.notes.some((n) => n.includes("in this file")))).toHaveLength(10);
    expect(checked.find((r) => r.line === 12)!.notes.join()).toContain("Aarav Mehta (6-A)");
    expect(checked.map((r) => r.parsed!.sectionLabel)).toEqual([...Array(15).fill("6-A"), ...Array(15).fill("6-B"), ...Array(10).fill("7-A")]);
  });

  it("marks every problem and suggests the fix", async () => {
    const bad = [
      ["", "Boy", "21/08/2014", "6", "A", "", "F", m(60), "", ""],
      ["Zed Q", "Boy", "31/02/2014", "6", "C", "", "F", "12345", "", ""],
      ["Yo Q", "Robot", "", "9", "A", "", "", "", "", ""],
      ["Xi Q", "Girl", "", "6A", "", "", "F", m(61), "M", m(61)],
    ];
    const sheet = await readSheet(await workbook(header, bad), "bad.xlsx");
    const { index } = mapHeaders(sheet.headers, STUDENT_FIELDS);
    const [a, b, c, d] = await run((tx) => checkStudentRows(tx, S, sessionId, toRawRows(sheet, index)));
    expect(a.errors.map((e) => e.field)).toEqual(["firstName"]);
    expect(b.errors.map((e) => e.field).sort()).toEqual(["dateOfBirth", "fatherMobile", "section"]);
    expect(b.errors.find((e) => e.field === "section")!.message).toContain("6-A, 6-B");
    expect(c.errors.map((e) => e.field).sort()).toEqual(["className", "gender"]);
    expect(c.warnings.map((w) => w.field)).toContain("fatherMobile");
    expect(d.parsed).toBeNull();
    expect(d.errors[0].message).toContain("Same mobile number");
  });

  it("imports 40 students with enrollments, parent accounts and shared sibling logins in one go", async () => {
    const before = await withSystem((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(users).where(like(users.mobile, `${PREFIX}%`)));
    const sheet = await readSheet(await workbook(header, rows40()), "students.xlsx");
    const { index } = mapHeaders(sheet.headers, STUDENT_FIELDS);
    const summary = await run((tx) => commitStudentRows(tx, actor, sessionId, toRawRows(sheet, index), { notifyParents: true, skipErrors: false }));
    // 5 sibling fathers + 1 existing father (Aarav's) + 29 other fathers = 35 fathers, plus 10 mothers
    expect(summary).toMatchObject({ imported: 40, skipped: 0, parentLogins: 45, parentsCreated: 44, sections: 3 });

    const after = await withSystem((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(users).where(like(users.mobile, `${PREFIX}%`)));
    expect(after[0].n - before[0].n).toBe(44);
    const placed = await run((tx) => tx.select().from(enrollments).where(and(eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active"), inArray(enrollments.sectionId, [sec["6-A"], sec["6-B"], sec["7-A"]]))));
    expect(placed).toHaveLength(40 + 1); // + Aarav in 6-A
    const sixA = placed.filter((e) => e.sectionId === sec["6-A"]).map((e) => e.rollNumber).sort((x, y) => x! - y!);
    expect(sixA).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));

    const [ira] = await run((tx) => tx.select().from(students).where(and(eq(students.schoolId, S), eq(students.firstName, "Ira"), eq(students.lastName, "Shah"))));
    expect((await run((tx) => siblingsOf(tx, S, ira.id))).map((s) => s.name)).toEqual(["Kabir Shah"]);
    const [aaravSib] = await run((tx) => tx.select().from(students).where(and(eq(students.schoolId, S), eq(students.firstName, "Ira"), eq(students.lastName, "Rao"))));
    expect((await run((tx) => siblingsOf(tx, S, aaravSib.id))).map((s) => s.name).sort()).toEqual(["Aarav Mehta", "Bela Mehta"]);

    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), inArray(auditLogs.action, ["student.imported", "student.admitted", "enrollment.created"]))));
    expect(logs.filter((l) => l.action === "student.imported")).toHaveLength(1);
    expect(logs.filter((l) => l.action === "enrollment.created")).toHaveLength(2); // Aarav + Bela only, not the 40
  });

  it("refuses to import the same file twice (admission numbers given) and skips rows only when asked", async () => {
    const header2 = ["Adm No", "First Name", "Class", "Section"];
    const rows = [
      ["IMP-1", "Tara", "7", "A"],
      ["IMP-1", "Tanu", "7", "A"],
    ];
    const sheet = await readSheet(await workbook(header2, rows), "x.xlsx");
    const { index } = mapHeaders(sheet.headers, STUDENT_FIELDS);
    const raw = toRawRows(sheet, index);
    await expect(run((tx) => commitStudentRows(tx, actor, sessionId, raw, { notifyParents: false, skipErrors: false }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const res = await run((tx) => commitStudentRows(tx, actor, sessionId, raw, { notifyParents: false, skipErrors: true }));
    expect(res).toMatchObject({ imported: 1, skipped: 1 });
    const again = await run((tx) => checkStudentRows(tx, S, sessionId, raw.slice(0, 1)));
    expect(again[0].errors[0].message).toContain("already belongs to Tara");
  });

  it("imports staff with roles; unknown roles are flagged", async () => {
    const sheet = await readSheet(
      await workbook(
        ["Name", "Mobile No", "Email ID", "Post", "Role"],
        [
          ["Sunil Yadav", m(700), "sunil@example.com", "PGT", ""],
          ["Kavya Nair", m(701), "", "", "Office staff"],
          ["Nobody", m(702), "", "", "Wizard"],
        ],
      ),
      "staff.xlsx",
    );
    const { index } = mapHeaders(sheet.headers, STAFF_FIELDS);
    const raw = toRawRows(sheet, index);
    const checked = await run((tx) => checkStaffRows(tx, S, raw));
    expect(checked.map((r) => r.errors.length)).toEqual([0, 0, 1]);
    const res = await run((tx) => commitStaffRows(tx, actor, raw, { notify: false, skipErrors: true }));
    expect(res).toMatchObject({ imported: 2, skipped: 1 });
    const list = await run((tx) => listStaff(tx, S, sessionId, { q: "kavya" }));
    expect(list[0]).toMatchObject({ designation: "Teacher", roles: [{ name: "Office staff" }] });
  });

  it("the downloadable template reads back with every column recognised", async () => {
    const buf = await run((tx) => studentTemplate(tx, S, sessionId));
    const sheet = await readSheet(buf, "template.xlsx");
    const { unknown, index } = mapHeaders(sheet.headers, STUDENT_FIELDS);
    expect(unknown).toEqual([]);
    expect(Object.keys(index)).toHaveLength(20);
    const checked = await run((tx) => checkStudentRows(tx, S, sessionId, toRawRows(sheet, index)));
    // the grey example row reads cleanly but is refused, so it can never become a real admission + SMS
    expect(checked[0].errors).toEqual([{ field: "firstName", message: expect.stringContaining("example row") }]);
    // …and its made-up numbers are refused on any other row too
    const reused = await run((tx) =>
      checkStudentRows(tx, S, sessionId, [{ line: 3, values: { firstName: "Real", className: "6", section: "A", motherMobile: "98765 43211" } }]),
    );
    expect(reused[0].errors).toEqual([{ field: "motherMobile", message: expect.stringContaining("example number") }]);
  });

  it("the staff template's example row is refused too", async () => {
    const buf = await run((tx) => staffTemplate(tx, S));
    const sheet = await readSheet(buf, "staff.xlsx");
    const { unknown, index } = mapHeaders(sheet.headers, STAFF_FIELDS);
    expect(unknown).toEqual([]);
    const checked = await run((tx) => checkStaffRows(tx, S, toRawRows(sheet, index)));
    expect(checked).toHaveLength(1);
    expect(checked[0].errors.map((e) => e.message).join()).toContain("example row");
  });
});
