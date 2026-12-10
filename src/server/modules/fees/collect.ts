import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { getSetting } from "@/server/core/settings";
import { notify } from "@/server/core/notifications";
import { isISODate } from "@/lib/dates";
import { photoSrc } from "@/server/core/files";
import { allocate, studentDues } from "./dues";
import { fineHeadId } from "./setup";
import { COUNTER_MODES, feeAudit, MODE_LABEL, need, rupees, type FeeActor } from "./common";
import { feeFineWaivers, feeHeads, feeInstalments, feePaymentLines, feePayments, feeReceiptCounters, type PaymentMode } from "./schema";

/* -------------------------------------------------------- receipt numbers */

/** The next receipt number for the session, e.g. STANTHONY/2026-27/00042. No gaps: it rolls back with the payment. */
async function nextReceiptNo(tx: Tx, schoolId: string, sessionId: string) {
  const [row] = await tx
    .insert(feeReceiptCounters)
    .values({ schoolId, sessionId, lastNo: 1 })
    .onConflictDoUpdate({ target: [feeReceiptCounters.schoolId, feeReceiptCounters.sessionId], set: { lastNo: sql`${feeReceiptCounters.lastNo} + 1` } })
    .returning();
  const [[school], [session], prefix] = await Promise.all([
    tx.select({ code: schools.code }).from(schools).where(eq(schools.id, schoolId)),
    tx.select({ name: academicSessions.name }).from(academicSessions).where(eq(academicSessions.id, sessionId)),
    getSetting(tx, schoolId, "fees.receiptPrefix"),
  ]);
  const head = (prefix || school?.code || "RCPT").replace(/[^A-Za-z0-9-]/g, "").toUpperCase() || "RCPT";
  const year = (session?.name ?? "").replace(/[^0-9A-Za-z-]/g, "") || "S";
  return `${head}/${year}/${String(row.lastNo).padStart(5, "0")}`;
}

/* ---------------------------------------------------------------- record */

export type NewPayment = {
  schoolId: string;
  sessionId: string;
  studentId: string;
  lines: { instalmentId: string; headId: string; amount: number }[];
  mode: PaymentMode;
  reference?: string | null;
  paidOn: string;
  source: "counter" | "online";
  orderId?: string | null;
  note?: string | null;
  by: { userId: string | null; name: string; ip?: string | null };
};

/** Every receipt, from the counter or online, is written here: one number, the lines, the audit entry and the parent's alert. */
export async function recordPayment(tx: Tx, p: NewPayment) {
  const lines = p.lines.filter((l) => l.amount > 0);
  const amount = lines.reduce((s, l) => s + l.amount, 0);
  if (amount <= 0) throw Errors.validation("Nothing to receive.");
  const receiptNo = await nextReceiptNo(tx, p.schoolId, p.sessionId);
  const [pay] = await tx
    .insert(feePayments)
    .values({
      schoolId: p.schoolId,
      sessionId: p.sessionId,
      studentId: p.studentId,
      receiptNo,
      amount,
      mode: p.mode,
      reference: p.reference?.trim() || null,
      paidOn: p.paidOn,
      source: p.source,
      orderId: p.orderId ?? null,
      note: p.note?.trim() || null,
      collectedBy: p.by.userId,
      collectedByName: p.by.name,
    })
    .returning();
  await tx.insert(feePaymentLines).values(lines.map((l) => ({ schoolId: p.schoolId, paymentId: pay.id, ...l })));
  const [st] = await tx.select({ firstName: students.firstName, lastName: students.lastName }).from(students).where(eq(students.id, p.studentId));
  const name = [st?.firstName, st?.lastName].filter(Boolean).join(" ");
  await feeAudit(tx, { schoolId: p.schoolId, userId: p.by.userId, name: p.by.name, ip: p.by.ip }, p.source === "online" ? "family" : "admin", "fees.received", "fee_payment", pay.id, `Receipt ${receiptNo}: ${rupees(amount)} from ${name} (${MODE_LABEL[p.mode]})`);
  await tellParents(tx, p.schoolId, p.studentId, {
    type: "fees.receipt",
    title: `Fee received: ${rupees(amount)} for ${st?.firstName ?? "your child"}`,
    body: `Receipt ${receiptNo} · ${MODE_LABEL[p.mode]}. Thank you.`,
    hi: { title: `फ़ीस मिल गई: ${st?.firstName ?? ""} के लिए ${rupees(amount)}`, body: `रसीद ${receiptNo}। धन्यवाद।` },
    tone: "success",
    link: `/family/fees/receipts/${pay.id}`,
    data: { paymentId: pay.id },
    // proof the money reached the school: it comes through even with fee alerts muted
    important: true,
  });
  return pay;
}

export async function tellParents(tx: Tx, schoolId: string, studentId: string, n: { type: string; title: string; body: string; hi: { title: string; body: string }; tone: "info" | "success" | "warning" | "danger"; link: string; data?: Record<string, unknown>; important?: boolean }) {
  const parents = await tx
    .select({ userId: guardianLinks.userId })
    .from(guardianLinks)
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.studentId, studentId), eq(guardianLinks.active, true)));
  if (!parents.length) return 0;
  await notify(tx, schoolId, parents.map((x) => ({ userId: x.userId, studentId })), { audience: "family", ...n });
  return parents.length;
}

/* ---------------------------------------------------------------- counter */

const collectInput = z.object({
  studentId: z.string().uuid(),
  sessionId: z.string().uuid(),
  instalmentIds: z.array(z.string().uuid()).min(1, "Pick what is being paid for.").max(24),
  amount: z.number().int("Amounts are in whole rupees.").min(1, "Enter the amount received."),
  mode: z.enum(COUNTER_MODES),
  reference: z.string().trim().max(60).nullish(),
  paidOn: z.string().refine((v) => isISODate(v), "Pick the date the money came in."),
  note: z.string().trim().max(300).nullish(),
  /** let the late fine on these instalments go (needs fees.concession) */
  waiveFine: z.object({ reason: z.string().trim().min(3, "Say why the fine is waived.").max(200) }).nullish(),
});
export type CollectInput = z.input<typeof collectInput>;

/** What the counter will receive for the chosen instalments: due today, with fines. */
export async function previewCollection(tx: Tx, schoolId: string, sessionId: string, studentId: string, instalmentIds: string[], asOf: string) {
  const dues = await studentDues(tx, schoolId, studentId, sessionId, asOf);
  if (!dues) throw Errors.notFound("Student fees");
  const pick = new Set(instalmentIds);
  const chosen = dues.instalments.filter((d) => pick.has(d.id));
  return { dues, balance: chosen.reduce((s, d) => s + d.balance, 0), fine: chosen.reduce((s, d) => s + d.fine.owed, 0) };
}

export async function collect(tx: Tx, a: FeeActor, raw: CollectInput, today: string) {
  need(a, "fees.collect", "collect fees");
  const input = parseInput(collectInput, raw);
  if (input.paidOn > today) throw Errors.validation("The payment date can't be in the future.");
  if (input.mode === "cheque" && !input.reference) throw Errors.validation("Enter the cheque number.");
  if (input.waiveFine) need(a, "fees.concession", "waive late fines");
  const dues = await studentDues(tx, a.schoolId, input.studentId, input.sessionId, input.paidOn);
  if (!dues || !dues.instalments.length) throw Errors.validation("This student has no fees set for that session yet.");
  const pick = new Set(input.instalmentIds);
  const chosen = dues.instalments.filter((d) => pick.has(d.id));
  if (chosen.length !== pick.size) throw Errors.validation("Pick instalments from this student's fees.");
  const fineHead = await fineHeadId(tx, a.schoolId);
  const skipFine = new Set<string>();
  if (input.waiveFine) {
    for (const d of chosen) {
      if (d.fine.owed <= 0) continue;
      await tx.insert(feeFineWaivers).values({ schoolId: a.schoolId, studentId: input.studentId, instalmentId: d.id, amount: d.fine.owed, reason: input.waiveFine.reason, waivedBy: a.userId, waivedByName: a.name });
      await feeAudit(tx, a, "admin", "fees.fine_waived", "student", input.studentId, `Waived the ${rupees(d.fine.owed)} late fine on ${d.name}`, { reason: input.waiveFine.reason });
      skipFine.add(d.id);
    }
  }
  const owed = chosen.reduce((s, d) => s + d.balance + (skipFine.has(d.id) ? 0 : d.fine.owed), 0);
  if (owed <= 0) throw Errors.conflict("NOTHING_DUE", "Those instalments are already paid.");
  if (input.amount > owed) throw Errors.validation(`That is more than is due for these instalments (${rupees(owed)}). Pick more instalments to take an advance.`);
  const { lines } = allocate(dues, input.instalmentIds, input.amount, fineHead, { skipFine });
  const pay = await recordPayment(tx, {
    schoolId: a.schoolId,
    sessionId: input.sessionId,
    studentId: input.studentId,
    lines,
    mode: input.mode,
    reference: input.reference,
    paidOn: input.paidOn,
    source: "counter",
    note: input.note,
    by: { userId: a.userId, name: a.name, ip: a.ip },
  });
  return { id: pay.id, receiptNo: pay.receiptNo, amount: pay.amount };
}

/** Cancel a wrong receipt (a bounced cheque, a wrong student). It keeps its number and shows as cancelled. */
export async function cancelReceipt(tx: Tx, a: FeeActor, paymentId: string, reason: string) {
  need(a, "fees.cancel", "cancel receipts");
  const why = reason.trim();
  if (why.length < 3) throw Errors.validation("Say why the receipt is being cancelled.");
  const [p] = await tx.select().from(feePayments).where(and(eq(feePayments.schoolId, a.schoolId), eq(feePayments.id, paymentId))).for("update");
  if (!p) throw Errors.notFound("Receipt");
  if (p.status === "cancelled") throw Errors.conflict("ALREADY_CANCELLED", "This receipt is already cancelled.");
  await tx.update(feePayments).set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: a.userId, cancelledByName: a.name, cancelReason: why.slice(0, 300) }).where(eq(feePayments.id, p.id));
  await feeAudit(tx, a, "admin", "fees.receipt_cancelled", "fee_payment", p.id, `Cancelled receipt ${p.receiptNo} (${rupees(p.amount)})`, { reason: why });
  const [st] = await tx.select({ firstName: students.firstName }).from(students).where(eq(students.id, p.studentId));
  await tellParents(tx, a.schoolId, p.studentId, {
    type: "fees.receipt_cancelled",
    title: `Receipt ${p.receiptNo} was cancelled`,
    body: `${rupees(p.amount)} for ${st?.firstName ?? "your child"}. ${why}`,
    hi: { title: `रसीद ${p.receiptNo} रद्द की गई`, body: `${st?.firstName ?? ""} के लिए ${rupees(p.amount)}। ${why}` },
    tone: "warning",
    link: `/family/fees/receipts/${p.id}`,
    data: { paymentId: p.id },
    important: true,
  });
  return { ok: true };
}

/* ---------------------------------------------------------------- reading */

/** One receipt with everything printed on it. */
export async function receiptDetail(tx: Tx, schoolId: string, paymentId: string) {
  const [p] = await tx
    .select({
      p: feePayments,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNo: students.admissionNo,
      session: academicSessions.name,
    })
    .from(feePayments)
    .innerJoin(students, eq(students.id, feePayments.studentId))
    .innerJoin(academicSessions, eq(academicSessions.id, feePayments.sessionId))
    .where(and(eq(feePayments.schoolId, schoolId), eq(feePayments.id, paymentId)));
  if (!p) throw Errors.notFound("Receipt");
  const [lines, place, [school]] = await Promise.all([
    tx
      .select({ amount: feePaymentLines.amount, instalment: feeInstalments.name, dueDate: feeInstalments.dueDate, head: feeHeads.name, kind: feeHeads.kind, sortOrder: feeHeads.sortOrder })
      .from(feePaymentLines)
      .innerJoin(feeInstalments, eq(feeInstalments.id, feePaymentLines.instalmentId))
      .innerJoin(feeHeads, eq(feeHeads.id, feePaymentLines.headId))
      .where(eq(feePaymentLines.paymentId, paymentId))
      .orderBy(asc(feeInstalments.dueDate), asc(feeHeads.sortOrder)),
    tx
      .select({ className: classes.name, classShort: classes.shortName, section: sections.name })
      .from(enrollments)
      .innerJoin(sections, eq(sections.id, enrollments.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(enrollments.studentId, p.p.studentId), eq(enrollments.sessionId, p.p.sessionId)))
      .orderBy(desc(enrollments.fromDate))
      .limit(1),
    tx.select().from(schools).where(eq(schools.id, schoolId)),
  ]);
  return {
    ...p.p,
    student: { name: [p.firstName, p.lastName].filter(Boolean).join(" "), firstName: p.firstName, admissionNo: p.admissionNo, classLabel: place[0] ? `${place[0].className}-${place[0].section}` : null, shortLabel: place[0] ? `${place[0].classShort}-${place[0].section}` : null },
    session: p.session,
    lines,
    school: { name: school.name, code: school.code, addressLine: school.addressLine, city: school.city, state: school.state, pincode: school.pincode, phone: school.phone, email: school.email, brandColor: school.brandColor, logoUrl: school.logoUrl },
  };
}
export type ReceiptDetail = Awaited<ReturnType<typeof receiptDetail>>;

export type ReceiptFilter = { from?: string; to?: string; mode?: PaymentMode; status?: "paid" | "cancelled"; q?: string; studentId?: string; sessionId?: string };

function receiptWhere(schoolId: string, f: ReceiptFilter) {
  const conds: (SQL | undefined)[] = [eq(feePayments.schoolId, schoolId)];
  if (f.from) conds.push(gte(feePayments.paidOn, f.from));
  if (f.to) conds.push(lte(feePayments.paidOn, f.to));
  if (f.mode) conds.push(eq(feePayments.mode, f.mode));
  if (f.status) conds.push(eq(feePayments.status, f.status));
  if (f.studentId) conds.push(eq(feePayments.studentId, f.studentId));
  if (f.sessionId) conds.push(eq(feePayments.sessionId, f.sessionId));
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    conds.push(or(ilike(feePayments.receiptNo, like), ilike(students.firstName, like), ilike(students.lastName, like), ilike(students.admissionNo, like)));
  }
  return and(...conds);
}

export async function listReceipts(tx: Tx, schoolId: string, f: ReceiptFilter, limit = 200) {
  const rows = await tx
    .select({ p: feePayments, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, photoUrl: students.photoUrl })
    .from(feePayments)
    .innerJoin(students, eq(students.id, feePayments.studentId))
    .where(receiptWhere(schoolId, f))
    .orderBy(desc(feePayments.paidOn), desc(feePayments.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r.p, student: { name: [r.firstName, r.lastName].filter(Boolean).join(" "), admissionNo: r.admissionNo, photoUrl: photoSrc(r.photoUrl) } }));
}
export type ReceiptRow = Awaited<ReturnType<typeof listReceipts>>[number];

/** Money in over a period: by mode and by who collected it (cancelled receipts left out). */
export async function collectionSummary(tx: Tx, schoolId: string, from: string, to: string) {
  const where = and(eq(feePayments.schoolId, schoolId), eq(feePayments.status, "paid"), gte(feePayments.paidOn, from), lte(feePayments.paidOn, to));
  // parents paying online are one line, not one per parent
  const who = sql<string>`case when ${feePayments.source} = 'online' then 'Online payments' else ${feePayments.collectedByName} end`;
  const [byMode, byWho, [all]] = await Promise.all([
    tx.select({ mode: feePayments.mode, total: sql<number>`coalesce(sum(${feePayments.amount}), 0)::int`, n: count() }).from(feePayments).where(where).groupBy(feePayments.mode),
    tx
      .select({ name: who, total: sql<number>`coalesce(sum(${feePayments.amount}), 0)::int`, n: count() })
      .from(feePayments)
      .where(where)
      .groupBy(who),
    tx.select({ total: sql<number>`coalesce(sum(${feePayments.amount}), 0)::int`, n: count() }).from(feePayments).where(where),
  ]);
  return { total: Number(all.total), count: all.n, byMode: byMode.map((m) => ({ ...m, total: Number(m.total) })).sort((x, y) => y.total - x.total), byWho: byWho.map((w) => ({ ...w, total: Number(w.total) })).sort((x, y) => y.total - x.total) };
}

/** Students to pick at the counter: by name, admission number or a guardian's mobile. */
export async function findStudents(tx: Tx, schoolId: string, sessionId: string, q: string, limit = 12) {
  const term = q.trim().replace(/[%_]/g, "");
  if (term.length < 2) return [];
  const like = `%${term}%`;
  const digits = term.replace(/\D/g, "");
  const rows = await tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, photoUrl: students.photoUrl, className: classes.name, section: sections.name })
    .from(students)
    .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")))
    .leftJoin(sections, eq(sections.id, enrollments.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .where(
      and(
        eq(students.schoolId, schoolId),
        isNull(students.deletedAt),
        or(
          ilike(students.firstName, like),
          ilike(students.lastName, like),
          ilike(students.admissionNo, like),
          sql`(${students.firstName} || ' ' || coalesce(${students.lastName}, '')) ilike ${like}`,
          digits.length >= 6
            ? inArray(
                students.id,
                tx
                  .select({ id: guardianLinks.studentId })
                  .from(guardianLinks)
                  .innerJoin(users, eq(users.id, guardianLinks.userId))
                  .where(and(eq(guardianLinks.schoolId, schoolId), ilike(users.mobile, `%${digits}%`))),
              )
            : undefined,
        ),
      ),
    )
    .orderBy(asc(students.firstName))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, name: [r.firstName, r.lastName].filter(Boolean).join(" "), admissionNo: r.admissionNo, photoUrl: photoSrc(r.photoUrl), classLabel: r.className ? `${r.className}-${r.section}` : null }));
}
