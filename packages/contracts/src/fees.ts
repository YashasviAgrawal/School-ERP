import { z } from "zod";
import { IsoDate } from "./common";

/*
 * Module 10: fees and fee recovery. A school defines its fee heads once
 * (Tuition, Transport, Admission…). Each class has a plan for its year:
 * instalments with a due date and what each head costs in them. Some heads
 * apply to everyone, some only to new admissions, and some only to the
 * students the office adds (transport, at the plan's amount or their own).
 * Concessions take a percentage or an amount off. A late fine grows after the
 * due date and stops on the day an instalment is paid off. What a student
 * owes is worked out from all that and their receipts; it is never stored.
 * Amounts are whole rupees.
 */

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/** 1234567 → "₹12,34,567" (Indian grouping, whole rupees). */
export function rupees(n: number) {
  const neg = n < 0;
  const s = String(Math.round(Math.abs(n)));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}₹${rest ? `${rest},${last3}` : last3}`;
}

const ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function below100(n: number) {
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
}
function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" and ");
}

/** 12500 → "Twelve thousand five hundred rupees only" (Indian: lakh and crore). */
export function rupeesInWords(n: number) {
  let v = Math.round(Math.abs(n));
  if (v === 0) return "Zero rupees only";
  const parts: string[] = [];
  for (const [size, name] of [
    [10_000_000, "crore"],
    [100_000, "lakh"],
    [1000, "thousand"],
  ] as const) {
    const q = Math.floor(v / size);
    if (q)
      parts.push(
        `${q >= 1000 ? below1000(Math.floor(q / 1000)) + " thousand " + below1000(q % 1000) : q >= 100 ? below1000(q) : below100(q)} ${name}`
          .replace(/\s+/g, " ")
          .trim(),
      );
    v %= size;
  }
  if (v) parts.push(below1000(v));
  const s = parts.join(" ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} rupee${Math.round(Math.abs(n)) === 1 ? "" : "s"} only`;
}

/** Whole rupees, up to a crore. */
export const Rupees = z.number().int("Amounts are in whole rupees.").min(0).max(10_000_000);

// ---------------------------------------------------------------------------
// Heads, plans and concessions
// ---------------------------------------------------------------------------

export const FEE_HEAD_KINDS = ["tuition", "transport", "admission", "exam", "activity", "other"] as const;
export const FeeHeadKind = z.enum(FEE_HEAD_KINDS);
export type FeeHeadKind = z.infer<typeof FeeHeadKind>;
export const FEE_HEAD_KIND_LABEL: Record<FeeHeadKind, string> = {
  tuition: "Tuition",
  transport: "Transport",
  admission: "Admission",
  exam: "Exam",
  activity: "Activity",
  other: "Other",
};

export const FEE_HEAD_APPLIES = ["all", "new_admissions", "opted"] as const;
export const FeeHeadApplies = z.enum(FEE_HEAD_APPLIES);
export type FeeHeadApplies = z.infer<typeof FeeHeadApplies>;
export const FEE_HEAD_APPLIES_LABEL: Record<FeeHeadApplies, string> = {
  all: "Every student",
  new_admissions: "New admissions only",
  opted: "Students the office adds",
};

export const FeeHeadBody = z.object({
  name: z.string().trim().min(1, "Name the fee.").max(40),
  kind: FeeHeadKind.default("tuition"),
  applies: FeeHeadApplies.default("all"),
});
export type FeeHeadBody = z.input<typeof FeeHeadBody>;

export const FeeHeadView = z.object({
  id: z.string(),
  name: z.string(),
  kind: FeeHeadKind,
  applies: FeeHeadApplies,
  position: z.number().int(),
  archived: z.boolean(),
  /** in a plan, so it can only be archived, not deleted */
  used: z.boolean(),
});
export type FeeHeadView = z.infer<typeof FeeHeadView>;

export const FeeHeadOrder = z.object({ ids: z.array(z.uuid()).min(1).max(50) });

export const ConcessionMode = z.enum(["percent", "amount"]);
export type ConcessionMode = z.infer<typeof ConcessionMode>;

export const ConcessionBody = z
  .object({
    name: z.string().trim().min(1, "Name the concession.").max(40),
    mode: ConcessionMode,
    value: z.number().int().min(1, "Enter more than 0."),
    /** the heads it reduces; empty: every head */
    headIds: z.array(z.uuid()).max(30).default([]),
  })
  .refine((v) => v.mode === "amount" || v.value <= 100, { path: ["value"], message: "A percentage can be at most 100." })
  .refine((v) => v.value <= 10_000_000, { path: ["value"], message: "That amount is too large." });
export type ConcessionBody = z.input<typeof ConcessionBody>;

export const ConcessionView = z.object({
  id: z.string(),
  name: z.string(),
  mode: ConcessionMode,
  value: z.number().int(),
  headIds: z.array(z.string()),
  /** "50% off Tuition" */
  text: z.string(),
  archived: z.boolean(),
  /** students who have it this year */
  students: z.number().int(),
});
export type ConcessionView = z.infer<typeof ConcessionView>;

/** "10% off Tuition", "₹500 off every fee" */
export function concessionText(c: { mode: ConcessionMode; value: number; headIds: string[] }, headName: (id: string) => string | undefined) {
  const heads = c.headIds.map(headName).filter(Boolean);
  if (c.mode === "percent") return `${c.value}% off ${heads.length ? heads.join(", ") : "every fee"}`;
  // a fixed amount comes off each fee it covers, in every instalment
  return `${rupees(c.value)} off ${heads.length ? heads.join(", ") : "each fee"} per instalment`;
}

export const FeePlanStatus = z.enum(["draft", "published"]);
export type FeePlanStatus = z.infer<typeof FeePlanStatus>;

export const FeePlanInstalmentBody = z.object({
  /** an instalment already in the plan; leave out for a new one */
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name each instalment.").max(30),
  dueOn: IsoDate,
  /** head id → amount; 0 or missing: not charged in this instalment */
  amounts: z.record(z.uuid(), Rupees),
});

export const FeePlanBody = z
  .object({
    note: z.string().trim().max(300).nullish(),
    instalments: z.array(FeePlanInstalmentBody).min(1, "Add at least one instalment.").max(24, "At most 24 instalments."),
  })
  .superRefine((v, ctx) => {
    const names = new Set<string>();
    v.instalments.forEach((i, n) => {
      const k = i.name.toLowerCase();
      if (names.has(k)) ctx.addIssue({ code: "custom", path: ["instalments", n, "name"], message: `"${i.name}" is listed twice.` });
      names.add(k);
    });
  });
export type FeePlanBody = z.input<typeof FeePlanBody>;

export const FeePlanSummary = z.object({
  class: z.object({ id: z.string(), name: z.string() }),
  students: z.number().int(),
  status: z.enum(["none", "draft", "published"]),
  instalments: z.number().int(),
  /** the year's total for a student who pays every head that applies to all */
  total: z.number().int(),
  firstDue: IsoDate.nullable(),
  publishedAt: z.string().nullable(),
});
export type FeePlanSummary = z.infer<typeof FeePlanSummary>;

export const FeePlanList = z.object({ session: z.object({ id: z.string(), name: z.string() }), heads: z.number().int(), plans: z.array(FeePlanSummary) });
export type FeePlanList = z.infer<typeof FeePlanList>;

export const FeePlanView = z.object({
  class: z.object({ id: z.string(), name: z.string() }),
  session: z.object({ id: z.string(), name: z.string(), startsOn: IsoDate, endsOn: IsoDate }),
  status: z.enum(["none", "draft", "published"]),
  note: z.string().nullable(),
  heads: z.array(FeeHeadView),
  instalments: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      dueOn: IsoDate,
      amounts: z.record(z.string(), z.number().int()),
      /** money has been received against it: it stays, though amounts can change */
      locked: z.boolean(),
    }),
  ),
  total: z.number().int(),
  students: z.number().int(),
  publishedAt: z.string().nullable(),
  publishedByName: z.string().nullable(),
  /** other classes of the year, for "Copy to" */
  classes: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(["none", "draft", "published"]) })),
});
export type FeePlanView = z.infer<typeof FeePlanView>;

export const CopyFeePlanBody = z.object({ classIds: z.array(z.uuid()).min(1, "Pick the classes to copy to.").max(40) });

// ---------------------------------------------------------------------------
// Late fine and reminders
// ---------------------------------------------------------------------------

export const LateFineMode = z.enum(["none", "flat", "per_day"]);
export type LateFineMode = z.infer<typeof LateFineMode>;
export const LATE_FINE_LABEL: Record<LateFineMode, string> = { none: "No late fine", flat: "A fixed fine", per_day: "A fine for each day" };

export const LateFineRule = z.object({
  mode: LateFineMode.default("none"),
  amount: z.number().int().min(0).max(100_000).default(0),
  /** days after the due date before the fine starts */
  graceDays: z.number().int().min(0).max(60).default(0),
  /** the most a fine on one instalment can grow to (0: no cap) */
  max: z.number().int().min(0).max(1_000_000).default(0),
});
export type LateFineRule = z.infer<typeof LateFineRule>;
export const NO_LATE_FINE: LateFineRule = { mode: "none", amount: 0, graceDays: 0, max: 0 };

const DAY = 86_400_000;
export function addDays(iso: string, n: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** The fine on an instalment due on `dueOn` that is paid off (or still open) on `until`. */
export function fineFor(rule: LateFineRule, dueOn: string, until: string) {
  if (rule.mode === "none" || rule.amount <= 0) return { amount: 0, days: 0 };
  const days = daysBetween(addDays(dueOn, rule.graceDays), until);
  if (days <= 0) return { amount: 0, days: 0 };
  const raw = rule.mode === "flat" ? rule.amount : rule.amount * days;
  return { amount: rule.max > 0 ? Math.min(raw, rule.max) : raw, days };
}

/** "₹50 a day after 5 days, at most ₹1,000" */
export function lateFineText(r: LateFineRule) {
  if (r.mode === "none" || r.amount <= 0) return "No late fine";
  const base = r.mode === "flat" ? `${rupees(r.amount)} once` : `${rupees(r.amount)} a day`;
  const grace = r.graceDays ? ` after ${r.graceDays} day${r.graceDays === 1 ? "" : "s"}` : " from the day after the due date";
  const cap = r.mode === "per_day" && r.max > 0 ? `, at most ${rupees(r.max)}` : "";
  return `${base}${grace}${cap}`;
}

export const ReminderSettings = z.object({
  /** a reminder this many days before a due date (0: none) */
  beforeDays: z.number().int().min(0).max(30).default(3),
  /** while overdue, a reminder every this many days (0: none) */
  overdueEvery: z.number().int().min(0).max(60).default(7),
  /** at most this many overdue reminders for one instalment */
  overdueMax: z.number().int().min(0).max(10).default(3),
  /** at most this many fee reminders to one family in 30 days, automatic and by hand together */
  perFamilyMonthly: z.number().int().min(1).max(20).default(4),
});
export type ReminderSettings = z.infer<typeof ReminderSettings>;
export const DEFAULT_REMINDERS: ReminderSettings = { beforeDays: 3, overdueEvery: 7, overdueMax: 3, perFamilyMonthly: 4 };

export const GatewayProvider = z.enum(["off", "test", "razorpay"]);
export type GatewayProvider = z.infer<typeof GatewayProvider>;
export const GATEWAY_LABEL: Record<GatewayProvider, string> = { off: "Off", test: "Test gateway (no real money)", razorpay: "Razorpay" };

export const FeeSettingsBody = z.object({
  lateFine: LateFineRule,
  reminders: ReminderSettings,
  receiptPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,12}$/, "Up to 12 letters, digits or dashes."),
});
export type FeeSettingsBody = z.input<typeof FeeSettingsBody>;

export const GatewayBody = z
  .object({
    provider: GatewayProvider,
    keyId: z.string().trim().max(60).nullish(),
    /** sent only to set or change it; never returned */
    keySecret: z.string().trim().max(120).nullish(),
    webhookSecret: z.string().trim().max(120).nullish(),
  })
  .refine((v) => v.provider !== "razorpay" || /^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(v.keyId ?? ""), {
    path: ["keyId"],
    message: "Enter the Key Id from Razorpay's dashboard (it starts rzp_live_ or rzp_test_).",
  });
export type GatewayBody = z.input<typeof GatewayBody>;

export const FeeSettingsView = z.object({
  lateFine: LateFineRule,
  reminders: ReminderSettings,
  receiptPrefix: z.string(),
  gateway: z.object({
    provider: GatewayProvider,
    keyId: z.string().nullable(),
    secretSet: z.boolean(),
    webhookSet: z.boolean(),
    /** where Razorpay should send its payment events */
    webhookUrl: z.string(),
    /** whether this server offers the test gateway (development only) */
    testAllowed: z.boolean(),
  }),
  updatedByName: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type FeeSettingsView = z.infer<typeof FeeSettingsView>;

// ---------------------------------------------------------------------------
// What a student owes
// ---------------------------------------------------------------------------

export const DueStatus = z.enum(["paid", "due", "overdue"]);
export type DueStatus = z.infer<typeof DueStatus>;

export const DueLine = z.object({
  headId: z.string(),
  head: z.string(),
  kind: FeeHeadKind,
  /** the plan's amount (or the student's own, for a head the office added) */
  amount: z.number().int(),
  concession: z.number().int(),
  payable: z.number().int(),
  paid: z.number().int(),
  balance: z.number().int(),
});
export type DueLine = z.infer<typeof DueLine>;

export const DueInstalment = z.object({
  id: z.string(),
  name: z.string(),
  dueOn: IsoDate,
  lines: z.array(DueLine),
  payable: z.number().int(),
  paid: z.number().int(),
  /** still to pay, without the fine */
  balance: z.number().int(),
  /** paid beyond what it asks (after a concession given later) */
  advance: z.number().int(),
  /** paid by money brought forward from an earlier year */
  credit: z.number().int(),
  fine: z.object({ amount: z.number().int(), paid: z.number().int(), waived: z.number().int(), owed: z.number().int(), days: z.number().int() }),
  /** the day it was paid off */
  clearedOn: IsoDate.nullable(),
  status: DueStatus,
  daysOverdue: z.number().int(),
});
export type DueInstalment = z.infer<typeof DueInstalment>;

export const DueTotals = z.object({
  payable: z.number().int(),
  paid: z.number().int(),
  balance: z.number().int(),
  fineOwed: z.number().int(),
  /** balance and fine of instalments past their due date */
  overdue: z.number().int(),
  /** everything still to pay, fines included */
  due: z.number().int(),
  advance: z.number().int(),
  concession: z.number().int(),
});
export type DueTotals = z.infer<typeof DueTotals>;

/**
 * Money paid beyond a year's fees and where it went: handed back (refunded),
 * moved into the next year (carried forward), or, in the year it reaches,
 * used to pay that year's instalments.
 */
export const DueCredit = z.object({
  /** paid beyond what instalments ask (a concession given after payment, a class change), before any refund or carry-over */
  paidAhead: z.number().int(),
  /** brought into this year from an earlier one */
  broughtForward: z.number().int(),
  /** of the money paid ahead and brought forward, what paid this year's other instalments */
  used: z.number().int(),
  refunded: z.number().int(),
  /** moved on into a later year */
  carriedForward: z.number().int(),
  /** paid beyond this year's fees and not yet refunded or carried: it can be handed back or carried */
  left: z.number().int(),
  /** refunded or carried beyond what is paid ahead now (the fees went up afterwards): owed again on the instalments */
  overdrawn: z.number().int(),
  /** the years it was brought from, "2025-26" */
  from: z.array(z.string()),
});
export type DueCredit = z.infer<typeof DueCredit>;
export const NO_CREDIT: DueCredit = { paidAhead: 0, broughtForward: 0, used: 0, refunded: 0, carriedForward: 0, left: 0, overdrawn: 0, from: [] };

export const StudentDues = z.object({
  /** none: the class has no plan; draft: the school is still setting it */
  plan: z.enum(["none", "draft", "published"]),
  newAdmission: z.boolean(),
  instalments: z.array(DueInstalment),
  totals: DueTotals,
  credit: DueCredit,
  /** the first instalment not yet paid off */
  next: z.object({ id: z.string(), name: z.string(), dueOn: IsoDate, amount: z.number().int(), status: DueStatus }).nullable(),
});
export type StudentDues = z.infer<typeof StudentDues>;

/** What a payment pays for: a head of an instalment, or (no head) its late fine. */
export type PayLine = { instalmentId: string; headId: string | null; amount: number };

/**
 * Spread an amount over the chosen instalments, oldest first: each
 * instalment's heads in order, then its late fine (unless it is being let
 * go). `left` is what didn't fit.
 */
export function allocate(dues: Pick<StudentDues, "instalments">, instalmentIds: string[], amount: number, skipFine: ReadonlySet<string> = new Set()) {
  const pick = new Set(instalmentIds);
  const lines: PayLine[] = [];
  let left = amount;
  for (const d of dues.instalments) {
    if (!pick.has(d.id) || left <= 0) continue;
    for (const l of d.lines) {
      if (left <= 0) break;
      const take = Math.min(left, Math.max(0, l.balance));
      if (take > 0) {
        lines.push({ instalmentId: d.id, headId: l.headId, amount: take });
        left -= take;
      }
    }
    if (d.fine.owed > 0 && left > 0 && !skipFine.has(d.id)) {
      const take = Math.min(left, d.fine.owed);
      lines.push({ instalmentId: d.id, headId: null, amount: take });
      left -= take;
    }
  }
  return { lines, left };
}

/** What the chosen instalments ask for today: balance plus fine (less any fine being let go). */
export function amountFor(dues: Pick<StudentDues, "instalments">, instalmentIds: string[], skipFine: ReadonlySet<string> = new Set()) {
  const pick = new Set(instalmentIds);
  return dues.instalments.filter((d) => pick.has(d.id)).reduce((s, d) => s + d.balance + (skipFine.has(d.id) ? 0 : d.fine.owed), 0);
}

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

export const PAYMENT_MODES = ["cash", "cheque", "upi", "card", "bank", "online"] as const;
export const PaymentMode = z.enum(PAYMENT_MODES);
export type PaymentMode = z.infer<typeof PaymentMode>;
export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  cash: "Cash",
  cheque: "Cheque",
  upi: "UPI",
  card: "Card",
  bank: "Bank transfer",
  online: "Online",
};
/** How money changed hands, in a sentence: "in cash", "by UPI", "by bank transfer". */
export const paidBy = (mode: PaymentMode) =>
  mode === "cash" ? "in cash" : mode === "online" ? "online" : `by ${mode === "upi" ? "UPI" : PAYMENT_MODE_LABEL[mode].toLowerCase()}`;
/** What the counter takes (online is only through the app). */
export const COUNTER_MODES = ["cash", "upi", "card", "cheque", "bank"] as const satisfies readonly PaymentMode[];
export const CounterMode = z.enum(COUNTER_MODES);

export const CollectBody = z
  .object({
    studentId: z.uuid(),
    instalmentIds: z.array(z.uuid()).min(1, "Pick what is being paid for.").max(24),
    amount: z.number().int("Amounts are in whole rupees.").min(1, "Enter the amount received.").max(10_000_000),
    mode: CounterMode,
    reference: z.string().trim().max(60).nullish(),
    paidOn: IsoDate,
    note: z.string().trim().max(300).nullish(),
    /** let the late fine on the chosen instalments go (needs "Give concessions and waive late fines") */
    waiveFine: z.object({ reason: z.string().trim().min(3, "Say why the fine is let go.").max(200) }).nullish(),
  })
  .refine((v) => v.mode !== "cheque" || Boolean(v.reference), { path: ["reference"], message: "Enter the cheque number." });
export type CollectBody = z.input<typeof CollectBody>;

export const CancelReceiptBody = z.object({ reason: z.string().trim().min(3, "Say why the receipt is cancelled.").max(200) });

/** Hand money paid ahead back to the family. */
export const RefundBody = z
  .object({
    /** the year the money was paid in */
    sessionId: z.uuid(),
    amount: z.number().int("Amounts are in whole rupees.").min(1, "Enter the amount handed back.").max(10_000_000),
    mode: CounterMode,
    reference: z.string().trim().max(60).nullish(),
    refundedOn: IsoDate,
    reason: z.string().trim().min(3, "Say why the money is handed back.").max(200),
  })
  .refine((v) => v.mode !== "cheque" || Boolean(v.reference), { path: ["reference"], message: "Enter the cheque number." });
export type RefundBody = z.input<typeof RefundBody>;

/** Move money paid ahead into the next year, where it pays the first instalments. */
export const CarryBody = z.object({
  sessionId: z.uuid(),
  amount: z.number().int("Amounts are in whole rupees.").min(1, "Enter the amount to carry.").max(10_000_000),
  note: z.string().trim().max(200).nullish(),
});
export type CarryBody = z.input<typeof CarryBody>;
export const CancelCreditBody = z.object({ reason: z.string().trim().min(3, "Say why it is undone.").max(200) });

export const FeeCreditKind = z.enum(["refund", "carry"]);
export type FeeCreditKind = z.infer<typeof FeeCreditKind>;
export const FeeCreditRow = z.object({
  id: z.string(),
  kind: FeeCreditKind,
  amount: z.number().int(),
  /** the year the money was paid in */
  session: z.string(),
  /** a carry: the year it went to */
  toSession: z.string().nullable(),
  mode: PaymentMode.nullable(),
  reference: z.string().nullable(),
  on: IsoDate,
  reason: z.string().nullable(),
  byName: z.string(),
  createdAt: z.string(),
  cancelled: z.object({ at: z.string(), byName: z.string(), reason: z.string() }).nullable(),
  student: z.object({ id: z.string(), name: z.string(), admissionNo: z.string() }),
});
export type FeeCreditRow = z.infer<typeof FeeCreditRow>;

/** A year with money paid ahead, on a student's fee page. */
export const CreditYear = z.object({
  session: z.object({ id: z.string(), name: z.string() }),
  credit: DueCredit,
  /** the year after, where money left can be carried (null: none set up yet) */
  carryTo: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type CreditYear = z.infer<typeof CreditYear>;

export const RefundQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  kind: FeeCreditKind.optional(),
});
export const RefundList = z.object({
  items: z.array(FeeCreditRow),
  totals: z.object({ refunded: z.number().int(), carried: z.number().int() }),
});
export type RefundList = z.infer<typeof RefundList>;
export const WaiveFineBody = z.object({
  instalmentId: z.uuid(),
  amount: z.number().int().min(1, "Enter more than 0."),
  reason: z.string().trim().min(3, "Say why the fine is let go.").max(200),
});
export type WaiveFineBody = z.input<typeof WaiveFineBody>;
export const StudentHeadsBody = z.object({
  heads: z.array(z.object({ headId: z.uuid(), amount: Rupees.nullish(), note: z.string().trim().max(100).nullish() })).max(20),
});
export type StudentHeadsBody = z.input<typeof StudentHeadsBody>;
export const StudentConcessionsBody = z.object({ concessionIds: z.array(z.uuid()).max(10), note: z.string().trim().max(200).nullish() });
export type StudentConcessionsBody = z.input<typeof StudentConcessionsBody>;

export const ReceiptStatus = z.enum(["paid", "cancelled"]);
export type ReceiptStatus = z.infer<typeof ReceiptStatus>;
export const FileState = z.enum(["queued", "ready", "failed"]);

export const ReceiptRow = z.object({
  id: z.string(),
  number: z.string(),
  amount: z.number().int(),
  mode: PaymentMode,
  reference: z.string().nullable(),
  paidOn: IsoDate,
  source: z.enum(["counter", "online"]),
  status: ReceiptStatus,
  student: z.object({ id: z.string(), name: z.string(), admissionNo: z.string(), section: z.string().nullable() }),
  collectedByName: z.string(),
  createdAt: z.string(),
});
export type ReceiptRow = z.infer<typeof ReceiptRow>;

export const FeeReceiptView = ReceiptRow.extend({
  lines: z.array(z.object({ instalment: z.string(), head: z.string(), amount: z.number().int() })),
  note: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelledByName: z.string().nullable(),
  cancelReason: z.string().nullable(),
  fileStatus: FileState,
  session: z.string(),
  canCancel: z.boolean(),
});
export type FeeReceiptView = z.infer<typeof FeeReceiptView>;

export const ReceiptList = z.object({
  items: z.array(ReceiptRow),
  nextCursor: z.string().nullable(),
  /** of every receipt the filters match, cancelled ones left out of the amount */
  totals: z.object({
    count: z.number().int(),
    amount: z.number().int(),
    byMode: z.array(z.object({ mode: PaymentMode, amount: z.number().int(), count: z.number().int() })),
  }),
});
export type ReceiptList = z.infer<typeof ReceiptList>;

// ---------------------------------------------------------------------------
// A student's fees, and lists of who owes what
// ---------------------------------------------------------------------------

export const FollowUpBody = z.object({ note: z.string().trim().min(2, "Write what was said.").max(500), promisedOn: IsoDate.nullish() });
export type FollowUpBody = z.input<typeof FollowUpBody>;

export const FollowUpView = z.object({ id: z.string(), note: z.string(), promisedOn: IsoDate.nullable(), byName: z.string(), createdAt: z.string() });
export type FollowUpView = z.infer<typeof FollowUpView>;

export const StudentFees = z.object({
  student: z.object({
    id: z.string(),
    name: z.string(),
    admissionNo: z.string(),
    section: z.string().nullable(),
    classId: z.string().nullable(),
    rollNo: z.number().int().nullable(),
    status: z.string(),
  }),
  session: z.object({ id: z.string(), name: z.string() }),
  today: IsoDate,
  dues: StudentDues,
  /** earlier years still owing */
  arrears: z.array(z.object({ session: z.string(), due: z.number().int() })),
  /** the school's rule, so the counter can work out the fine for a payment dated earlier */
  lateFine: LateFineRule,
  receipts: z.array(ReceiptRow),
  concessions: z.array(z.object({ id: z.string(), name: z.string(), text: z.string(), note: z.string().nullable(), grantedByName: z.string().nullable() })),
  heads: z.array(z.object({ headId: z.string(), name: z.string(), amount: z.number().int().nullable(), note: z.string().nullable() })),
  waivers: z.array(
    z.object({ id: z.string(), instalment: z.string(), amount: z.number().int(), reason: z.string(), byName: z.string(), createdAt: z.string() }),
  ),
  reminders: z.array(
    z.object({ id: z.string(), kind: z.string(), amount: z.number().int(), sentTo: z.number().int(), byName: z.string().nullable(), createdAt: z.string() }),
  ),
  followUps: z.array(FollowUpView),
  guardians: z.array(z.object({ name: z.string(), relation: z.string(), phone: z.string().nullable(), primary: z.boolean() })),
  /** money paid ahead: this year and earlier years with some still left, and what was refunded or carried */
  credit: z.object({ years: z.array(CreditYear), history: z.array(FeeCreditRow) }),
  /** what this person may do here */
  can: z.object({ collect: z.boolean(), waive: z.boolean(), manage: z.boolean(), remind: z.boolean(), cancel: z.boolean(), refund: z.boolean() }),
  /** the heads the office can add and the concessions it can give */
  options: z.object({
    heads: z.array(z.object({ id: z.string(), name: z.string() })),
    concessions: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })),
  }),
});
export type StudentFees = z.infer<typeof StudentFees>;

export const DuesRow = z.object({
  student: z.object({
    id: z.string(),
    name: z.string(),
    admissionNo: z.string(),
    rollNo: z.number().int().nullable(),
    section: z.string(),
    classId: z.string(),
  }),
  plan: z.enum(["none", "draft", "published"]),
  payable: z.number().int(),
  paid: z.number().int(),
  due: z.number().int(),
  overdue: z.number().int(),
  fineOwed: z.number().int(),
  /** the earliest due date still unpaid, and how many days ago it was */
  oldestDue: IsoDate.nullable(),
  daysOverdue: z.number().int(),
  status: z.enum(["none", "paid", "due", "overdue"]),
  lastReminderAt: z.string().nullable(),
  followUp: z.object({ note: z.string(), promisedOn: IsoDate.nullable(), at: z.string() }).nullable(),
  guardian: z.object({ name: z.string(), phone: z.string().nullable() }).nullable(),
});
export type DuesRow = z.infer<typeof DuesRow>;

export const DuesQuery = z.object({
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  status: z.enum(["all", "overdue", "due", "paid"]).default("all"),
  /** only those overdue at least this many days */
  minDays: z.coerce.number().int().min(0).max(400).optional(),
  q: z.string().trim().max(60).optional(),
});
export type DuesQuery = z.input<typeof DuesQuery>;

export const DuesList = z.object({
  session: z.object({ id: z.string(), name: z.string() }),
  today: IsoDate,
  rows: z.array(DuesRow),
  totals: z.object({ students: z.number().int(), due: z.number().int(), overdue: z.number().int(), defaulters: z.number().int() }),
  /** the year's classes and sections, for the filters */
  classes: z.array(z.object({ id: z.string(), name: z.string(), sections: z.array(z.object({ id: z.string(), label: z.string() })) })),
  can: z.object({ remind: z.boolean(), collect: z.boolean() }),
});
export type DuesList = z.infer<typeof DuesList>;

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

export const AGEING_BUCKETS = [
  { key: "1-30", label: "1–30 days", from: 1, to: 30 },
  { key: "31-60", label: "31–60 days", from: 31, to: 60 },
  { key: "61-90", label: "61–90 days", from: 61, to: 90 },
  { key: "90+", label: "Over 90 days", from: 91, to: Infinity },
] as const;
export type AgeingKey = (typeof AGEING_BUCKETS)[number]["key"];
export function ageingOf(days: number): AgeingKey | null {
  return AGEING_BUCKETS.find((b) => days >= b.from && days <= b.to)?.key ?? null;
}

export const RecoveryView = z.object({
  session: z.object({ id: z.string(), name: z.string() }),
  today: IsoDate,
  totals: z.object({
    /** what fell due up to today, and what has come in against it */
    expected: z.number().int(),
    collected: z.number().int(),
    outstanding: z.number().int(),
    /** collected of expected, in % (one decimal) */
    rate: z.number(),
    yearPayable: z.number().int(),
    yearPaid: z.number().int(),
    fineOwed: z.number().int(),
    concession: z.number().int(),
    students: z.number().int(),
    defaulters: z.number().int(),
  }),
  money: z.object({ today: z.number().int(), month: z.number().int(), onlineMonth: z.number().int(), receiptsToday: z.number().int() }),
  ageing: z.array(z.object({ key: z.string(), label: z.string(), amount: z.number().int(), students: z.number().int() })),
  classes: z.array(
    z.object({
      class: z.object({ id: z.string(), name: z.string() }),
      students: z.number().int(),
      expected: z.number().int(),
      collected: z.number().int(),
      outstanding: z.number().int(),
      rate: z.number(),
      defaulters: z.number().int(),
    }),
  ),
  /** each month of the year so far: what fell due and what came in */
  trend: z.array(z.object({ month: z.string(), label: z.string(), due: z.number().int(), collected: z.number().int() })),
  modes: z.array(z.object({ mode: PaymentMode, amount: z.number().int(), count: z.number().int() })),
  reminders: z.object({ last30: z.number().int(), promised: z.number().int() }),
  /** the families owing most, for a quick call list */
  top: z.array(DuesRow),
});
export type RecoveryView = z.infer<typeof RecoveryView>;

export const RemindBody = z.object({ studentIds: z.array(z.uuid()).min(1, "Pick who to remind.").max(500) });
export type RemindBody = z.input<typeof RemindBody>;
export const RemindResult = z.object({
  sent: z.number().int(),
  families: z.number().int(),
  skipped: z.array(z.object({ student: z.object({ id: z.string(), name: z.string() }), reason: z.string() })),
});
export type RemindResult = z.infer<typeof RemindResult>;

// ---------------------------------------------------------------------------
// Families: dues, paying online, receipts
// ---------------------------------------------------------------------------

export const MyReceipt = z.object({
  id: z.string(),
  number: z.string(),
  amount: z.number().int(),
  mode: PaymentMode,
  paidOn: IsoDate,
  status: ReceiptStatus,
  ready: z.boolean(),
});
export type MyReceipt = z.infer<typeof MyReceipt>;

export const MyFees = z.object({
  student: z.object({ id: z.string(), name: z.string(), section: z.string().nullable() }),
  /** the child has left: read-only, paid at the school office */
  leftOn: IsoDate.nullable().default(null),
  session: z.object({ id: z.string(), name: z.string() }),
  today: IsoDate,
  dues: StudentDues,
  receipts: z.array(MyReceipt),
  /** whether the school takes fees in the app, and with what */
  online: z.object({ enabled: z.boolean(), provider: GatewayProvider }),
  /** a payment started in the last half hour and not finished */
  pending: z.object({ id: z.string(), amount: z.number().int(), createdAt: z.string() }).nullable(),
  lateFine: z.string(),
});
export type MyFees = z.infer<typeof MyFees>;

export const OrderBody = z.object({ studentId: z.uuid(), instalmentIds: z.array(z.uuid()).min(1, "Pick what to pay for.").max(24) });
export type OrderBody = z.input<typeof OrderBody>;

export const OrderView = z.object({
  id: z.string(),
  amount: z.number().int(),
  status: z.enum(["created", "paid", "failed", "expired"]),
  provider: z.enum(["test", "razorpay"]),
  /** the payment page (while it can still be paid) */
  payUrl: z.string().nullable(),
  receipt: z.object({ id: z.string(), number: z.string() }).nullable(),
  error: z.string().nullable(),
  expiresAt: z.string(),
});
export type OrderView = z.infer<typeof OrderView>;
