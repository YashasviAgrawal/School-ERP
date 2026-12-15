import { randomUUID } from "node:crypto";
import { MODULE_KEYS, type ModuleKey, type SystemRoleKey } from "@erp/contracts";
import { Client } from "pg";
import { createDb } from "../src/client";
import { DEV_SECRETS_KEY, encryptSecret, hashPassword } from "../src/crypto";
import { ensureCurrentSession } from "../src/academics";
import { ensureDefaultRoles } from "../src/roles";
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
    modules: ["people", "academics", "attendance", "homework", "notices"],
  },
  {
    code: "standard",
    name: "Standard",
    description: "Starter, plus timetable, syllabus pacing, exams, report cards and fees.",
    limits: { students: 1500, smsPerMonth: 5000 },
    modules: ["people", "academics", "attendance", "timetable", "syllabus", "homework", "notices", "exams", "report_cards", "fees"],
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
  },
];

/**
 * Demo people, one per default role, for trying every sign-in. Development
 * only: the seed refuses to run with NODE_ENV=production.
 */
export const DEMO_PASSWORD = "School@123";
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
  // a parent with one child in each school: two memberships, picks the school after signing in
  {
    name: "Ramesh Gupta",
    phone: "+919810000006",
    roles: [
      { school: "STANTHONY", role: "parent" },
      { school: "GREENVALLEY", role: "parent" },
    ],
  },
  { name: "Aarav Gupta", password: "Student@123", admissionNo: "SA-2026-001", roles: [{ school: "STANTHONY", role: "student" }] },
  { name: "Meera Joshi", email: "admin@greenvalley.test", phone: "+919810000011", password: DEMO_PASSWORD, roles: [{ school: "GREENVALLEY", role: "school_admin" }] },
  { name: "Kavita Rao", phone: "+919810000012", password: DEMO_PASSWORD, roles: [{ school: "GREENVALLEY", role: "teacher" }] },
];

/** The console's demo super admin; the code comes from any authenticator app with this key. */
export const DEMO_PLATFORM = { email: "platform@erp.test", name: "Platform Admin", password: "Platform@123", totp: "JBSWY3DPEHPK3PXP" };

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
    console.log(`Seeded ${PEOPLE.length} demo people (password ${DEMO_PASSWORD}; student Aarav: SA-2026-001 / Student@123; parent +91 98100 00006 signs in with an SMS code)`);
    console.log(`Console: ${DEMO_PLATFORM.email} / ${DEMO_PLATFORM.password}, authenticator key ${DEMO_PLATFORM.totp}`);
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
        `insert into schools (id, code, slug, name, board, plan_id, status, brand, address, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
         on conflict (code) do update set slug = excluded.slug, name = excluded.name, board = excluded.board, plan_id = excluded.plan_id,
           status = excluded.status, brand = excluded.brand, address = excluded.address, updated_at = now()`,
        [randomUUID(), s.code, s.slug, s.name, s.board, planIds.get(s.plan), s.status, JSON.stringify(s.brand), JSON.stringify(s.address)],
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
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
