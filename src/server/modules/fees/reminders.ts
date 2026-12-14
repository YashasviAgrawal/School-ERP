import { and, desc, eq, gte, inArray } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schools } from "@/server/core/platform/schema";
import { students } from "@/server/core/people/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getSetting } from "@/server/core/settings";
import { registerJob } from "@/server/jobs";
import { fmtDate, hourIn, todayISO } from "@/lib/dates";
import { duesFor, type DueInstalment } from "./dues";
import { tellParents } from "./collect";
import { feeAudit, need, rupees, type FeeActor } from "./common";
import { feeReminders } from "./schema";

const DAY = 86_400_000;
/** an overdue reminder goes in the first week after the due date, not for long-past instalments */
const OVERDUE_WINDOW_DAYS = 7;

function days(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

function message(firstName: string, d: DueInstalment, kind: "before" | "overdue") {
  const owed = d.balance + d.fine.owed;
  if (kind === "before")
    return {
      title: `Fee due ${fmtDate(d.dueDate, "dayMonth")}: ${rupees(owed)} for ${firstName}`,
      body: `${d.name}. Pay in the app or at the school office.`,
      hi: { title: `${fmtDate(d.dueDate, "dayMonth", "hi")} तक फ़ीस: ${firstName} के लिए ${rupees(owed)}`, body: `${d.name}। ऐप से या स्कूल कार्यालय में जमा करें।` },
      tone: "info" as const,
    };
  return {
    title: `Fee overdue: ${rupees(owed)} for ${firstName}`,
    body: `${d.name} was due ${fmtDate(d.dueDate, "dayMonth")}.${d.fine.owed ? ` Includes a late fine of ${rupees(d.fine.owed)}.` : ""} Pay in the app or at the school office.`,
    hi: { title: `फ़ीस बाकी: ${firstName} के लिए ${rupees(owed)}`, body: `${d.name} की अंतिम तिथि ${fmtDate(d.dueDate, "dayMonth", "hi")} थी।${d.fine.owed ? ` इसमें ${rupees(d.fine.owed)} विलंब शुल्क शामिल है।` : ""}` },
    tone: "warning" as const,
  };
}

/** Doc: parents hear about dues. Before the due date, and once the day after it is missed. */
export async function sendFeeReminders(now = new Date(), onlySchoolIds?: string[]) {
  const list = await withSystem((tx) =>
    tx
      .select({ id: schools.id, timeZone: schools.timeZone })
      .from(schools)
      .where(and(eq(schools.status, "active"), onlySchoolIds ? inArray(schools.id, onlySchoolIds) : undefined)),
  );
  let sent = 0;
  for (const s of list) {
    // daytime only: nobody wants a fee alert at night
    const hour = hourIn(s.timeZone, now);
    if (!onlySchoolIds && (hour < 9 || hour >= 20)) continue;
    sent += await withTenant({ schoolId: s.id }, async (tx) => {
      if (!(await loadEnabledModules(tx, s.id)).has("fees")) return 0;
      const session = await getCurrentSession(tx, s.id);
      if (!session) return 0;
      const [before, overdue] = await Promise.all([getSetting(tx, s.id, "fees.reminderDaysBefore"), getSetting(tx, s.id, "fees.overdueReminder")]);
      if (before <= 0 && !overdue) return 0;
      const today = todayISO(s.timeZone, now);
      const all = await duesFor(tx, s.id, session.id, { asOf: today });
      const names = all.size ? await tx.select({ id: students.id, firstName: students.firstName }).from(students).where(inArray(students.id, [...all.keys()])) : [];
      const first = new Map(names.map((n) => [n.id, n.firstName]));
      let n = 0;
      for (const dues of all.values()) {
        if (dues.structure !== "published") continue;
        for (const d of dues.instalments) {
          if (d.status === "paid") continue;
          const kind = d.status === "due" && before > 0 && days(today, d.dueDate) <= before ? "before" : d.status === "overdue" && overdue && days(d.dueDate, today) <= OVERDUE_WINDOW_DAYS ? "overdue" : null;
          if (!kind) continue;
          const [fresh] = await tx.insert(feeReminders).values({ schoolId: s.id, studentId: dues.studentId, instalmentId: d.id, kind }).onConflictDoNothing().returning();
          if (!fresh) continue;
          await tellParents(tx, s.id, dues.studentId, { type: "fees.reminder", ...message(first.get(dues.studentId) ?? "your child", d, kind), link: "/family/fees", data: { instalmentId: d.id } });
          n++;
        }
      }
      return n;
    });
  }
  return sent;
}

registerJob({ name: "fees.reminders", everyMinutes: 30, run: (now) => sendFeeReminders(now).then(() => undefined) });

/** The office reminds chosen students' parents now (the dues list). Once a day per student at most. */
export async function remindNow(tx: Tx, a: FeeActor, sessionId: string, studentIds: string[], today: string) {
  need(a, "fees.collect", "send fee reminders");
  const ids = [...new Set(studentIds)].slice(0, 500);
  if (!ids.length) return { sent: 0, skipped: 0 };
  const all = await duesFor(tx, a.schoolId, sessionId, { studentIds: ids, asOf: today });
  const recent = await tx
    .select({ studentId: feeReminders.studentId })
    .from(feeReminders)
    .where(and(eq(feeReminders.schoolId, a.schoolId), eq(feeReminders.kind, "manual"), inArray(feeReminders.studentId, ids), gte(feeReminders.createdAt, new Date(Date.now() - 20 * 3600_000))))
    .orderBy(desc(feeReminders.createdAt));
  const done = new Set(recent.map((r) => r.studentId));
  const names = await tx.select({ id: students.id, firstName: students.firstName }).from(students).where(inArray(students.id, ids));
  const first = new Map(names.map((n) => [n.id, n.firstName]));
  let sent = 0;
  let skipped = 0;
  for (const id of ids) {
    const dues = all.get(id);
    const owedNow = dues?.instalments.filter((d) => d.status === "overdue") ?? [];
    const d = owedNow[0] ?? dues?.next ?? null;
    if (!dues || !d || done.has(id) || dues.structure !== "published") {
      skipped++;
      continue;
    }
    const total = owedNow.length ? dues.totals.overdue : d.balance + d.fine.owed;
    const name = first.get(id) ?? "your child";
    const told = await tellParents(tx, a.schoolId, id, {
      type: "fees.reminder",
      title: owedNow.length ? `Fee overdue: ${rupees(total)} for ${name}` : `Fee due ${fmtDate(d.dueDate, "dayMonth")}: ${rupees(total)} for ${name}`,
      body: owedNow.length ? `${owedNow.map((x) => x.name).join(", ")}. A reminder from the school office.` : `${d.name}. A reminder from the school office.`,
      hi: { title: owedNow.length ? `फ़ीस बाकी: ${name} के लिए ${rupees(total)}` : `फ़ीस: ${name} के लिए ${rupees(total)}`, body: "स्कूल कार्यालय से याद दिलाना।" },
      tone: owedNow.length ? "warning" : "info",
      link: "/family/fees",
      data: { instalmentId: d.id },
    });
    if (!told) {
      skipped++;
      continue;
    }
    await tx.insert(feeReminders).values({ schoolId: a.schoolId, studentId: id, instalmentId: d.id, kind: "manual", sentBy: a.userId });
    sent++;
  }
  if (sent) await feeAudit(tx, a, "admin", "fees.reminded", "school", a.schoolId, `Sent fee reminders to the parents of ${sent} student${sent === 1 ? "" : "s"}`);
  return { sent, skipped };
}
