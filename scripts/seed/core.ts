import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { appClients, schools } from "@/server/core/platform/schema";
import { platformStaff, users } from "@/server/core/identity/schema";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { academicSessions, classes, enrollments, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { createSchool, ensurePlans } from "@/server/core/platform/onboarding";
import { hashPassword } from "@/server/core/identity/crypto";
import { BLOOD, BOY_NAMES, CLASS_DEFS, FATHER_NAMES, GIRL_NAMES, MOTHER_NAMES, SUBJECT_COLORS, SURNAMES, rng, subjectsFor } from "./data";

export type SeededSchool = {
  id: string;
  code: string;
  currentSessionId: string;
  previousSessionId: string;
  sectionsByLabel: Map<string, { id: string; classOrder: number }>;
  staffByEmp: Map<string, { staffId: string; userId: string }>;
};

const rand = rng(20261208);
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
let mobileSeq = 9400000000;
const nextMobile = () => String(mobileSeq++ + Math.floor(rand() * 7) * 0);

export async function seedPlatform(tx: Tx) {
  await ensurePlans(tx);
  await tx
    .insert(appClients)
    .values([
      { id: "vps-platform", name: "VPS Platform console", type: "platform" },
      { id: "vps-admin", name: "VPS School admin panel", type: "admin" },
      { id: "vps-teacher", name: "VPS Teacher", type: "teacher", latestVersion: "1.2.0" },
      { id: "vps-family", name: "VPS (common parent app)", type: "family", latestVersion: "1.3.0" },
    ])
    .onConflictDoNothing();
  const pw = await hashPassword("Vps@12345");
  const team = [
    { name: "Arvind Rao", email: "admin@vps.in", mobile: "9000000000", role: "super_admin" as const },
    { name: "Fatima Sheikh", email: "onboarding@vps.in", mobile: "9000000001", role: "onboarding_manager" as const },
    { name: "Karan Bhatia", email: "support@vps.in", mobile: "9000000002", role: "support_agent" as const },
  ];
  for (const t of team) {
    const [u] = await tx.insert(users).values({ name: t.name, email: t.email, mobile: t.mobile, passwordHash: pw }).returning();
    await tx.insert(platformStaff).values({ userId: u.id, role: t.role });
  }
}

type StaffDef = { emp: string; name: string; mobile: string; email?: string; designation: string; role: "principal" | "school_admin" | "teacher" | "office_staff"; subjects?: string[] };

export async function seedSchool(
  tx: Tx,
  def: {
    name: string;
    shortName: string;
    code: string;
    board: string;
    city: string;
    state: string;
    brandColor: string;
    planKey: string;
    status: "active" | "onboarding";
    classOrders: number[];
    sectionsPerClass: (order: number) => string[];
    studentsPerSection: [number, number];
    staff: StaffDef[];
    admissionPrefix: string;
  },
): Promise<SeededSchool> {
  const { school, roleIds } = await createSchool(tx, {
    name: def.name,
    shortName: def.shortName,
    code: def.code,
    board: def.board,
    city: def.city,
    state: def.state,
    addressLine: "12, Station Road",
    pincode: "226001",
    phone: "0522-4000000",
    email: `office@${def.code.toLowerCase()}.edu.in`,
    brandColor: def.brandColor,
    planKey: def.planKey,
  });
  await tx.update(schools).set({ status: def.status, goLiveAt: def.status === "active" ? new Date("2026-04-01") : null }).where(eq(schools.id, school.id));
  // Everything below is school-owned: switch this transaction to the school's scope.

  const schoolId = school.id;
  const [prev] = await tx.insert(academicSessions).values({ schoolId, name: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31", status: "closed" }).returning();
  const [curr] = await tx.insert(academicSessions).values({ schoolId, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", status: "current" }).returning();

  // Staff
  const pw = await hashPassword("Demo@123");
  const staffByEmp = new Map<string, { staffId: string; userId: string }>();
  for (const s of def.staff) {
    let [u] = await tx.select().from(users).where(eq(users.mobile, s.mobile));
    if (!u) [u] = await tx.insert(users).values({ name: s.name, mobile: s.mobile, email: s.email ?? null, passwordHash: pw }).returning();
    const [m] = await tx
      .insert(staff)
      .values({
        schoolId,
        userId: u.id,
        employeeNo: s.emp,
        designation: s.designation,
        qualifications: s.role === "teacher" ? pick(["M.Sc, B.Ed", "M.A, B.Ed", "B.Sc, B.Ed", "M.Com, B.Ed", "MCA"]) : "M.A, M.Ed",
        joiningDate: `20${10 + Math.floor(rand() * 14)}-0${1 + Math.floor(rand() * 8)}-15`,
        gender: /a$|i$/.test(s.name.split(" ")[0]) ? "female" : "male",
      })
      .returning();
    await tx.insert(userRoles).values({ schoolId, userId: u.id, roleId: roleIds[s.role] });
    staffByEmp.set(s.emp, { staffId: m.id, userId: u.id });
  }
  const teachers = def.staff.filter((s) => s.role === "teacher");

  // Classes, sections, subjects (both sessions)
  const sectionsByLabel = new Map<string, { id: string; classOrder: number }>();
  const prevSections = new Map<string, string>();
  const classRows = [];
  for (const order of def.classOrders) {
    const cd = CLASS_DEFS.find((c) => c.order === order)!;
    const [c] = await tx.insert(classes).values({ schoolId, name: cd.name, shortName: cd.short, displayOrder: cd.order, wing: cd.wing }).returning();
    classRows.push({ ...c, order });
    for (const [sessionId, isCurrent] of [[prev.id, false], [curr.id, true]] as const) {
      const subjRows = await tx
        .insert(subjects)
        .values(subjectsFor(order).map((n, i) => ({ schoolId, sessionId, classId: c.id, name: n, code: n.slice(0, 3).toUpperCase(), color: SUBJECT_COLORS[n] ?? "#6366f1", displayOrder: i })))
        .returning();
      for (const secName of def.sectionsPerClass(order)) {
        const [sec] = await tx.insert(sections).values({ schoolId, sessionId, classId: c.id, name: secName, room: `${100 + order * 2 + secName.charCodeAt(0) - 64}`, capacity: 40 }).returning();
        if (isCurrent) sectionsByLabel.set(`${cd.short}-${secName}`, { id: sec.id, classOrder: order });
        else prevSections.set(`${order}-${secName}`, sec.id);
        // Assignments: class teacher + subject teachers (balanced by subject specialisation)
        const ct = teachers[(order * 3 + secName.charCodeAt(0)) % teachers.length];
        await tx.insert(teacherAssignments).values({ schoolId, sessionId, staffId: staffByEmp.get(ct.emp)!.staffId, sectionId: sec.id, subjectId: null });
        for (const subj of subjRows) {
          const specialists = teachers.filter((t) => t.subjects?.includes(subj.name));
          const pool = specialists.length ? specialists : teachers;
          const t = pool[(order + secName.charCodeAt(0) + subj.displayOrder) % pool.length];
          await tx.insert(teacherAssignments).values({ schoolId, sessionId, staffId: staffByEmp.get(t.emp)!.staffId, sectionId: sec.id, subjectId: subj.id });
        }
      }
    }
  }

  // Students with guardians; ~12% share parents with a sibling
  let admSeq = 1;
  const families: { father: string; mother: string; surname: string; fatherMobile: string; motherMobile: string }[] = [];
  for (const [label, sec] of sectionsByLabel) {
    const [lo, hi] = def.studentsPerSection;
    const n = lo + Math.floor(rand() * (hi - lo + 1));
    const rows: (typeof students.$inferInsert)[] = [];
    const fam: (typeof families)[number][] = [];
    for (let i = 0; i < n; i++) {
      const boy = rand() < 0.52;
      const sibling = families.length > 10 && rand() < 0.12 ? pick(families) : null;
      const surname = sibling?.surname ?? pick(SURNAMES);
      const f = sibling ?? {
        father: `${pick(FATHER_NAMES)} ${surname}`,
        mother: `${pick(MOTHER_NAMES)} ${surname}`,
        surname,
        fatherMobile: nextMobile(),
        motherMobile: nextMobile(),
      };
      if (!sibling) families.push(f);
      fam.push(f);
      const age = Math.max(3, sec.classOrder + 2);
      rows.push({
        schoolId,
        admissionNo: `${def.admissionPrefix}${String(2026 - age + 3).slice(2)}${String(admSeq++).padStart(4, "0")}`,
        firstName: boy ? pick(BOY_NAMES) : pick(GIRL_NAMES),
        lastName: surname,
        gender: boy ? "male" : "female",
        dateOfBirth: `${2026 - age}-${String(1 + Math.floor(rand() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rand() * 28)).padStart(2, "0")}`,
        bloodGroup: pick(BLOOD),
        addressLine: `${1 + Math.floor(rand() * 200)}, ${pick(["Gomti Nagar", "Indira Nagar", "Aliganj", "Hazratganj", "Vikas Nagar", "Mahanagar"])}`,
        city: def.city,
        state: def.state,
        admissionDate: `${2026 - Math.max(0, sec.classOrder - 3)}-04-0${1 + Math.floor(rand() * 9)}`,
      });
    }
    const inserted = await tx.insert(students).values(rows).returning();
    inserted.sort((a, b) => a.firstName.localeCompare(b.firstName));
    await tx.insert(enrollments).values(inserted.map((s, idx) => ({ schoolId, sessionId: curr.id, studentId: s.id, sectionId: sec.id, rollNumber: idx + 1, fromDate: "2026-04-01" })));
    // Last year's enrollment in the previous class (history for the session picker)
    const prevSec = prevSections.get(`${sec.classOrder - 1}-${label.split("-")[1]}`) ?? prevSections.get(`${sec.classOrder - 1}-A`);
    if (prevSec) {
      await tx.insert(enrollments).values(inserted.map((s, idx) => ({ schoolId, sessionId: prev.id, studentId: s.id, sectionId: prevSec, rollNumber: idx + 1, fromDate: "2025-04-01", toDate: "2026-03-31", status: "promoted" as const })));
    }
    // Guardians
    for (const s of inserted) {
      const f = fam[rows.findIndex((r) => r.admissionNo === s.admissionNo)];
      await linkGuardian(tx, schoolId, s.id, f.father, f.fatherMobile, "father", true);
      await linkGuardian(tx, schoolId, s.id, f.mother, f.motherMobile, "mother", false);
    }
  }
  return { id: schoolId, code: def.code, currentSessionId: curr.id, previousSessionId: prev.id, sectionsByLabel, staffByEmp };
}

export async function linkGuardian(tx: Tx, schoolId: string, studentId: string, name: string, mobile: string, relation: "father" | "mother" | "guardian", isPrimary: boolean) {
  let [u] = await tx.select().from(users).where(eq(users.mobile, mobile));
  if (!u) [u] = await tx.insert(users).values({ name, mobile }).returning();
  await tx.insert(guardianLinks).values({ schoolId, studentId, userId: u.id, relation, isPrimary, guardianName: name }).onConflictDoNothing();
  return u;
}

/** Demo family with children in two schools (the common app shows both). */
export async function seedDemoFamily(tx: Tx, a: SeededSchool, b: SeededSchool) {
  const add = async (school: SeededSchool, label: string, first: string, last: string, gender: "male" | "female", dob: string, adm: string) => {
    const sec = school.sectionsByLabel.get(label)!;
    const [s] = await tx.insert(students).values({ schoolId: school.id, admissionNo: adm, firstName: first, lastName: last, gender, dateOfBirth: dob, bloodGroup: "B+", city: "Lucknow", admissionDate: "2021-04-05" }).returning();
    const roll = 99;
    await tx.insert(enrollments).values({ schoolId: school.id, sessionId: school.currentSessionId, studentId: s.id, sectionId: sec.id, rollNumber: roll, fromDate: "2026-04-01" });
    return s;
  };
  const aarav = await add(a, "7-B", "Aarav", "Gupta", "male", "2014-06-12", "SA140901");
  const diya = await add(a, "3-A", "Diya", "Gupta", "female", "2018-02-03", "SA180902");
  for (const s of [aarav, diya]) {
    await linkGuardian(tx, a.id, s.id, "Anita Gupta", "9200000001", "mother", true);
    await linkGuardian(tx, a.id, s.id, "Rajesh Gupta", "9200000003", "father", false);
  }
  const kabir = await add(b, "5-A", "Kabir", "Gupta", "male", "2016-09-21", "GV160903");
  await linkGuardian(tx, b.id, kabir.id, "Anita Gupta", "9200000001", "mother", true);

  const ishaan = await add(a, "7-B", "Ishaan", "Verma", "male", "2014-11-02", "SA140904");
  await linkGuardian(tx, a.id, ishaan.id, "Sunita Verma", "9200000002", "mother", true);

  // Fix roll numbers in 7-B alphabetically
  const sec = a.sectionsByLabel.get("7-B")!;
  const rows = await tx
    .select({ id: enrollments.id, first: students.firstName })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.sectionId, sec.id), eq(enrollments.status, "active")));
  rows.sort((x, y) => x.first.localeCompare(y.first));
  for (let i = 0; i < rows.length; i++) await tx.update(enrollments).set({ rollNumber: i + 1 }).where(eq(enrollments.id, rows[i].id));
  return { aarav, diya, kabir, ishaan };
}
