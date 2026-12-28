import { randomUUID } from "node:crypto";
import {
  MODULE_KEYS,
  STANDARD_BELLS,
  audienceLabel,
  dayOfWeek,
  excerpt,
  paceOf,
  sectionLabel,
  toMinutes,
  type BellRowInput,
  type ModuleKey,
  type NoticeAudience,
  type NoticeTag,
  type PaceStatus,
  type SystemRoleKey,
} from "@erp/contracts";
import { Client } from "pg";
import { createDb } from "../src/client";
import { DEV_SECRETS_KEY, encryptSecret, hashPassword } from "../src/crypto";
import { ensureCurrentSession } from "../src/academics";
import { ensureDefaultRoles } from "../src/roles";
import { seedExams } from "./seed-exams";
import { seedFees } from "./seed-fees";
import { seedRequests } from "./seed-requests";
import { seedTests } from "./seed-tests";
import { seedCalendar } from "./seed-calendar";
import { seedCover } from "./seed-cover";
import { seedLink } from "./seed-link";
import { seedPeriods } from "./seed-periods";
import { seedLeavers } from "./seed-leavers";
import { seedTeacherParent } from "./seed-teacher-parent";
import { ownerUrl } from "./urls";

/**
 * Demo data, safe to run again (rows are matched by code). Runs as the owner
 * role; school rows are written with the school set in the transaction, as
 * row-level security applies to the owner too.
 */
const PLANS: { code: string; name: string; description: string; limits: Record<string, number>; modules: ModuleKey[] }[] = [
  {
    code: "starter",
    name: "Starter",
    description: "People, classes, attendance, homework and notices.",
    limits: { students: 500, smsPerMonth: 1000 },
    modules: ["people", "academics", "attendance", "homework", "notices", "requests"],
  },
  {
    code: "standard",
    name: "Standard",
    description: "Starter, plus timetable, syllabus pacing, exams, report cards and fees.",
    limits: { students: 1500, smsPerMonth: 5000 },
    modules: ["people", "academics", "attendance", "timetable", "syllabus", "homework", "notices", "requests", "exams", "report_cards", "fees"],
  },
  {
    code: "premium",
    name: "Premium",
    description: "Everything, including the exam paper engine and fee recovery.",
    limits: { students: 5000, smsPerMonth: 20000 },
    modules: MODULE_KEYS,
  },
];

const SCHOOLS = [
  {
    code: "STANTHONY",
    slug: "stanthony",
    name: "St. Anthony's Public School",
    board: "CBSE",
    plan: "premium",
    status: "active",
    brand: { color: "#1d4ed8", appName: "St. Anthony's" },
    address: { line1: "Civil Lines", city: "Jaipur", state: "Rajasthan", pincode: "302006" },
    // the demo signs in with a password alone here; Green Valley shows the code after it
    signInCode: false,
  },
  {
    code: "GREENVALLEY",
    slug: "greenvalley",
    name: "Green Valley School",
    board: "RBSE",
    plan: "standard",
    status: "trial",
    brand: { color: "#15803d", appName: "Green Valley" },
    address: { line1: "Malviya Nagar", city: "Jaipur", state: "Rajasthan", pincode: "302017" },
    signInCode: true,
  },
];

/**
 * Demo people, one per default role, for trying every sign-in. Development
 * only: the seed refuses to run with NODE_ENV=production. A test copy on the
 * internet (infra/render) forces it with its own SEED_PASSWORD and SEED_TOTP,
 * because the passwords here are public.
 */
export const DEMO_PASSWORD = process.env.SEED_PASSWORD || "School@123";
const STUDENT_PASSWORD = process.env.SEED_PASSWORD || "Student@123";
type DemoPerson = { name: string; email?: string; phone?: string; password?: string; roles: { school: string; role: SystemRoleKey }[]; admissionNo?: string };
const PEOPLE: DemoPerson[] = [
  { name: "Anita Sharma", email: "admin@stanthony.test", phone: "+919810000001", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "school_admin" }] },
  { name: "Dr. Rajesh Mehta", email: "principal@stanthony.test", phone: "+919810000002", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "principal" }] },
  // works the accounts desk at both schools: the school picker and switcher
  {
    name: "Pooja Jain",
    email: "accounts@stanthony.test",
    phone: "+919810000003",
    password: DEMO_PASSWORD,
    roles: [
      { school: "STANTHONY", role: "accountant" },
      { school: "GREENVALLEY", role: "accountant" },
    ],
  },
  { name: "Vikram Singh", email: "office@stanthony.test", phone: "+919810000004", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "front_office" }] },
  { name: "Sunita Verma", phone: "+919810000005", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  // the middle school's other subject teachers, for a timetable where no one is in two places at once
  { name: "Meenakshi Iyer", phone: "+919810000021", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  { name: "Harish Chandra", phone: "+919810000022", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  { name: "Farah Siddiqui", phone: "+919810000023", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  { name: "Mohan Lal Sharma", phone: "+919810000024", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  { name: "Neha Kapoor", phone: "+919810000025", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  { name: "Arjun Rathore", phone: "+919810000026", password: DEMO_PASSWORD, roles: [{ school: "STANTHONY", role: "teacher" }] },
  // a parent with one child in each school: two memberships, picks the school after signing in
  {
    name: "Ramesh Gupta",
    phone: "+919810000006",
    roles: [
      { school: "STANTHONY", role: "parent" },
      { school: "GREENVALLEY", role: "parent" },
    ],
  },
  { name: "Aarav Gupta", password: STUDENT_PASSWORD, admissionNo: "SA-2026-001", roles: [{ school: "STANTHONY", role: "student" }] },
  { name: "Meera Joshi", email: "admin@greenvalley.test", phone: "+919810000011", password: DEMO_PASSWORD, roles: [{ school: "GREENVALLEY", role: "school_admin" }] },
  { name: "Kavita Rao", phone: "+919810000012", password: DEMO_PASSWORD, roles: [{ school: "GREENVALLEY", role: "teacher" }] },
];

/** The console's demo super admin; the code comes from any authenticator app with this key. */
export const DEMO_PLATFORM = { email: "platform@erp.test", name: "Platform Admin", password: process.env.SEED_PASSWORD || "Platform@123", totp: process.env.SEED_TOTP || "JBSWY3DPEHPK3PXP" };

async function seedPeople() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const schools = await db.platform((tx) => tx.school.findMany({ where: { code: { in: SCHOOLS.map((s) => s.code) } }, select: { id: true, code: true } }));
    const schoolId = new Map(schools.map((s) => [s.code, s.id]));
    const roleIds = new Map<string, Record<SystemRoleKey, string>>();
    for (const s of schools) roleIds.set(s.code, await db.school(s.id, (tx) => ensureDefaultRoles(tx, s.id)));

    for (const p of PEOPLE) {
      const passwordHash = p.password ? await hashPassword(p.password) : null;
      const where = p.email ? { email: p.email } : p.phone ? { phone: p.phone } : null;
      const user = await db.platform(async (tx) => {
        const found = where
          ? await tx.user.findUnique({ where })
          : p.admissionNo
            ? await tx.user.findFirst({ where: { name: p.name, email: null, phone: null } })
            : null;
        const data = { name: p.name, email: p.email ?? null, phone: p.phone ?? null, passwordHash, active: true };
        return found ? tx.user.update({ where: { id: found.id }, data }) : tx.user.create({ data });
      });
      for (const r of p.roles) {
        const sid = schoolId.get(r.school)!;
        const roleId = roleIds.get(r.school)![r.role];
        await db.school(sid, async (tx) => {
          await tx.membership.upsert({
            where: { schoolId_userId_roleId: { schoolId: sid, userId: user.id, roleId } },
            create: { schoolId: sid, userId: user.id, roleId },
            update: { status: "active" },
          });
          if (p.admissionNo) {
            await tx.studentLogin.upsert({
              where: { schoolId_admissionNo: { schoolId: sid, admissionNo: p.admissionNo } },
              create: { schoolId: sid, userId: user.id, admissionNo: p.admissionNo },
              update: { userId: user.id },
            });
          }
        });
      }
    }

    const secretsKey = process.env.SECRETS_KEY || DEV_SECRETS_KEY;
    const platformHash = await hashPassword(DEMO_PLATFORM.password);
    await db.platform((tx) =>
      tx.platformUser.upsert({
        where: { email: DEMO_PLATFORM.email },
        create: { email: DEMO_PLATFORM.email, name: DEMO_PLATFORM.name, passwordHash: platformHash, totpSecret: encryptSecret(DEMO_PLATFORM.totp, secretsKey), role: "super_admin" },
        update: { passwordHash: platformHash, totpSecret: encryptSecret(DEMO_PLATFORM.totp, secretsKey), active: true },
      }),
    );
    if (process.env.SEED_PASSWORD) {
      console.log(`Seeded ${PEOPLE.length} demo people and the console's ${DEMO_PLATFORM.email}, with SEED_PASSWORD as every password`);
    } else {
      console.log(`Seeded ${PEOPLE.length} demo people (password ${DEMO_PASSWORD}; student Aarav: SA-2026-001 / ${STUDENT_PASSWORD}; parent +91 98100 00006 signs in with an SMS code)`);
      console.log(`Console: ${DEMO_PLATFORM.email} / ${DEMO_PLATFORM.password}, authenticator key ${DEMO_PLATFORM.totp}`);
    }
  } finally {
    await db.disconnect();
  }
}

/**
 * Demo classes, sections and subjects for the current year, and the demo
 * teachers' classes. A school that already has classes this year is left as
 * it is, so a re-run never undoes changes made in the admin panel.
 */
const EARLY = ["English", "Hindi", "Mathematics", "Art", "Music"];
const PRIMARY = ["English", "Hindi", "Mathematics", "Environmental Studies", "Computer Science", "General Knowledge", "Art", "Physical Education"];
const MIDDLE = ["English", "Hindi", "Mathematics", "Science", "Social Science", "Sanskrit", "Computer Science", "Art", "Physical Education"];
const ACADEMICS: Record<string, { classes: { name: string; sections: string[]; subjects: string[] }[]; teachers: { phone: string; classTeacherOf?: string; subjects?: [string, string][] }[] }> = {
  STANTHONY: {
    classes: [
      ...["Nursery", "LKG", "UKG"].map((name) => ({ name, sections: ["A", "B"], subjects: EARLY })),
      ...[1, 2, 3, 4, 5].map((n) => ({ name: `Class ${n}`, sections: ["A", "B"], subjects: PRIMARY })),
      ...[6, 7, 8, 9, 10].map((n) => ({ name: `Class ${n}`, sections: n <= 8 ? ["A", "B", "C"] : ["A", "B"], subjects: MIDDLE })),
    ],
    // Sunita Verma: class teacher of 6 A, and teaches mathematics in three sections
    teachers: [{ phone: "+919810000005", classTeacherOf: "Class 6/A", subjects: [["Class 6/A", "Mathematics"], ["Class 6/B", "Mathematics"], ["Class 7/A", "Mathematics"]] }],
  },
  GREENVALLEY: {
    classes: [1, 2, 3, 4, 5].map((n) => ({ name: `Class ${n}`, sections: ["A"], subjects: PRIMARY })),
    teachers: [{ phone: "+919810000012", classTeacherOf: "Class 3/A", subjects: [["Class 3/A", "English"], ["Class 4/A", "English"]] }],
  },
};

async function seedAcademics() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const schools = await db.platform((tx) => tx.school.findMany({ where: { code: { in: Object.keys(ACADEMICS) } }, select: { id: true, code: true } }));
    for (const school of schools) {
      const plan = ACADEMICS[school.code]!;
      const schoolId = school.id;
      const made = await db.school(schoolId, async (tx) => {
        const year = await ensureCurrentSession(tx, schoolId);
        if (await tx.schoolClass.count({ where: { schoolId, sessionId: year.id } })) return null;
        const subjectId = new Map<string, string>();
        for (const name of new Set(plan.classes.flatMap((k) => k.subjects))) {
          const found = await tx.subject.findFirst({ where: { schoolId, name } });
          const kind = /^(Art|Music|Physical Education|General Knowledge)$/.test(name) ? "co_scholastic" : "scholastic";
          subjectId.set(name, (found ?? (await tx.subject.create({ data: { schoolId, name, kind } }))).id);
        }
        const sectionId = new Map<string, string>();
        for (const [i, k] of plan.classes.entries()) {
          const c = await tx.schoolClass.create({ data: { schoolId, sessionId: year.id, name: k.name, position: i + 1 } });
          for (const name of k.sections) sectionId.set(`${k.name}/${name}`, (await tx.section.create({ data: { schoolId, classId: c.id, name } })).id);
          await tx.classSubject.createMany({ data: k.subjects.map((s) => ({ schoolId, classId: c.id, subjectId: subjectId.get(s)! })) });
        }
        for (const t of plan.teachers) {
          const m = await tx.membership.findFirst({ where: { schoolId, user: { phone: t.phone }, role: { key: "teacher" } } });
          if (!m) continue;
          if (t.classTeacherOf) await tx.teacherAssignment.create({ data: { schoolId, sectionId: sectionId.get(t.classTeacherOf)!, membershipId: m.id, kind: "class_teacher" } });
          for (const [section, subject] of t.subjects ?? [])
            await tx.teacherAssignment.create({ data: { schoolId, sectionId: sectionId.get(section)!, membershipId: m.id, kind: "subject_teacher", subjectId: subjectId.get(subject)! } });
        }
        return { year: year.name, classes: plan.classes.length, sections: sectionId.size };
      });
      console.log(made ? `${school.code}: ${made.classes} classes, ${made.sections} sections in ${made.year}` : `${school.code}: classes already set up, left as they are`);
    }
  } finally {
    await db.disconnect();
  }
}

/**
 * Demo students with their parents, and staff profiles. Aarav Gupta (who can
 * sign in with SA-2026-001) is in 6 A with Ramesh Gupta as his father, and
 * Ramesh's daughter is at Green Valley. A school that already has students is
 * left as it is.
 */
const FIRST = {
  male: ["Aditya", "Arjun", "Vihaan", "Kabir", "Reyansh", "Ishaan", "Dhruv", "Krish", "Yash", "Rohan", "Kunal", "Siddharth"],
  female: ["Ananya", "Diya", "Saanvi", "Ira", "Myra", "Kavya", "Anika", "Riya", "Navya", "Tara", "Meher", "Pari"],
};
const SURNAMES = ["Sharma", "Agarwal", "Jain", "Mathur", "Saxena", "Khandelwal", "Rathore", "Choudhary", "Bansal", "Meena", "Goyal", "Shekhawat"];
const FATHERS = ["Rajesh", "Sunil", "Manoj", "Anil", "Deepak", "Sanjay", "Vinod", "Ashok", "Mukesh", "Naveen", "Pankaj", "Rakesh"];
const MOTHERS = ["Sunita", "Rekha", "Neelam", "Pooja", "Kiran", "Seema", "Anjali", "Priya", "Meena", "Ritu", "Shalini", "Asha"];
const STAFF_PROFILES: Record<string, { phone?: string; email?: string; employeeNo: string; designation: string; department?: string; joinedOn: string }[]> = {
  STANTHONY: [
    { email: "admin@stanthony.test", employeeNo: "SA-E001", designation: "Administrator", department: "Office", joinedOn: "2015-06-01" },
    { email: "principal@stanthony.test", employeeNo: "SA-E002", designation: "Principal", joinedOn: "2012-04-01" },
    { email: "accounts@stanthony.test", employeeNo: "SA-E003", designation: "Accountant", department: "Accounts", joinedOn: "2018-07-02" },
    { email: "office@stanthony.test", employeeNo: "SA-E004", designation: "Front office executive", department: "Office", joinedOn: "2020-01-06" },
    { phone: "+919810000005", employeeNo: "SA-E005", designation: "TGT Mathematics", department: "Mathematics", joinedOn: "2016-07-01" },
    { phone: "+919810000021", employeeNo: "SA-E006", designation: "TGT English", department: "English", joinedOn: "2014-07-01" },
    { phone: "+919810000022", employeeNo: "SA-E007", designation: "TGT Social Science", department: "Social Science", joinedOn: "2017-04-03" },
    { phone: "+919810000023", employeeNo: "SA-E008", designation: "TGT Science", department: "Science", joinedOn: "2019-07-01" },
    { phone: "+919810000024", employeeNo: "SA-E009", designation: "TGT Hindi and Sanskrit", department: "Languages", joinedOn: "2011-07-01" },
    { phone: "+919810000025", employeeNo: "SA-E010", designation: "Computer and art teacher", department: "Computers", joinedOn: "2021-06-14" },
    { phone: "+919810000026", employeeNo: "SA-E011", designation: "Physical education teacher", department: "Sports", joinedOn: "2018-04-02" },
  ],
  GREENVALLEY: [
    { email: "admin@greenvalley.test", employeeNo: "GV-E01", designation: "Administrator", department: "Office", joinedOn: "2019-04-01" },
    { email: "accounts@stanthony.test", employeeNo: "GV-E02", designation: "Accountant (part time)", department: "Accounts", joinedOn: "2021-04-01" },
    { phone: "+919810000012", employeeNo: "GV-E03", designation: "PRT English", department: "English", joinedOn: "2017-07-01" },
  ],
};
const STUDENTS: Record<string, { sections: [string, number][]; prefix: string; demo: { name: string; gender: "male" | "female"; admissionNo: string; section: string }[] }> = {
  STANTHONY: {
    sections: [["Class 6/A", 12], ["Class 6/B", 10], ["Class 7/A", 10], ["Class 5/A", 6], ["Class 10/A", 6]],
    prefix: "SA-2026",
    demo: [{ name: "Aarav Gupta", gender: "male", admissionNo: "SA-2026-001", section: "Class 6/A" }],
  },
  GREENVALLEY: {
    sections: [["Class 3/A", 8], ["Class 4/A", 6]],
    prefix: "GV-2026",
    demo: [{ name: "Anaya Gupta", gender: "female", admissionNo: "GV-2026-001", section: "Class 3/A" }],
  },
};
const RAMESH = "+919810000006";

async function seedStudents() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const schools = await db.platform((tx) => tx.school.findMany({ where: { code: { in: Object.keys(STUDENTS) } }, select: { id: true, code: true } }));
    let k = 0;
    for (const school of schools) {
      const plan = STUDENTS[school.code]!;
      const schoolId = school.id;
      const made = await db.school(schoolId, async (tx) => {
        for (const p of STAFF_PROFILES[school.code] ?? []) {
          const user = await tx.user.findFirst({ where: p.email ? { email: p.email } : { phone: p.phone } });
          const m = user && (await tx.membership.findFirst({ where: { schoolId, userId: user.id, role: { audience: "staff" } } }));
          if (!m) continue;
          const data = { employeeNo: p.employeeNo, designation: p.designation, department: p.department ?? null, joinedOn: new Date(`${p.joinedOn}T00:00:00Z`) };
          await tx.staffProfile.upsert({ where: { schoolId_membershipId: { schoolId, membershipId: m.id } }, create: { schoolId, membershipId: m.id, ...data }, update: data });
        }
        if (await tx.student.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const parentRole = await tx.role.findFirstOrThrow({ where: { schoolId, key: "parent" } });
        const sectionId = async (label: string) => {
          const [cls, sec] = label.split("/");
          const s = await tx.section.findFirst({ where: { schoolId, name: sec, class: { name: cls, sessionId: year.id } } });
          return s?.id ?? null;
        };
        const roll = new Map<string, number>();
        const enrol = async (studentId: string, label: string) => {
          const id = await sectionId(label);
          if (!id) return;
          const r = (roll.get(id) ?? 0) + 1;
          roll.set(id, r);
          await tx.enrolment.create({ data: { schoolId, studentId, sessionId: year.id, sectionId: id, rollNo: r } });
        };
        const guardian = async (studentId: string, name: string, phone: string, relation: "father" | "mother", primary: boolean) => {
          const user = (await tx.user.findUnique({ where: { phone } })) ?? (await tx.user.create({ data: { name, phone } }));
          await tx.studentGuardian.create({ data: { schoolId, studentId, userId: user.id, relation, primary } });
          await tx.membership.upsert({
            where: { schoolId_userId_roleId: { schoolId, userId: user.id, roleId: parentRole.id } },
            create: { schoolId, userId: user.id, roleId: parentRole.id },
            update: { status: "active" },
          });
        };
        let count = 0;
        for (const d of plan.demo) {
          const s = await tx.student.create({
            data: { schoolId, admissionNo: d.admissionNo, name: d.name, gender: d.gender, dateOfBirth: new Date("2014-08-15T00:00:00Z"), admissionDate: new Date("2020-04-01T00:00:00Z"), bloodGroup: "B+", address: "C-14, Civil Lines, Jaipur" },
          });
          await enrol(s.id, d.section);
          await guardian(s.id, "Ramesh Gupta", RAMESH, "father", true);
          count++;
        }
        let no = plan.demo.length;
        for (const [label, size] of plan.sections) {
          for (let i = 0; i < size; i++, k++) {
            const gender = k % 2 ? "female" : "male";
            const surname = SURNAMES[(k * 7) % SURNAMES.length]!;
            const name = `${FIRST[gender][(k * 5) % 12]!} ${surname}`;
            const cls = Number(label.match(/\d+/)?.[0] ?? 6);
            const s = await tx.student.create({
              data: {
                schoolId,
                admissionNo: `${plan.prefix}-${String(++no).padStart(3, "0")}`,
                name,
                gender,
                dateOfBirth: new Date(Date.UTC(2026 - 6 - cls, k % 12, 1 + (k % 27))),
                admissionDate: new Date(Date.UTC(2026 - (k % 5), 3, 1)),
                category: ["General", "OBC", "General", "SC", "General", "EWS"][k % 6]!,
                address: `${10 + k}, ${["Malviya Nagar", "Vaishali Nagar", "Mansarovar", "C-Scheme", "Raja Park"][k % 5]}, Jaipur`,
              },
            });
            await enrol(s.id, label);
            const digits = String(2000 + k).padStart(4, "0");
            await guardian(s.id, `${FATHERS[k % 12]!} ${surname}`, `+9198290${digits}1`, "father", true);
            if (k % 3 === 0) await guardian(s.id, `${MOTHERS[k % 12]!} ${surname}`, `+9198290${digits}2`, "mother", false);
            count++;
          }
        }
        return count;
      });
      console.log(made === null ? `${school.code}: students already there, left as they are` : `${school.code}: ${made} students with their parents`);
    }
  } finally {
    await db.disconnect();
  }
}

/* ------------------------------------------------------------ notices */

const HOUR = 3_600_000;
const IST_MS = 330 * 60_000;

type Recipient = { userId: string; as: "parent" | "student" | "staff"; about: string[]; sectionId: string | null };
type DemoNotice = {
  title: string;
  body: string;
  tag: NoticeTag;
  needsAck?: boolean;
  audience: NoticeAudience;
  where?: { classes?: string[]; sections?: string[] };
  by: "admin" | "principal" | "teacher";
  /** sent this many hours ago; "scheduled" goes out the day after tomorrow at 10 am; "draft" not yet */
  when: number | "scheduled" | "draft";
  /** of every ten people, how many have read it, and acknowledged it */
  read?: number;
  ack?: number;
  /** the demo parent (Ramesh) has read it; otherwise it waits for him, unread */
  rameshRead?: boolean;
};

const NOTICES: DemoNotice[] = [
  {
    title: "Winter timings from Monday",
    body: "Dear parents,\n\nFrom Monday, 21 December, school runs from 8:30 am to 2:30 pm because of the cold mornings. Buses leave 30 minutes later than now.\n\nChildren may wear the school sweater and a plain navy cap.",
    tag: "general",
    audience: { to: ["parents", "students"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    by: "admin",
    when: 72,
    read: 8,
    rameshRead: true,
  },
  {
    title: "Parent-teacher meeting on Saturday",
    body: "Dear parents,\n\nThe parent-teacher meeting for Class 6 is on Saturday, 19 December, from 9 am to 12 noon. Please meet your child's class teacher and subject teachers to talk about the half-yearly results.\n\nPlease acknowledge that you will come.",
    tag: "meeting",
    needsAck: true,
    audience: { to: ["parents"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    where: { classes: ["Class 6"] },
    by: "principal",
    when: 26,
    read: 6,
    ack: 4,
  },
  {
    title: "Staff meeting at 3:30 pm today",
    body: "All teachers and office staff: we meet in the conference room at 3:30 pm to plan the annual day and the winter break timetable.",
    tag: "general",
    audience: { to: ["staff"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    by: "principal",
    when: 6,
    read: 7,
  },
  {
    title: "Maths test on fractions",
    body: "Dear parents,\n\nThere is a maths class test on Wednesday on fractions and decimals (chapter 4). Please help your child revise the exercises done in class.",
    tag: "exam",
    audience: { to: ["parents"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    where: { sections: ["6 A"] },
    by: "teacher",
    when: 2,
    read: 3,
  },
  {
    title: "Winter break: 25 December to 1 January",
    body: "Dear parents,\n\nThe school is closed for the winter break from 25 December to 1 January. Classes start again on Saturday, 2 January. Holiday homework will be shared before the break.",
    tag: "holiday",
    audience: { to: ["parents", "students"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    by: "admin",
    when: "scheduled",
  },
  {
    title: "Annual sports day",
    body: "Dear parents,\n\nOur annual sports day is on 23 January. Children taking part will get a slip from their class teacher.",
    tag: "event",
    audience: { to: ["parents", "students"], classIds: [], sectionIds: [], roleIds: [], studentIds: [] },
    by: "admin",
    when: "draft",
  },
];

/**
 * Demo notices for St. Anthony's, written the way sending writes them: a
 * receipt and an inbox message per person, some read and acknowledged. The
 * demo parent's newest two wait unread. The scheduled one has no queued job:
 * the worker's every-minute sweep sends it when its time comes.
 */
async function seedNotices() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.notice.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const person = (where: { email?: string; phone?: string }) => tx.user.findFirstOrThrow({ where, select: { id: true, name: true } });
        const senders = { admin: await person({ email: "admin@stanthony.test" }), principal: await person({ email: "principal@stanthony.test" }), teacher: await person({ phone: "+919810000005" }) };
        const ramesh = await tx.user.findUnique({ where: { phone: RAMESH }, select: { id: true } });
        const classes = await tx.schoolClass.findMany({ where: { schoolId, sessionId: year.id }, include: { sections: true } });

        const families = async (to: NoticeAudience["to"], sectionIds: string[] | null) => {
          const rows = await tx.enrolment.findMany({
            where: { schoolId, sessionId: year.id, status: { not: "left" }, student: { status: "active" }, ...(sectionIds ? { sectionId: { in: sectionIds } } : {}) },
            orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }],
            select: {
              sectionId: true,
              section: { select: { name: true, class: { select: { name: true } } } },
              student: { select: { name: true, admissionNo: true, guardians: { select: { userId: true }, orderBy: { primary: "desc" } } } },
            },
          });
          const out = new Map<string, Recipient>();
          const add = (userId: string, as: Recipient["as"], about: string, sectionId: string) => {
            const r = out.get(userId);
            if (!r) out.set(userId, { userId, as, about: [about], sectionId });
            else if (r.as === as && !r.about.includes(about)) r.about.push(about);
          };
          const logins = to.includes("students") ? await tx.studentLogin.findMany({ where: { schoolId }, select: { admissionNo: true, userId: true } }) : [];
          for (const e of rows) {
            const about = `${e.student.name}, ${sectionLabel(e.section.class.name, e.section.name)}`;
            if (to.includes("parents")) for (const g of e.student.guardians) add(g.userId, "parent", about, e.sectionId);
            const login = logins.find((l) => l.admissionNo === e.student.admissionNo);
            if (login) add(login.userId, "student", about, e.sectionId);
          }
          return [...out.values()];
        };

        const now = Date.now();
        let count = 0;
        for (const n of NOTICES) {
          const by = senders[n.by];
          const pickedClasses = classes.filter((k) => n.where?.classes?.includes(k.name));
          const pickedSections = classes.flatMap((k) => k.sections.map((s) => ({ s, label: sectionLabel(k.name, s.name) }))).filter((x) => n.where?.sections?.includes(x.label));
          const audience = { ...n.audience, classIds: pickedClasses.map((k) => k.id), sectionIds: pickedSections.map((x) => x.s.id) };
          const label = audienceLabel(audience, { classes: pickedClasses.map((k) => k.name), sections: pickedSections.map((x) => x.label), roles: [] });
          const base = { schoolId, title: n.title, body: n.body, tag: n.tag, needsAck: Boolean(n.needsAck), audience, audienceLabel: label, createdBy: by.id, createdByName: by.name };

          if (n.when === "draft") {
            await tx.notice.create({ data: { ...base, status: "draft" } });
            continue;
          }
          if (n.when === "scheduled") {
            const today = Math.floor((now + IST_MS) / (24 * HOUR)) * 24 * HOUR - IST_MS;
            await tx.notice.create({ data: { ...base, status: "scheduled", sendAt: new Date(today + 2 * 24 * HOUR + 10 * HOUR) } });
            continue;
          }

          const sectionIds = n.audience.to.includes("staff") ? null : pickedClasses.length || pickedSections.length ? [...pickedClasses.flatMap((k) => k.sections.map((s) => s.id)), ...pickedSections.map((x) => x.s.id)] : null;
          let people: Recipient[] = [];
          if (n.audience.to.some((t) => t !== "staff")) people = await families(n.audience.to, sectionIds);
          if (n.audience.to.includes("staff")) {
            const staff = await tx.membership.findMany({ where: { schoolId, status: "active", role: { audience: "staff" } }, select: { userId: true } });
            for (const userId of new Set(staff.map((m) => m.userId))) if (!people.some((p) => p.userId === userId)) people.push({ userId, as: "staff", about: [], sectionId: null });
          }
          // only people whose access works now, as sending does
          const working = new Set(
            (await tx.membership.findMany({ where: { schoolId, userId: { in: people.map((p) => p.userId) }, status: "active", user: { active: true } }, select: { userId: true } })).map((m) => m.userId),
          );
          people = people.filter((p) => working.has(p.userId));
          const sentAt = new Date(now - n.when * HOUR);
          const notice = await tx.notice.create({ data: { ...base, status: "sent", sentAt, recipients: people.length, createdAt: new Date(sentAt.getTime() - 15 * 60_000) } });
          const rows = people.map((p, i) => {
            const read = p.userId === ramesh?.id ? Boolean(n.rameshRead) : i % 10 < (n.read ?? 0);
            const readAt = read ? new Date(sentAt.getTime() + ((i % 9) + 1) * 11 * 60_000) : null;
            const acknowledgedAt = readAt && n.needsAck && i % 10 < (n.ack ?? 0) ? new Date(readAt.getTime() + 60_000) : null;
            return { p, readAt, acknowledgedAt };
          });
          await tx.noticeReceipt.createMany({
            data: rows.map(({ p, readAt, acknowledgedAt }) => ({ schoolId, noticeId: notice.id, userId: p.userId, as: p.as, about: p.about.join("; ") || null, sectionId: p.sectionId, readAt, acknowledgedAt, createdAt: sentAt })),
          });
          await tx.notification.createMany({
            data: rows.map(({ p, readAt }) => ({ schoolId, userId: p.userId, category: "notice", title: n.title, body: excerpt(n.body, 180), data: { noticeId: notice.id }, readAt, createdAt: sentAt })),
          });
          count++;
        }
        return count;
      },
      { timeoutMs: 60_000 },
    );
    console.log(made === null ? "STANTHONY: notices already there, left as they are" : `STANTHONY: ${made} sent notices, one scheduled and a draft`);
  } finally {
    await db.disconnect();
  }
}

/* ------------------------------------------------------------ timetable and attendance */

/** Who teaches what in St. Anthony's middle school (Sunita Verma takes mathematics), by phone. */
const SUBJECT_TEACHERS: Record<string, string> = {
  Mathematics: "+919810000005",
  English: "+919810000021",
  "Social Science": "+919810000022",
  Science: "+919810000023",
  Hindi: "+919810000024",
  Sanskrit: "+919810000024",
  "Computer Science": "+919810000025",
  Art: "+919810000025",
  "Physical Education": "+919810000026",
};
/** Periods a week in Classes 6 to 10: 48, six days of eight. */
const MIDDLE_PERIODS: Record<string, number> = { Mathematics: 8, English: 7, Science: 7, Hindi: 6, "Social Science": 6, Sanskrit: 4, "Physical Education": 4, "Computer Science": 3, Art: 3 };
/** Sections whose week is filled in, and their class teachers where the demo has none yet. */
const TIMETABLED: [string, string | null][] = [["Class 6/A", null], ["Class 6/B", "+919810000021"], ["Class 7/A", "+919810000022"]];
const JUNIOR_BELLS: BellRowInput[] = [
  { kind: "assembly", label: "Assembly", starts: "08:00", ends: "08:15" },
  { kind: "period", starts: "08:15", ends: "08:50" },
  { kind: "period", starts: "08:50", ends: "09:25" },
  { kind: "period", starts: "09:25", ends: "10:00" },
  { kind: "break", label: "Short break", starts: "10:00", ends: "10:20" },
  { kind: "period", starts: "10:20", ends: "10:55" },
  { kind: "period", starts: "10:55", ends: "11:30" },
  { kind: "break", label: "Lunch", starts: "11:30", ends: "12:00" },
  { kind: "period", starts: "12:00", ends: "12:35" },
];
const JUNIOR = ["Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3", "Class 4", "Class 5"];
/** The 2026-27 holidays, moved to the year the seed runs in. */
const HOLIDAYS: { title: string; from: string; to?: string; classes?: string[] }[] = [
  { title: "Summer vacation", from: "2026-05-16", to: "2026-06-30" },
  { title: "Gandhi Jayanti", from: "2026-10-02" },
  { title: "Diwali break", from: "2026-11-07", to: "2026-11-11" },
  { title: "Guru Nanak Jayanti", from: "2026-11-24" },
  { title: "Annual day rehearsal", from: "2026-12-18", classes: ["Nursery", "LKG", "UKG"] },
  { title: "Winter break", from: "2026-12-25", to: "2027-01-01" },
  { title: "Republic Day", from: "2027-01-26" },
  { title: "Holi", from: "2027-03-22" },
];
const NOTES: Record<"absent" | "late" | "leave", (string | null)[]> = {
  absent: ["Fever", "Family function", null, null, "Stomach upset"],
  late: ["Bus was late", null, "Rain"],
  leave: ["Wedding in the family", "Medical leave"],
};

/** A steady number in [0, 1) from a text, so the demo registers come out the same each time. */
function steady(text: string) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h / 2 ** 32;
}

/**
 * St. Anthony's two wings (juniors Monday to Friday, seniors to Saturday),
 * the middle school's week for 6 A, 6 B and 7 A with each teacher in one
 * place at a time, the year's holidays, and the last three weeks of
 * registers. Today's registers are left for the class teachers to mark. A
 * school that already has wings is left as it is.
 */
async function seedTimetable() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        const year = await ensureCurrentSession(tx, schoolId);
        if (await tx.bellSchedule.count({ where: { schoolId, sessionId: year.id } })) return null;
        const classes = await tx.schoolClass.findMany({
          where: { schoolId, sessionId: year.id },
          include: { sections: { select: { id: true, name: true } }, subjects: { include: { subject: { select: { id: true, name: true } } } } },
        });
        if (!classes.length) return null;
        const byName = new Map(classes.map((k) => [k.name, k]));

        // wings
        const wing = async (name: string, days: number[], rows: BellRowInput[], classNames: string[]) => {
          const w = await tx.bellSchedule.create({ data: { schoolId, sessionId: year.id, name, days } });
          let n = 0;
          await tx.bellPeriod.createMany({
            data: rows.map((r, position) => ({
              schoolId,
              scheduleId: w.id,
              position,
              kind: r.kind,
              periodNo: r.kind === "period" ? ++n : null,
              label: r.label ?? null,
              startMin: toMinutes(r.starts),
              endMin: toMinutes(r.ends),
            })),
          });
          const ids = classNames.map((k) => byName.get(k)?.id).filter((x): x is string => Boolean(x));
          await tx.schoolClass.updateMany({ where: { schoolId, id: { in: ids } }, data: { bellScheduleId: w.id } });
          return { days, ids };
        };
        const junior = await wing("Junior wing", [1, 2, 3, 4, 5], JUNIOR_BELLS, JUNIOR);
        const senior = await wing("Senior wing", [1, 2, 3, 4, 5, 6], STANDARD_BELLS, classes.map((k) => k.name).filter((k) => !JUNIOR.includes(k)));

        // the class plan's periods a week for the middle school
        for (const k of classes.filter((x) => senior.ids.includes(x.id)))
          for (const cs of k.subjects)
            if (cs.periodsPerWeek === null && MIDDLE_PERIODS[cs.subject.name])
              await tx.classSubject.update({ where: { id: cs.id }, data: { periodsPerWeek: MIDDLE_PERIODS[cs.subject.name] } });

        // subject teachers and the week for 6 A, 6 B and 7 A
        const teacherOf = new Map<string, string>();
        for (const [subject, phone] of Object.entries(SUBJECT_TEACHERS)) {
          const m = await tx.membership.findFirst({ where: { schoolId, user: { phone }, role: { key: "teacher" } }, select: { id: true } });
          if (m) teacherOf.set(subject, m.id);
        }
        const busy = new Set<string>();
        let slots = 0;
        for (const [n, [key, classTeacher]] of TIMETABLED.entries()) {
          const [className, sectionName] = key.split("/") as [string, string];
          const k = byName.get(className);
          const section = k?.sections.find((s) => s.name === sectionName);
          if (!k || !section) continue;
          const subjectId = new Map(k.subjects.map((cs) => [cs.subject.name, cs.subject.id]));
          for (const [subject, membershipId] of teacherOf) {
            const sid = subjectId.get(subject);
            if (sid && !(await tx.teacherAssignment.findFirst({ where: { schoolId, sectionId: section.id, kind: "subject_teacher", subjectId: sid } })))
              await tx.teacherAssignment.create({ data: { schoolId, sectionId: section.id, membershipId, kind: "subject_teacher", subjectId: sid } });
          }
          if (classTeacher && !(await tx.teacherAssignment.findFirst({ where: { schoolId, sectionId: section.id, kind: "class_teacher" } }))) {
            const m = await tx.membership.findFirst({ where: { schoolId, user: { phone: classTeacher }, role: { key: "teacher" } }, select: { id: true } });
            if (m) await tx.teacherAssignment.create({ data: { schoolId, sectionId: section.id, membershipId: m.id, kind: "class_teacher" } });
          }
          // fill the week greedily: the subject with most periods left whose teacher is free, not twice running, at most twice a day
          const left = new Map(Object.entries(MIDDLE_PERIODS).filter(([s]) => subjectId.has(s)));
          const rows: { day: number; periodNo: number; subjectId: string; membershipId: string | null }[] = [];
          for (const day of senior.days) {
            const today = new Map<string, number>();
            let prev = "";
            for (let periodNo = 1; periodNo <= 8; periodNo++) {
              const free = (s: string) => !teacherOf.has(s) || !busy.has(`${teacherOf.get(s)}:${day}:${periodNo}`);
              const pick = (strict: boolean) =>
                [...left.entries()]
                  .filter(([s, q]) => q > 0 && free(s) && (!strict || (s !== prev && (today.get(s) ?? 0) < 2)))
                  .sort((a, b) => b[1] - a[1] || steady(`${a[0]}${day}${periodNo}${n}`) - steady(`${b[0]}${day}${periodNo}${n}`))[0]?.[0];
              const s = pick(true) ?? pick(false);
              if (!s) continue;
              left.set(s, left.get(s)! - 1);
              today.set(s, (today.get(s) ?? 0) + 1);
              prev = s;
              const membershipId = teacherOf.get(s) ?? null;
              if (membershipId) busy.add(`${membershipId}:${day}:${periodNo}`);
              rows.push({ day, periodNo, subjectId: subjectId.get(s)!, membershipId });
            }
          }
          await tx.timetableSlot.createMany({ data: rows.map((r) => ({ schoolId, sectionId: section.id, ...r })) });
          slots += rows.length;
        }

        // holidays, moved to this year
        const shift = year.startsOn.getUTCFullYear() - 2026;
        const moved = (d: string) => `${Number(d.slice(0, 4)) + shift}${d.slice(4)}`;
        const holidays = HOLIDAYS.map((h) => ({
          from: moved(h.from),
          to: moved(h.to ?? h.from),
          classIds: (h.classes ?? []).map((k) => byName.get(k)?.id).filter((x): x is string => Boolean(x)),
          title: h.title,
        }));
        await tx.holiday.createMany({
          data: holidays.map((h) => ({ schoolId, sessionId: year.id, title: h.title, startsOn: new Date(`${h.from}T00:00:00Z`), endsOn: new Date(`${h.to}T00:00:00Z`), classIds: h.classIds })),
        });

        // the last three weeks of registers, marked at about nine by the class teacher (or the office)
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const startsOn = year.startsOn.toISOString().slice(0, 10);
        const office = await tx.user.findFirst({ where: { email: "admin@stanthony.test" }, select: { id: true, name: true } });
        const sections = await tx.section.findMany({
          where: { schoolId, class: { sessionId: year.id }, enrolments: { some: { sessionId: year.id, status: "studying" } } },
          select: {
            id: true,
            classId: true,
            enrolments: { where: { sessionId: year.id, status: "studying" }, select: { student: { select: { id: true, admissionNo: true } } } },
            assignments: { where: { kind: "class_teacher" }, select: { membership: { select: { user: { select: { id: true, name: true } } } } } },
          },
        });
        let days = 0;
        let records = 0;
        for (const [i, s] of sections.entries()) {
          const wingDays = junior.ids.includes(s.classId) ? junior.days : senior.days;
          const by = s.assignments[0]?.membership.user ?? office;
          let schoolDay = 0;
          for (let back = 1; back <= 21; back++) {
            const date = new Date(Date.parse(`${today}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
            if (date < startsOn || !wingDays.includes(dayOfWeek(date))) continue;
            if (holidays.some((h) => h.from <= date && date <= h.to && (!h.classIds.length || h.classIds.includes(s.classId)))) continue;
            schoolDay++;
            const markedAt = new Date(Date.parse(`${date}T03:30:00Z`) + i * 4 * 60_000);
            const marks = s.enrolments.map(({ student }) => {
              const r = steady(`${student.id}${date}`);
              let status: "present" | "absent" | "late" | "leave" = r < 0.035 ? "absent" : r < 0.055 ? "late" : r < 0.07 ? "leave" : "present";
              let note: string | null = status === "present" ? null : NOTES[status][Math.floor(steady(`${date}${student.id}`) * NOTES[status].length)]!;
              // Aarav: off with a fever on the fourth school day back, and late on the ninth
              if (student.admissionNo === "SA-2026-001") {
                [status, note] = schoolDay === 4 ? ["absent", "Fever"] : schoolDay === 9 ? ["late", "Bus was late"] : ["present", null];
              }
              return { studentId: student.id, status, note };
            });
            const count = (st: string) => marks.filter((m) => m.status === st).length;
            const day = await tx.attendanceDay.create({
              data: {
                schoolId,
                sectionId: s.id,
                date: new Date(`${date}T00:00:00Z`),
                present: count("present"),
                absent: count("absent"),
                late: count("late"),
                leave: count("leave"),
                markedBy: by?.id ?? null,
                markedByName: by?.name ?? null,
                markedAt,
              },
            });
            await tx.attendanceRecord.createMany({
              data: marks.map((m) => ({
                schoolId,
                dayId: day.id,
                sectionId: s.id,
                studentId: m.studentId,
                date: day.date,
                status: m.status,
                note: m.note,
                markedAt,
                alertedAt: m.status === "absent" ? new Date(markedAt.getTime() + 6 * 60_000) : null,
              })),
            });
            days++;
            records += marks.length;
          }
        }
        return { slots, holidays: holidays.length, days, records };
      },
      { timeoutMs: 120_000 },
    );
    console.log(
      made === null
        ? "STANTHONY: wings already set up, timetable and registers left as they are"
        : `STANTHONY: two wings, ${made.slots} timetable periods for 6 A, 6 B and 7 A, ${made.holidays} holidays, ${made.days} past registers (${made.records} marks)`,
    );
  } finally {
    await db.disconnect();
  }
}

/* ------------------------------------------------------------ syllabus, daily log and homework */

type DemoChapter = [title: string, weeks: number, topics: string[], unit?: string];
/** Shared CBSE templates (global): the NCERT books, chapters with planned weeks and their topics. */
const TEMPLATES: { className: string; subject: string; title: string; notes: string; chapters: DemoChapter[] }[] = [
  {
    className: "Class 6",
    subject: "Mathematics",
    title: "Ganita Prakash (NCERT)",
    notes: "The NCERT textbook from 2024-25: ten chapters over about 35 weeks, leaving time to revise before each term's exams.",
    chapters: [
      ["Patterns in Mathematics", 3, ["What is mathematics?", "Patterns in numbers", "Visualising number sequences", "Patterns in shapes"]],
      ["Lines and Angles", 3.5, ["Points, lines, line segments and rays", "Angles and their names", "Comparing and measuring angles", "Types of angles"]],
      ["Number Play", 3.5, ["Numbers tell us things", "Supercells", "Palindromic patterns", "Kaprekar's magic number"]],
      ["Data Handling and Presentation", 3, ["Collecting and organising data", "Pictographs", "Bar graphs"]],
      ["Prime Time", 4, ["Common multiples and common factors", "Prime numbers", "Co-prime numbers", "Prime factorisation", "Divisibility tests"]],
      ["Perimeter and Area", 3.5, ["Perimeter", "Area of rectangles and squares", "Area of a triangle"]],
      ["Fractions", 4.5, ["Fractional units and equal shares", "Fractions on the number line", "Equivalent fractions", "Comparing fractions", "Adding and subtracting fractions"]],
      ["Playing with Constructions", 3.5, ["Artwork with curves", "Constructing squares and rectangles", "Constructions with a compass"]],
      ["Symmetry", 3, ["Lines of symmetry", "Rotational symmetry", "Making symmetric figures"]],
      ["The Other Side of Zero", 3.5, ["Negative numbers in daily life", "The token model", "Adding and subtracting integers"]],
    ],
  },
  {
    className: "Class 6",
    subject: "Science",
    title: "Curiosity (NCERT)",
    notes: "The NCERT textbook from 2024-25: twelve chapters with an activity in most lessons.",
    chapters: [
      ["The Wonderful World of Science", 1.5, ["What is science?", "Asking questions and finding answers"]],
      ["Diversity in the Living World", 3.5, ["Plants around us", "Roots and leaves", "Animals and their habitats", "Adaptations"]],
      ["Mindful Eating: A Path to a Healthy Body", 3.5, ["Food across India", "Components of food", "Testing food for nutrients", "A balanced diet"]],
      ["Exploring Magnets", 3, ["Magnetic and non-magnetic materials", "Poles of a magnet", "Finding directions", "Attraction and repulsion"]],
      ["Measurement of Length and Motion", 3.5, ["Standard units of length", "Measuring correctly", "Types of motion"]],
      ["Materials Around Us", 3, ["Properties of materials", "Grouping materials", "Soluble and insoluble substances"]],
      ["Temperature and its Measurement", 2.5, ["Hot and cold", "Clinical and laboratory thermometers"]],
      ["A Journey through States of Water", 3, ["Three states of water", "Evaporation and condensation", "The water cycle"]],
      ["Methods of Separation in Everyday Life", 3.5, ["Handpicking, threshing and winnowing", "Sieving, sedimentation and decantation", "Filtration and evaporation"]],
      ["Living Creatures: Exploring their Characteristics", 3, ["What makes something alive", "Life cycles", "Seed germination"]],
      ["Nature's Treasures", 2.5, ["Air, water and soil", "Renewable and non-renewable resources"]],
      ["Beyond Earth", 2.5, ["Stars and constellations", "The Solar System"]],
    ],
  },
  {
    className: "Class 6",
    subject: "English",
    title: "Poorvi (NCERT)",
    notes: "The NCERT textbook from 2024-25, in five units; each chapter is read, then worked on for words, grammar, speaking and writing.",
    chapters: (
      [
        ["Fables and Folk Tales", ["A Bottle of Dew", "The Raven and the Fox", "Rama to the Rescue"]],
        ["Friendship", ["The Unlikely Best Friends", "A Friend's Prayer", "The Chair"]],
        ["Nurturing Nature", ["Neem Baba", "What a Bird Thought", "Spices that Heal Us"]],
        ["Sports and Wellness", ["Change of Heart", "The Winner", "Yoga: A Way of Life"]],
        ["Culture and Tradition", ["Hamara Bharat: Incredible India!", "The Kites", "Ila Sachani: Embroidering Dreams with her Feet", "National War Memorial"]],
      ] as [string, string[]][]
    ).flatMap(([unit, titles]) =>
      titles.map((t, i): DemoChapter => [t, i === titles.length - 1 ? 2.5 : 2, ["Reading and understanding", "Words and grammar", "Speaking and writing"], unit]),
    ),
  },
  {
    className: "Class 7",
    subject: "Mathematics",
    title: "Mathematics (NCERT)",
    notes: "The NCERT textbook as rationalised in 2023: thirteen chapters.",
    chapters: [
      ["Integers", 3, ["Properties of addition and subtraction", "Multiplication of integers", "Division of integers"]],
      ["Fractions and Decimals", 3, ["Multiplying fractions", "Dividing fractions", "Multiplying and dividing decimals"]],
      ["Data Handling", 2.5, ["Collecting and organising data", "Mean, median and mode", "Bar graphs", "Chance and probability"]],
      ["Simple Equations", 2.5, ["Setting up an equation", "Solving an equation", "Equations in practical situations"]],
      ["Lines and Angles", 2.5, ["Related angles", "Pairs of lines", "Checking for parallel lines"]],
      ["The Triangle and its Properties", 3, ["Medians and altitudes", "Angle sum property", "Exterior angles", "Pythagoras property"]],
      ["Comparing Quantities", 3, ["Percentages", "Profit and loss", "Simple interest"]],
      ["Rational Numbers", 2.5, ["What rational numbers are", "Rational numbers on the number line", "Operations on rational numbers"]],
      ["Perimeter and Area", 3, ["Squares and rectangles", "Area of a parallelogram", "Area of a triangle", "Circles"]],
      ["Algebraic Expressions", 3, ["Terms and coefficients", "Like and unlike terms", "Adding and subtracting expressions"]],
      ["Exponents and Powers", 2.5, ["Exponents", "Laws of exponents", "Standard form"]],
      ["Symmetry", 2, ["Lines of symmetry", "Rotational symmetry"]],
      ["Visualising Solid Shapes", 2, ["Faces, edges and vertices", "Nets of 3-D shapes", "Viewing different sections"]],
    ],
  },
];

/**
 * Where each demo section stands today: the pace it should show. 6 A's
 * mathematics is just behind, so finishing the topic in progress puts it on
 * track (the Module 8 acceptance); 7 A has no science or English syllabus yet.
 */
const DEMO_PACE: { section: string; subject: string; status: PaceStatus; weeksOff: number; flips?: boolean }[] = [
  { section: "Class 6/A", subject: "Mathematics", status: "behind", weeksOff: -1, flips: true },
  { section: "Class 6/A", subject: "Science", status: "on_track", weeksOff: 0.3 },
  { section: "Class 6/A", subject: "English", status: "behind", weeksOff: -1.8 },
  { section: "Class 6/B", subject: "Mathematics", status: "behind", weeksOff: -2.4 },
  { section: "Class 6/B", subject: "Science", status: "ahead", weeksOff: 1.8 },
  { section: "Class 6/B", subject: "English", status: "on_track", weeksOff: 0 },
  { section: "Class 7/A", subject: "Mathematics", status: "ahead", weeksOff: 1.6 },
];
const LESSON_NOTES = [
  "Most of the class followed; a few need more practice.",
  "Did the activity in groups; the class enjoyed it.",
  "Revised the last topic first.",
  "Short of time: the exercise is carried over to next class.",
  "Class test on this topic next week.",
];
const HOMEWORK: Record<string, (topic: string, chapter: string) => string> = {
  Mathematics: (t) => `Practice questions on ${t.toLowerCase()} in the notebook`,
  Science: (t) => `Write five lines on ${t.toLowerCase()} and draw a labelled diagram`,
  English: (t, ch) => (t === "Reading and understanding" ? `Read "${ch}" again and answer the questions at the end` : `Finish the ${t.toLowerCase()} exercises of "${ch}"`),
};
/** What a period of a subject with no syllabus did, and the homework it sometimes left. */
const PERIOD_NOTES: Record<string, string[]> = {
  Hindi: ["पाठ 7 पढ़ा और प्रश्न-उत्तर किए", "कविता का सस्वर पाठ और भावार्थ", "व्याकरण: संज्ञा और सर्वनाम का अभ्यास", "श्रुतलेख और कठिन शब्दों के अर्थ"],
  Sanskrit: ["शब्द रूप अभ्यास", "धातु रूप: पठ् धातु, लट् लकार", "श्लोक का पाठ और अर्थ"],
  "Social Science": ["Map work: rivers of India", "Local government: how a panchayat works", "Early cities: read the chapter and answered questions", "Chapter review and a short quiz"],
  "Physical Education": ["Football drills on the ground", "Warm-up, stretching and relay races", "Yoga: surya namaskar and breathing", "Kho-kho in house teams"],
  Art: ["Still life with pencil shading", "Colour wheel and mixing poster colours", "Paper collage on the seasons"],
  "Computer Science": ["Typing practice and a quiz on file names", "Made folders and saved files in the lab", "Block coding: moving a sprite"],
  Science: ["Experiment: separating a mixture by filtration", "Heat: read the chapter and answered questions", "Lab: testing food for starch"],
  English: ["Read the lesson aloud and talked about the new words", "Grammar: tenses, with exercises", "Wrote a paragraph on a festival"],
  Mathematics: ["Practice sheet on integers", "Mental maths and a quick quiz"],
};
const PERIOD_HOMEWORK: Record<string, string[]> = {
  Hindi: ["पाठ के प्रश्न-उत्तर कॉपी में लिखें", "कविता की चार पंक्तियाँ याद करें"],
  Sanskrit: ["शब्द रूप पाँच बार लिखें"],
  "Social Science": ["Mark the rivers on the outline map of India", "Answer the questions at the end of the chapter"],
  Art: ["Finish the shading at home"],
};

/**
 * The shared templates (once), then for St. Anthony's: 6 A, 6 B and 7 A
 * take the templates for their subjects, and every period of those subjects
 * since the year began has been logged (a few in the last three weeks were
 * missed), moving through the topics so each section shows its pace in
 * DEMO_PACE. Homework was set in about half the lessons of the last two
 * weeks, never twice a day in a subject, due two school days later. The
 * other subjects of those sections have no syllabus, so their last three
 * weeks were logged with a note of what each period did. Today is left for
 * the teachers. A school that already has a syllabus is left as it is.
 */
async function seedSyllabus() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const tpl = new Map<string, string>();
    await db.platform(async (tx) => {
      for (const t of TEMPLATES) {
        const key = { board: "CBSE", className: t.className, subject: t.subject, title: t.title };
        const found = await tx.syllabusTemplate.findFirst({ where: key, select: { id: true } });
        const id =
          found?.id ??
          (
            await tx.syllabusTemplate.create({
              data: {
                ...key,
                notes: t.notes,
                chapters: {
                  create: t.chapters.map(([title, weeks, topics, unit], position) => ({
                    position,
                    title,
                    weeks,
                    unit: unit ?? null,
                    topics: { create: topics.map((title, i) => ({ position: i, title })) },
                  })),
                },
              },
              select: { id: true },
            })
          ).id;
        tpl.set(`${t.className}/${t.subject}`, id);
      }
    });

    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        const year = await ensureCurrentSession(tx, schoolId);
        if (await tx.syllabus.count({ where: { schoolId, class: { sessionId: year.id } } })) return null;
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        const startsOn = year.startsOn.toISOString().slice(0, 10);
        const holidays = (await tx.holiday.findMany({ where: { schoolId, sessionId: year.id } })).map((h) => ({
          from: h.startsOn.toISOString().slice(0, 10),
          to: h.endsOn.toISOString().slice(0, 10),
          classIds: h.classIds,
        }));
        const next = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        const open = (classId: string, week: number[], d: string) =>
          week.includes(dayOfWeek(d)) && !holidays.some((h) => h.from <= d && d <= h.to && (!h.classIds.length || h.classIds.includes(classId)));
        // homework is due on the second school day after it is set
        const dueAfter = (classId: string, week: number[], d: string) => {
          let x = d;
          for (let n = 0; n < 2; ) if (open(classId, week, (x = next(x)))) n++;
          return x;
        };
        const recent = new Date(Date.parse(`${today}T00:00:00Z`) - 21 * 86_400_000).toISOString().slice(0, 10);
        const twoWeeks = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
        let syllabi = 0;
        let lessons = 0;
        let homework = 0;
        for (const p of DEMO_PACE) {
          const [className, sectionName] = p.section.split("/") as [string, string];
          const k = await tx.schoolClass.findFirst({
            where: { schoolId, sessionId: year.id, name: className },
            include: { bellSchedule: { select: { days: true } }, sections: { where: { name: sectionName }, select: { id: true } }, subjects: { include: { subject: true } } },
          });
          const section = k?.sections[0];
          const subject = k?.subjects.find((cs) => cs.subject.name === p.subject)?.subject;
          const templateId = tpl.get(`${className}/${p.subject}`);
          if (!k || !section || !subject || !templateId || !k.bellSchedule) continue;

          // the class's syllabus for the subject, copied from the template (once for both sections)
          let syl = await tx.syllabus.findFirst({ where: { schoolId, classId: k.id, subjectId: subject.id }, select: { id: true } });
          if (!syl) {
            syl = await tx.syllabus.create({ data: { schoolId, classId: k.id, subjectId: subject.id, templateId }, select: { id: true } });
            const t = TEMPLATES.find((x) => `${x.className}/${x.subject}` === `${className}/${p.subject}`)!;
            for (const [position, [title, weeks, topics, unit]] of t.chapters.entries()) {
              const ch = await tx.syllabusChapter.create({ data: { schoolId, syllabusId: syl.id, position, title, weeks, unit: unit ?? null } });
              await tx.syllabusTopic.createMany({ data: topics.map((title, i) => ({ schoolId, chapterId: ch.id, position: i, title })) });
            }
            syllabi++;
          }
          const chapters = await tx.syllabusChapter.findMany({
            where: { schoolId, syllabusId: syl.id },
            orderBy: { position: "asc" },
            include: { topics: { orderBy: { position: "asc" } } },
          });
          // each topic in order, with the planned weeks done when it is finished
          const topics: { id: string; title: string; chapter: string; end: number; c: number; t: number }[] = [];
          let upTo = 0;
          for (const [c, ch] of chapters.entries())
            for (const [t, x] of ch.topics.entries()) {
              upTo += ch.weeks / ch.topics.length;
              topics.push({ id: x.id, title: x.title, chapter: ch.title, end: upTo, c, t });
            }

          // the section's periods of the subject on each past school day
          const week = k.bellSchedule.days;
          const days: string[] = [];
          for (let d = startsOn; d <= yesterday; d = next(d)) if (open(k.id, week, d)) days.push(d);
          const elapsed = days.length / k.bellSchedule.days.length;
          const slots = await tx.timetableSlot.findMany({
            where: { schoolId, sectionId: section.id, subjectId: subject.id, membershipId: { not: null } },
            select: { day: true, periodNo: true, membershipId: true, membership: { select: { user: { select: { name: true } } } } },
          });
          const periods = days
            .flatMap((date) => slots.filter((s) => s.day === dayOfWeek(date)).map((s) => ({ date, ...s })))
            .sort((a, b) => a.date.localeCompare(b.date) || a.periodNo - b.periodNo)
            // a few periods in the last three weeks weren't logged
            .filter((x) => x.date < recent || steady(`${section.id}${x.date}${x.periodNo}`) >= 0.07);
          if (!periods.length) continue;

          // how far the lessons have gone: the topic whose end gives the pace wanted, and part of the next
          const status = (n: number) =>
            paceOf(
              chapters.map((ch, c) => ({ id: ch.id, title: ch.title, weeks: ch.weeks, topics: ch.topics.length, finished: topics.filter((x, i) => i < n && x.c === c).length })),
              elapsed,
            ).status;
          const want = elapsed + p.weeksOff;
          const order = topics.map((_, i) => i + 1).sort((a, b) => Math.abs(topics[a - 1]!.end - want) - Math.abs(topics[b - 1]!.end - want));
          // 6 A maths: behind now, on track once the topic in progress is finished
          const done =
            order.find((n) => status(n) === p.status && (!p.flips || (n < topics.length && status(n + 1) === "on_track"))) ?? order[0]!;
          const reach = done < topics.length ? topics[done - 1]!.end + 0.35 * (topics[done]!.end - topics[done - 1]!.end) : topics[done - 1]!.end;

          let before = 0;
          const logs: { id: string; date: string; periodNo: number; membershipId: string; teacherName: string; notes: string | null }[] = [];
          const marks: { logId: string; topicId: string; finished: boolean }[] = [];
          const sets: { logId: string; date: string; title: string; membershipId: string; name: string }[] = [];
          const setDays = new Set<string>();
          for (const [i, x] of periods.entries()) {
            const at = (reach * (i + 1)) / periods.length;
            // the lesson covers the planned weeks from the last one's point to its own
            const touched = topics.filter((t, j) => (j === 0 ? 0 : topics[j - 1]!.end) < at - 1e-9 && t.end > before + 1e-9);
            before = at;
            if (!touched.length) continue;
            const id = randomUUID();
            const name = x.membership!.user.name;
            const r = steady(`${section.id}${x.date}${x.periodNo}note`);
            const notes = x.date >= recent && r < 0.18 ? LESSON_NOTES[Math.floor((r / 0.18) * LESSON_NOTES.length)]! : null;
            logs.push({ id, date: x.date, periodNo: x.periodNo, membershipId: x.membershipId!, teacherName: name, notes });
            for (const t of touched) marks.push({ logId: id, topicId: t.id, finished: t.end <= at + 1e-9 });
            const last = touched[touched.length - 1]!;
            if (x.date >= twoWeeks && !setDays.has(x.date) && steady(`${section.id}${x.date}${x.periodNo}hw`) < 0.5) {
              setDays.add(x.date);
              sets.push({ logId: id, date: x.date, title: HOMEWORK[p.subject]!(last.title, last.chapter), membershipId: x.membershipId!, name });
            }
          }
          await tx.lessonLog.createMany({
            data: logs.map((l) => ({ id: l.id, schoolId, sectionId: section.id, subjectId: subject.id, date: new Date(`${l.date}T00:00:00Z`), periodNo: l.periodNo, membershipId: l.membershipId, teacherName: l.teacherName, notes: l.notes })),
          });
          await tx.lessonTopic.createMany({ data: marks.map((m) => ({ schoolId, sectionId: section.id, ...m })) });
          await tx.homework.createMany({
            data: sets.map((h) => ({
              schoolId,
              sectionId: section.id,
              subjectId: subject.id,
              logId: h.logId,
              title: h.title,
              setOn: new Date(`${h.date}T00:00:00Z`),
              dueOn: new Date(`${dueAfter(k.id, week, h.date)}T00:00:00Z`),
              membershipId: h.membershipId,
              setByName: h.name,
            })),
          });
          lessons += logs.length;
          homework += sets.length;
        }

        // the timetabled periods of subjects with no syllabus: the last three weeks, with notes
        const planned = new Set(
          (await tx.syllabus.findMany({ where: { schoolId, class: { sessionId: year.id } }, select: { classId: true, subjectId: true } })).map((x) => `${x.classId}/${x.subjectId}`),
        );
        const timetable = await tx.timetableSlot.findMany({
          where: { schoolId, subjectId: { not: null }, membershipId: { not: null }, section: { class: { sessionId: year.id } } },
          select: {
            day: true,
            periodNo: true,
            sectionId: true,
            subjectId: true,
            membershipId: true,
            subject: { select: { name: true } },
            membership: { select: { user: { select: { name: true } } } },
            section: { select: { classId: true, class: { select: { bellSchedule: { select: { days: true } } } } } },
          },
        });
        const rest = timetable.filter((x) => x.section.class.bellSchedule && !planned.has(`${x.section.classId}/${x.subjectId}`));
        const notes: { id: string; sectionId: string; subjectId: string; date: string; periodNo: number; membershipId: string; teacherName: string; notes: string }[] = [];
        const extra: { sectionId: string; subjectId: string; logId: string; title: string; setOn: Date; dueOn: Date; membershipId: string; setByName: string }[] = [];
        const setOnce = new Set<string>();
        for (let d = recent; d <= yesterday; d = next(d)) {
          for (const x of rest) {
            const week = x.section.class.bellSchedule!.days;
            if (x.day !== dayOfWeek(d) || !open(x.section.classId, week, d)) continue;
            if (steady(`${x.sectionId}${d}${x.periodNo}`) < 0.07) continue;
            const subject = x.subject!.name;
            const list = PERIOD_NOTES[subject] ?? ["Covered the planned work for the period."];
            const id = randomUUID();
            const teacherName = x.membership!.user.name;
            notes.push({ id, sectionId: x.sectionId, subjectId: x.subjectId!, date: d, periodNo: x.periodNo, membershipId: x.membershipId!, teacherName, notes: list[Math.floor(steady(`${x.sectionId}${d}${x.periodNo}note`) * list.length)]! });
            const titles = PERIOD_HOMEWORK[subject];
            const once = `${x.sectionId}/${x.subjectId}/${d}`;
            if (titles && d >= twoWeeks && !setOnce.has(once) && steady(`${x.sectionId}${d}${x.periodNo}hw`) < 0.35) {
              setOnce.add(once);
              extra.push({
                sectionId: x.sectionId,
                subjectId: x.subjectId!,
                logId: id,
                title: titles[Math.floor(steady(`${once}title`) * titles.length)]!,
                setOn: new Date(`${d}T00:00:00Z`),
                dueOn: new Date(`${dueAfter(x.section.classId, week, d)}T00:00:00Z`),
                membershipId: x.membershipId!,
                setByName: teacherName,
              });
            }
          }
        }
        await tx.lessonLog.createMany({
          data: notes.map((l) => ({ id: l.id, schoolId, sectionId: l.sectionId, subjectId: l.subjectId, date: new Date(`${l.date}T00:00:00Z`), periodNo: l.periodNo, membershipId: l.membershipId, teacherName: l.teacherName, notes: l.notes })),
        });
        await tx.homework.createMany({ data: extra.map((h) => ({ schoolId, ...h })) });
        lessons += notes.length;
        homework += extra.length;
        return { syllabi, lessons, homework };
      },
      { timeoutMs: 120_000 },
    );
    console.log(
      made === null
        ? "STANTHONY: syllabi already set up, daily log left as it is"
        : `${TEMPLATES.length} CBSE syllabus templates; STANTHONY: ${made.syllabi} syllabi adopted, ${made.lessons} lessons logged, ${made.homework} homework set`,
    );
  } finally {
    await db.disconnect();
  }
}

async function main() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
    throw new Error("The seed adds demo schools and people with known passwords. It does not run with NODE_ENV=production.");
  }
  const db = new Client({ connectionString: ownerUrl() });
  await db.connect();
  try {
    await db.query("begin");
    const planIds = new Map<string, string>();
    for (const p of PLANS) {
      const { rows } = await db.query<{ id: string }>(
        `insert into plans (id, code, name, description, limits, updated_at) values ($1, $2, $3, $4, $5, now())
         on conflict (code) do update set name = excluded.name, description = excluded.description, limits = excluded.limits, updated_at = now()
         returning id`,
        [randomUUID(), p.code, p.name, p.description, JSON.stringify(p.limits)],
      );
      const id = rows[0]!.id;
      planIds.set(p.code, id);
      await db.query("delete from plan_modules where plan_id = $1", [id]);
      await db.query("insert into plan_modules (plan_id, module) select $1, unnest($2::text[])", [id, p.modules]);
    }
    for (const s of SCHOOLS) {
      await db.query(
        `insert into schools (id, code, slug, name, board, plan_id, status, brand, address, sign_in_code, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
         on conflict (code) do update set slug = excluded.slug, name = excluded.name, board = excluded.board, plan_id = excluded.plan_id,
           status = excluded.status, brand = excluded.brand, address = excluded.address, sign_in_code = excluded.sign_in_code, updated_at = now()`,
        [randomUUID(), s.code, s.slug, s.name, s.board, planIds.get(s.plan), s.status, JSON.stringify(s.brand), JSON.stringify(s.address), s.signInCode],
      );
    }
    await db.query("commit");
    const { rows } = await db.query<{ code: string; plan: string }>(
      "select s.code, p.code as plan from schools s left join plans p on p.id = s.plan_id where s.code = any($1) order by 1",
      [SCHOOLS.map((s) => s.code)],
    );
    console.log(`Seeded ${PLANS.length} plans and ${rows.length} schools: ${rows.map((r) => `${r.code} (${r.plan})`).join(", ")}`);
  } catch (e) {
    await db.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await db.end();
  }
  await seedPeople();
  await seedAcademics();
  await seedStudents();
  await seedNotices();
  await seedTimetable();
  await seedSyllabus();
  await seedExams();
  await seedFees();
  await seedRequests();
  await seedTests();
  await seedCalendar();
  await seedCover();
  await seedLink();
  await seedPeriods();
  await seedLeavers();
  await seedTeacherParent();
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
