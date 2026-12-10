import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";
import { schoolModules } from "@/server/core/platform/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { roles, userRoles } from "@/server/core/rbac/schema";
import { setSetting } from "@/server/core/settings";
import { grantConcession, listHeads, publishStructure, saveConcession, saveStructure, setStudentHead } from "@/server/modules/fees/setup";
import { collect, previewCollection } from "@/server/modules/fees/collect";
import { saveGateway, testGatewayAllowed } from "@/server/modules/fees/gateway";
import type { FeeActor } from "@/server/modules/fees/common";
import { rng } from "./data";

/**
 * Fees at St. Anthony's (Module 11): quarterly instalments for every class, transport for some,
 * sibling and staff-ward concessions, and the year's counter receipts so far. Most families are
 * up to date; some are behind on the October quarter. Aarav (7-B) has paid two quarters and is
 * overdue on the third, with a late fine; Diya has the sibling concession and is paid up.
 */
export async function seedFees(tx: Tx, s: { schoolId: string; sessionId: string; principalUserId: string; officeUserId: string; aaravId: string; diyaId: string }, today: string) {
  const rand = rng(20261210);
  await tx.insert(schoolModules).values({ schoolId: s.schoolId, moduleKey: "fees", enabled: true }).onConflictDoUpdate({ target: [schoolModules.schoolId, schoolModules.moduleKey], set: { enabled: true } });
  // Pooja Nair (office) also keeps the accounts: she collects at the counter
  const [accountant] = await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.schoolId, s.schoolId), eq(roles.systemKey, "accountant")));
  await tx.insert(userRoles).values({ schoolId: s.schoolId, userId: s.officeUserId, roleId: accountant.id }).onConflictDoNothing();
  const actor = async (userId: string, name: string): Promise<FeeActor> => ({ schoolId: s.schoolId, userId, name, perms: await loadPermissionSet(tx, s.schoolId, userId, s.sessionId) });
  const a = await actor(s.principalUserId, "Dr. Meera Kapoor");
  const counter = await actor(s.officeUserId, "Pooja Nair");

  await setSetting(tx, s.schoolId, "fees.receiptPrefix", "SAPS");
  await setSetting(tx, s.schoolId, "fees.lateFine", { mode: "per_day", amount: 10, graceDays: 5, max: 300 });
  await setSetting(tx, s.schoolId, "fees.reminderDaysBefore", 3);
  if (testGatewayAllowed()) await saveGateway(tx, a, { provider: "test", enabled: true });

  const heads = await listHeads(tx, s.schoolId);
  const head = (kind: string) => heads.find((h) => h.kind === kind)!.id;
  const sibling = await saveConcession(tx, a, null, { name: "Sibling concession", mode: "percent", value: 10, headIds: [head("tuition")] });
  const staffWard = await saveConcession(tx, a, null, { name: "Staff ward", mode: "percent", value: 50, headIds: [head("tuition")] });
  await saveConcession(tx, a, null, { name: "Merit scholarship", mode: "amount", value: 1000, headIds: [head("tuition")] });

  const [session] = await tx.select().from(academicSessions).where(eq(academicSessions.id, s.sessionId));
  const y = Number(session.startDate.slice(0, 4));
  const quarters = [
    { key: "q1", name: "April quarter", dueDate: `${y}-04-10` },
    { key: "q2", name: "July quarter", dueDate: `${y}-07-10` },
    { key: "q3", name: "October quarter", dueDate: `${y}-10-10` },
    { key: "q4", name: "January quarter", dueDate: `${y + 1}-01-10` },
  ];
  const cls = await tx.select().from(classes).where(eq(classes.schoolId, s.schoolId)).orderBy(asc(classes.displayOrder));
  for (const [n, c] of cls.entries()) {
    const tuition = 4500 + n * 300;
    await saveStructure(tx, a, s.sessionId, c.id, {
      instalments: quarters,
      amounts: [
        ...quarters.map((q) => ({ key: q.key, headId: head("tuition"), amount: tuition })),
        { key: "q1", headId: head("admission"), amount: 5000 },
        { key: "q1", headId: head("exam"), amount: 750 },
        { key: "q3", headId: head("exam"), amount: 750 },
        ...quarters.map((q) => ({ key: q.key, headId: head("transport"), amount: 2100 })),
      ],
      note: "As approved by the managing committee in March.",
    });
    await publishStructure(tx, a, s.sessionId, c.id);
  }

  // who is in school this year
  const pupils = await tx
    .select({ id: students.id })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .where(and(eq(enrollments.schoolId, s.schoolId), eq(enrollments.sessionId, s.sessionId), eq(enrollments.status, "active"), isNull(students.deletedAt)))
    .orderBy(asc(students.admissionNo));
  const ids = pupils.map((p) => p.id);
  // transport for a quarter of the school, and Aarav
  for (const id of ids) if (id === s.aaravId || rand() < 0.25) await setStudentHead(tx, a, s.sessionId, id, head("transport"), { on: true, amount: rand() < 0.2 ? 2700 : null, note: null });
  await grantConcession(tx, a, s.sessionId, s.diyaId, sibling.id, "Aarav's sister");
  for (const id of ids.filter((x) => x !== s.aaravId && x !== s.diyaId).filter(() => rand() < 0.03)) await grantConcession(tx, a, s.sessionId, id, staffWard.id, "Parent teaches here");

  // the year's receipts so far, in the order they came in
  const insts = await tx.execute<{ id: string; class_id: string; due_date: string }>(sql`
    select i.id, s.class_id, i.due_date::text from fee_instalments i join fee_structures s on s.id = i.structure_id
    where s.school_id = ${s.schoolId} and s.session_id = ${s.sessionId} order by i.due_date`);
  const classOf = new Map((await tx.execute<{ student_id: string; class_id: string }>(sql`
    select e.student_id, sc.class_id from enrollments e join sections sc on sc.id = e.section_id
    where e.school_id = ${s.schoolId} and e.session_id = ${s.sessionId} and e.status = 'active'`)).map((r) => [r.student_id, r.class_id]));
  const day = (iso: string, d: number) => {
    const t = new Date(`${iso}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + d);
    return t.toISOString().slice(0, 10);
  };
  type Plan = { studentId: string; instalmentId: string; paidOn: string; part: boolean };
  const plans: Plan[] = [];
  const odds = [0.96, 0.9, 0.68, 0.07];
  for (const id of ids) {
    const mine = insts.filter((i) => i.class_id === classOf.get(id));
    for (const [q, inst] of mine.entries()) {
      const forced = id === s.aaravId ? q < 2 : id === s.diyaId ? q < 3 : null;
      if (forced === false || (forced === null && rand() > odds[q])) break;
      // most pay in the week around the due date; a few late (and pay the fine), Q4 early
      const offset = q === 3 ? -Math.floor(rand() * 9) - 30 : rand() < 0.15 ? 6 + Math.floor(rand() * 14) : -7 + Math.floor(rand() * 11);
      const paidOn = q === 3 ? day(today, -1 - Math.floor(rand() * 8)) : day(inst.due_date, offset);
      if (paidOn > today) break;
      plans.push({ studentId: id, instalmentId: inst.id, paidOn, part: forced === null && q === 2 && rand() < 0.08 });
    }
  }
  plans.sort((x, y2) => x.paidOn.localeCompare(y2.paidOn));
  const modes = ["cash", "cash", "cash", "upi", "upi", "upi", "cheque", "bank", "card"] as const;
  let n = 0;
  for (const p of plans) {
    const { balance, fine } = await previewCollection(tx, s.schoolId, s.sessionId, p.studentId, [p.instalmentId], p.paidOn);
    const owed = balance + fine;
    if (owed <= 0) continue;
    const mode = modes[Math.floor(rand() * modes.length)];
    const amount = p.part ? Math.round(owed / 2 / 100) * 100 : owed;
    await collect(tx, counter, { studentId: p.studentId, sessionId: s.sessionId, instalmentIds: [p.instalmentId], amount, mode, reference: mode === "cheque" ? String(100000 + Math.floor(rand() * 899999)) : mode === "upi" ? `UPI${Math.floor(rand() * 1e10)}` : null, paidOn: p.paidOn }, today);
    n++;
  }

  // the receipts and alerts happened on their own days, not all at once today
  await tx.execute(sql`update fee_payments set created_at = (paid_on + time '10:30' + (random() * interval '6 hours')) at time zone 'Asia/Kolkata' where school_id = ${s.schoolId}`);
  await tx.execute(sql`
    update notifications n set created_at = p.created_at + interval '1 minute',
      read_at = case when p.created_at < now() - interval '2 days' then p.created_at + interval '3 hours' else null end
    from fee_payments p where n.school_id = ${s.schoolId} and n.type = 'fees.receipt' and n.data->>'paymentId' = p.id::text`);
  await tx.execute(sql`
    update notifications set created_at = (${`${y}-03-25`}::date + time '11:00') at time zone 'Asia/Kolkata', read_at = (${`${y}-03-25`}::date + time '19:00') at time zone 'Asia/Kolkata'
    where school_id = ${s.schoolId} and type = 'fees.structure'`);
  await tx.execute(sql`update fee_structures set published_at = (${`${y}-03-25`}::date + time '11:00') at time zone 'Asia/Kolkata' where school_id = ${s.schoolId}`);
  await tx.execute(sql`update notification_deliveries set status = 'skipped' where status = 'queued'`);
  return { classes: cls.length, receipts: n };
}
