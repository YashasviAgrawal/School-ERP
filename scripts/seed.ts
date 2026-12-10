/**
 * Demo data: the VPS team, two schools (St. Anthony's — premium, Green Valley — standard),
 * last year's closed session + the current one, staff with roles and assignments,
 * ~400 students with parents (siblings linked), and a parent with children in both schools.
 * Runs in platform scope as the app role, so it also proves the app role's privileges.
 */
import "dotenv/config";
import "@/server/bootstrap";
import { sqlClient } from "@/server/db/client";
import { withSystem } from "@/server/db/tenant";
import { drainOutbox } from "@/server/core/events/dispatcher";
import { schools } from "@/server/core/platform/schema";
import { seedDemoFamily, seedPlatform, seedSchool } from "./seed/core";
import { runModuleSeeds } from "./seed/modules";
import { settleCommunicationAlerts } from "./seed/communication";

const T = (emp: string, name: string, mobile: string, subjects: string[], designation = "Teacher") =>
  ({ emp, name, mobile, designation, role: "teacher" as const, subjects });

async function main() {
  const existing = await withSystem((tx) => tx.select({ id: schools.id }).from(schools).limit(1));
  if (existing.length) {
    console.log("Database already has data. Run `npm run db:reset` for a fresh seed.");
    await sqlClient.end();
    return;
  }
  console.time("seed");
  const result = await withSystem(async (tx) => {
    await seedPlatform(tx);
    const a = await seedSchool(tx, {
      name: "St. Anthony's Public School",
      shortName: "St. Anthony's",
      code: "STANTHONY",
      board: "CBSE",
      city: "Lucknow",
      state: "Uttar Pradesh",
      brandColor: "#2952e3",
      planKey: "premium",
      status: "active",
      classOrders: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
      sectionsPerClass: (o) => (o <= 3 ? ["A"] : ["A", "B"]),
      studentsPerSection: [12, 16],
      admissionPrefix: "SA",
      staff: [
        { emp: "EMP001", name: "Dr. Meera Kapoor", mobile: "9100000001", email: "principal@stanthony.edu.in", designation: "Principal", role: "principal" },
        { emp: "EMP002", name: "Sanjay Mehta", mobile: "9100000002", email: "admin@stanthony.edu.in", designation: "School Administrator", role: "school_admin" },
        { emp: "EMP003", name: "Pooja Nair", mobile: "9100000003", email: "office@stanthony.edu.in", designation: "Office Executive", role: "office_staff" },
        T("EMP010", "Neha Sharma", "9100000010", ["Mathematics", "Numbers"], "Senior Teacher"),
        T("EMP011", "Rahul Verma", "9100000011", ["Science", "EVS"]),
        T("EMP012", "Anjali Srivastava", "9100000012", ["English"]),
        T("EMP013", "Vikram Singh", "9100000013", ["Hindi", "Sanskrit"]),
        T("EMP014", "Farah Khan", "9100000014", ["Social Science", "EVS"]),
        T("EMP015", "Arun Pandey", "9100000015", ["Mathematics"]),
        T("EMP016", "Ritika Bansal", "9100000016", ["Computer"]),
        T("EMP017", "Suresh Tiwari", "9100000017", ["Science"]),
        T("EMP018", "Kavya Iyer", "9100000018", ["English", "Art"]),
        T("EMP019", "Manish Yadav", "9100000019", ["Hindi"]),
        T("EMP020", "Shalini Joshi", "9100000020", ["Art", "EVS", "Numbers"]),
        T("EMP021", "Deepak Chauhan", "9100000021", ["Social Science"]),
        T("EMP022", "Priyanka Das", "9100000022", ["English", "Numbers"]),
        T("EMP023", "Alok Mishra", "9100000023", ["Mathematics", "Computer"]),
      ],
    });
    const b = await seedSchool(tx, {
      name: "Green Valley Academy",
      shortName: "Green Valley",
      code: "GREENVALLEY",
      board: "State",
      city: "Jaipur",
      state: "Rajasthan",
      brandColor: "#0f8a5f",
      planKey: "standard",
      status: "active",
      classOrders: [4, 5, 6, 7, 8, 9, 10, 11],
      sectionsPerClass: () => ["A"],
      studentsPerSection: [10, 14],
      admissionPrefix: "GV",
      staff: [
        { emp: "GV001", name: "Kavita Joshi", mobile: "9300000001", email: "principal@greenvalley.edu.in", designation: "Principal", role: "principal" },
        { emp: "GV002", name: "Harish Meena", mobile: "9300000002", email: "admin@greenvalley.edu.in", designation: "Administrator", role: "school_admin" },
        T("GV010", "Rahul Verma", "9100000011", ["Science", "EVS"]),
        T("GV011", "Sunita Rathore", "9300000011", ["Mathematics"]),
        T("GV012", "Imran Qureshi", "9300000012", ["English"]),
        T("GV013", "Geeta Sharma", "9300000013", ["Hindi", "Sanskrit"]),
        T("GV014", "Mohan Lal", "9300000014", ["Social Science", "EVS"]),
        T("GV015", "Neelam Saini", "9300000015", ["Computer", "Art"]),
      ],
    });
    const family = await seedDemoFamily(tx, a, b);
    await runModuleSeeds(tx, { a, b, family });
    return { a, b };
  });
  // what the seed set off (calendar entries for tests and papers, notifications to families)
  while (await drainOutbox(500));
  await withSystem(settleCommunicationAlerts);
  console.timeEnd("seed");
  console.log(`✓ Seeded ${result.a.code} and ${result.b.code}`);
  await sqlClient.end();
}

main().catch(async (err) => {
  console.error(err);
  await sqlClient.end();
  process.exit(1);
});
