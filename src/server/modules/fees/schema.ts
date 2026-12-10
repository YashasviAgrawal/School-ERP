import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { academicSessions, classes } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";

/**
 * Module 11, Fees (doc: "fee heads (tuition, transport, admission, exam, late fine),
 * structures per class, concessions, instalments, online payment and receipts. It plugs
 * in as one more module on the same spine (student enrollment for a session)").
 * Amounts are whole rupees.
 */

export const FEE_HEAD_KINDS = ["tuition", "transport", "admission", "exam", "late_fine", "other"] as const;
export type FeeHeadKind = (typeof FEE_HEAD_KINDS)[number];

/** Who a head is charged to: every student, new admissions only, or students the office adds (transport). */
export const FEE_HEAD_APPLIES = ["all", "new_admissions", "opted"] as const;
export type FeeHeadApplies = (typeof FEE_HEAD_APPLIES)[number];

export const PAYMENT_MODES = ["cash", "cheque", "upi", "card", "bank", "online"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Defined once for the school and reused every year, like classes. */
export const feeHeads = pgTable(
  "fee_heads",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    kind: text({ enum: FEE_HEAD_KINDS }).notNull(),
    applies: text({ enum: FEE_HEAD_APPLIES }).notNull().default("all"),
    sortOrder: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("fee_heads_school_id_uq").on(t.schoolId, t.id),
    unique("fee_heads_name_uq").on(t.schoolId, t.name),
    // the late fine is worked out by the system, so a school has exactly one
    uniqueIndex("fee_heads_one_late_fine").on(t.schoolId).where(sql`kind = 'late_fine'`),
  ],
);

/** One class's fees for one session: instalments down the top, heads down the side. */
export const feeStructures = pgTable(
  "fee_structures",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    classId: uuid().notNull(),
    status: text({ enum: ["draft", "published"] })
      .notNull()
      .default("draft"),
    publishedAt: timestamp({ withTimezone: true }),
    publishedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    note: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("fee_structures_school_id_uq").on(t.schoolId, t.id),
    unique("fee_structures_class_uq").on(t.sessionId, t.classId),
    tenantFk("fk_fee_structures_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_fee_structures_class", t.schoolId, t.classId, classes.schoolId, classes.id),
  ],
);

export const feeInstalments = pgTable(
  "fee_instalments",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    structureId: uuid().notNull(),
    name: text().notNull(),
    dueDate: date().notNull(),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("fee_instalments_school_id_uq").on(t.schoolId, t.id),
    index("fee_instalments_structure_idx").on(t.structureId, t.dueDate),
    tenantFk("fk_fee_instalments_structure", t.schoolId, t.structureId, feeStructures.schoolId, feeStructures.id),
  ],
);

/** One cell of the grid: what a head costs in one instalment. */
export const feeAmounts = pgTable(
  "fee_amounts",
  {
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    structureId: uuid().notNull(),
    instalmentId: uuid().notNull(),
    headId: uuid().notNull(),
    amount: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.instalmentId, t.headId] }),
    index("fee_amounts_structure_idx").on(t.structureId),
    check("fee_amounts_positive", sql`${t.amount} > 0`),
    tenantFk("fk_fee_amounts_structure", t.schoolId, t.structureId, feeStructures.schoolId, feeStructures.id),
    tenantFk("fk_fee_amounts_instalment", t.schoolId, t.instalmentId, feeInstalments.schoolId, feeInstalments.id),
    tenantFk("fk_fee_amounts_head", t.schoolId, t.headId, feeHeads.schoolId, feeHeads.id, "no action"),
  ],
);

/**
 * A head the office added for one student (transport, hostel), optionally at the
 * student's own amount per instalment (a farther bus stop costs more).
 */
export const feeStudentHeads = pgTable(
  "fee_student_heads",
  {
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    studentId: uuid().notNull(),
    headId: uuid().notNull(),
    amount: integer(),
    note: text(),
    addedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.studentId, t.headId] }),
    check("fee_student_heads_amount", sql`${t.amount} IS NULL OR ${t.amount} >= 0`),
    tenantFk("fk_fee_student_heads_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_fee_student_heads_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_fee_student_heads_head", t.schoolId, t.headId, feeHeads.schoolId, feeHeads.id, "no action"),
  ],
);

/** A kind of concession the school gives (sibling, staff ward, merit, RTE): a percentage or a fixed amount per instalment. */
export const feeConcessions = pgTable(
  "fee_concessions",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    mode: text({ enum: ["percent", "amount"] }).notNull(),
    value: integer().notNull(),
    /** the heads it reduces; empty means every head */
    headIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("fee_concessions_school_id_uq").on(t.schoolId, t.id),
    unique("fee_concessions_name_uq").on(t.schoolId, t.name),
    check("fee_concessions_value", sql`${t.value} > 0 AND (${t.mode} = 'amount' OR ${t.value} <= 100)`),
  ],
);

/** A concession given to one student for one session. */
export const feeStudentConcessions = pgTable(
  "fee_student_concessions",
  {
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    studentId: uuid().notNull(),
    concessionId: uuid().notNull(),
    note: text(),
    grantedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    grantedByName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.studentId, t.concessionId] }),
    tenantFk("fk_fee_sc_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_fee_sc_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_fee_sc_concession", t.schoolId, t.concessionId, feeConcessions.schoolId, feeConcessions.id, "no action"),
  ],
);

/**
 * Money received, one row per receipt. Receipts are never deleted: a wrong one is
 * cancelled with a reason and keeps its number.
 */
export const feePayments = pgTable(
  "fee_payments",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    studentId: uuid().notNull(),
    receiptNo: text().notNull(),
    amount: integer().notNull(),
    mode: text({ enum: PAYMENT_MODES }).notNull(),
    reference: text(),
    paidOn: date().notNull(),
    source: text({ enum: ["counter", "online"] }).notNull(),
    orderId: uuid(),
    note: text(),
    collectedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    collectedByName: text().notNull(),
    status: text({ enum: ["paid", "cancelled"] })
      .notNull()
      .default("paid"),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelledBy: uuid().references(() => users.id, { onDelete: "set null" }),
    cancelledByName: text(),
    cancelReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("fee_payments_school_id_uq").on(t.schoolId, t.id),
    unique("fee_payments_receipt_uq").on(t.schoolId, t.receiptNo),
    uniqueIndex("fee_payments_order_uq").on(t.orderId).where(sql`order_id IS NOT NULL`),
    index("fee_payments_student_idx").on(t.studentId, t.sessionId),
    index("fee_payments_day_idx").on(t.schoolId, t.paidOn),
    check("fee_payments_amount", sql`${t.amount} > 0`),
    tenantFk("fk_fee_payments_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id, "no action"),
    tenantFk("fk_fee_payments_student", t.schoolId, t.studentId, students.schoolId, students.id, "no action"),
  ],
);

/** What a receipt paid for: an instalment's head, or its late fine (the school's late-fine head). */
export const feePaymentLines = pgTable(
  "fee_payment_lines",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    paymentId: uuid().notNull(),
    instalmentId: uuid().notNull(),
    headId: uuid().notNull(),
    amount: integer().notNull(),
  },
  (t) => [
    index("fee_payment_lines_payment_idx").on(t.paymentId),
    index("fee_payment_lines_instalment_idx").on(t.instalmentId, t.headId),
    check("fee_payment_lines_amount", sql`${t.amount} > 0`),
    tenantFk("fk_fee_lines_payment", t.schoolId, t.paymentId, feePayments.schoolId, feePayments.id, "no action"),
    tenantFk("fk_fee_lines_instalment", t.schoolId, t.instalmentId, feeInstalments.schoolId, feeInstalments.id, "no action"),
    tenantFk("fk_fee_lines_head", t.schoolId, t.headId, feeHeads.schoolId, feeHeads.id, "no action"),
  ],
);

/** A late fine the school let go, in full or in part, with the reason. */
export const feeFineWaivers = pgTable(
  "fee_fine_waivers",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    studentId: uuid().notNull(),
    instalmentId: uuid().notNull(),
    amount: integer().notNull(),
    reason: text().notNull(),
    waivedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    waivedByName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("fee_fine_waivers_student_idx").on(t.studentId),
    check("fee_fine_waivers_amount", sql`${t.amount} > 0`),
    tenantFk("fk_fee_waivers_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_fee_waivers_instalment", t.schoolId, t.instalmentId, feeInstalments.schoolId, feeInstalments.id, "no action"),
  ],
);

/** Receipt numbers run in order per school per session, with no gaps. */
export const feeReceiptCounters = pgTable(
  "fee_receipt_counters",
  {
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    lastNo: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.schoolId, t.sessionId] }),
    tenantFk("fk_fee_counters_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
  ],
);

export type OrderLine = { instalmentId: string; headId: string; amount: number };

/**
 * A parent's online payment, from the moment they tap Pay. The lines are fixed then, so
 * the receipt shows exactly what was paid for.
 */
export const feeOrders = pgTable(
  "fee_orders",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sessionId: uuid().notNull(),
    studentId: uuid().notNull(),
    userId: uuid().references(() => users.id, { onDelete: "set null" }),
    userName: text().notNull(),
    amount: integer().notNull(),
    lines: jsonb().$type<OrderLine[]>().notNull(),
    provider: text({ enum: ["razorpay", "test"] }).notNull(),
    providerOrderId: text(),
    providerPaymentId: text(),
    status: text({ enum: ["created", "paid", "failed", "expired"] })
      .notNull()
      .default("created"),
    paymentId: uuid(),
    error: text(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    paidAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("fee_orders_school_id_uq").on(t.schoolId, t.id),
    uniqueIndex("fee_orders_provider_uq").on(t.provider, t.providerOrderId).where(sql`provider_order_id IS NOT NULL`),
    index("fee_orders_student_idx").on(t.studentId, t.createdAt),
    index("fee_orders_open_idx").on(t.status, t.createdAt),
    check("fee_orders_amount", sql`${t.amount} > 0`),
    tenantFk("fk_fee_orders_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id, "no action"),
    tenantFk("fk_fee_orders_student", t.schoolId, t.studentId, students.schoolId, students.id, "no action"),
  ],
);

/**
 * The school's own payment gateway account: money goes straight to the school. The
 * secret and webhook secret are encrypted (SECRETS_KEY) and never shown again.
 */
export const feeGateways = pgTable("fee_gateways", {
  schoolId: uuid()
    .primaryKey()
    .references(() => schools.id, { onDelete: "cascade" }),
  provider: text({ enum: ["razorpay", "test"] }).notNull(),
  keyId: text(),
  keySecretEnc: text(),
  webhookSecretEnc: text(),
  enabled: boolean().notNull().default(true),
  updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
  updatedByName: text(),
  updatedAt: updatedAt(),
});

/** Reminders already sent, so each one goes once. */
export const feeReminders = pgTable(
  "fee_reminders",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    studentId: uuid().notNull(),
    instalmentId: uuid().notNull(),
    kind: text({ enum: ["before", "overdue", "manual"] }).notNull(),
    sentBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("fee_reminders_once").on(t.studentId, t.instalmentId, t.kind).where(sql`kind <> 'manual'`),
    index("fee_reminders_school_idx").on(t.schoolId, t.createdAt),
    tenantFk("fk_fee_reminders_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_fee_reminders_instalment", t.schoolId, t.instalmentId, feeInstalments.schoolId, feeInstalments.id),
  ],
);
