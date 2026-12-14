import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { subjects, teacherAssignments } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { notify } from "@/server/core/notifications";
import type { SeededSchool } from "./core";
import { seedCalendarAndAttendance } from "./attendance";
import { seedTimetableAndDiary } from "./timetable";
import { seedAssessments } from "./assessments";
import { seedCommunication } from "./communication";
import { seedPastYear } from "./past-year";
import { setSetting } from "@/server/core/settings";
import { setPassword } from "@/server/core/identity/student-login";
import { todayISO } from "@/lib/dates";
import { seedFees } from "./fees";

export type SeedContext = {
  a: SeededSchool;
  b: SeededSchool;
  family: Record<"aarav" | "diya" | "kabir" | "ishaan", { id: string }>;
};

/** Make the demo teacher (Neha Sharma, EMP010) class teacher of 7-B and Maths teacher of 6–8. */
async function demoTeacherFixups(tx: Tx, a: SeededSchool) {
  const neha = a.staffByEmp.get("EMP010")!.staffId;
  const s7b = a.sectionsByLabel.get("7-B")!.id;
  const [ct7b] = await tx.select().from(teacherAssignments).where(and(eq(teacherAssignments.sectionId, s7b), isNull(teacherAssignments.subjectId)));
  const nehaCts = await tx
    .select()
    .from(teacherAssignments)
    .where(and(eq(teacherAssignments.staffId, neha), isNull(teacherAssignments.subjectId), eq(teacherAssignments.sessionId, a.currentSessionId)));
  if (ct7b && ct7b.staffId !== neha) {
    // Neha hands her other class-teacher sections to 7-B's previous class teacher.
    for (const row of nehaCts) await tx.update(teacherAssignments).set({ staffId: ct7b.staffId }).where(eq(teacherAssignments.id, row.id));
    await tx.update(teacherAssignments).set({ staffId: neha }).where(eq(teacherAssignments.id, ct7b.id));
  }
  const maths = ["6-A", "6-B", "7-A", "7-B", "8-A", "8-B"].map((l) => a.sectionsByLabel.get(l)!.id);
  const mathSubjects = await tx
    .select({ id: subjects.id })
    .from(subjects)
    .where(and(eq(subjects.sessionId, a.currentSessionId), eq(subjects.name, "Mathematics")));
  const mathIds = mathSubjects.map((m) => m.id);
  // Hand Neha's other subject classes to a colleague so the demo story stays simple.
  const colleague = a.staffByEmp.get("EMP011")!.staffId;
  const others = await tx
    .select({ id: teacherAssignments.id, sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId })
    .from(teacherAssignments)
    .where(and(eq(teacherAssignments.staffId, neha), eq(teacherAssignments.sessionId, a.currentSessionId)));
  for (const r of others) {
    if (!r.subjectId) continue;
    if (maths.includes(r.sectionId) && mathIds.includes(r.subjectId)) continue;
    await tx.update(teacherAssignments).set({ staffId: colleague }).where(eq(teacherAssignments.id, r.id));
  }
  await tx
    .update(teacherAssignments)
    .set({ staffId: neha })
    .where(and(inArray(teacherAssignments.sectionId, maths), inArray(teacherAssignments.subjectId, mathIds)));
}

/** A friendly first alert in each demo inbox; feature modules add real ones through events. */
async function welcomeNotifications(tx: Tx, ctx: SeedContext) {
  const [anita] = await tx.select().from(users).where(eq(users.mobile, "9200000001"));
  if (anita) {
    await notify(tx, ctx.a.id, [{ userId: anita.id }], {
      audience: "family",
      type: "welcome",
      title: "Welcome to St. Anthony's on VPS",
      body: "Attendance, homework, notices and results for Aarav and Diya will appear here.",
      tone: "success",
      link: "/family",
    });
    await notify(tx, ctx.b.id, [{ userId: anita.id }], {
      audience: "family",
      type: "welcome",
      title: "Welcome to Green Valley on VPS",
      body: "Kabir's school updates will appear here.",
      tone: "success",
      link: "/family",
    });
  }
  const neha = ctx.a.staffByEmp.get("EMP010")!;
  await notify(tx, ctx.a.id, [{ userId: neha.userId }], {
    audience: "teacher",
    type: "welcome",
    title: "You're class teacher of 7-B",
    body: "Mark attendance from Home each morning. You also teach Maths to 6-A to 8-B.",
    tone: "info",
    link: "/teacher",
  });
  const principal = ctx.a.staffByEmp.get("EMP001")!;
  await notify(tx, ctx.a.id, [{ userId: principal.userId }], {
    audience: "admin",
    type: "security.login",
    title: "Admin panel ready",
    body: "Review roles & permissions before inviting your staff.",
    tone: "info",
    link: "/admin",
  });
}

/** Feature modules add their demo data here (attendance history, timetable, diary…). */
export async function runModuleSeeds(tx: Tx, ctx: SeedContext) {
  await demoTeacherFixups(tx, ctx.a);
  await seedCalendarAndAttendance(tx, ctx.a, ctx.b);
  await seedTimetableAndDiary(tx, ctx.a, ctx.b);
  await seedAssessments(tx, ctx.a);
  await seedCommunication(tx, ctx.a, ctx.family);
  await welcomeNotifications(tx, ctx);
  await seedPastYear(tx, ctx);
  await seedStudentLogin(tx, ctx);
  await seedFees(tx, { schoolId: ctx.a.id, sessionId: ctx.a.currentSessionId, principalUserId: ctx.a.staffByEmp.get("EMP001")!.userId, officeUserId: ctx.a.staffByEmp.get("EMP003")!.userId, aaravId: ctx.family.aarav.id, diyaId: ctx.family.diya.id }, todayISO());
}

/**
 * St. Anthony's allows student login from Class 6, and Anita has set one up for Aarav (7-B):
 * admission number SA140901, password Aarav2026. Green Valley keeps it off.
 */
async function seedStudentLogin(tx: Tx, ctx: SeedContext) {
  await setSetting(tx, ctx.a.id, "auth.studentLogin", true);
  await setSetting(tx, ctx.a.id, "auth.studentLoginFrom", "middle");
  const [anita] = await tx.select().from(users).where(eq(users.mobile, "9200000001"));
  await setPassword(tx, { userId: anita.id, name: anita.name, surface: "family" }, ctx.a.id, ctx.family.aarav.id, "Aarav2026");
}
