import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import type { PermissionSet } from "@/server/core/rbac/engine";
import type { FeeHeadApplies, FeeHeadKind, PaymentMode } from "./schema";

export type FeeActor = { schoolId: string; userId: string; name: string; ip?: string | null; perms: PermissionSet };

export function need(a: FeeActor, key: string, what: string) {
  if (!a.perms.moduleEnabled("fees")) throw Errors.moduleDisabled("Fees");
  if (!a.perms.has(key)) throw Errors.forbidden(what);
}

export async function feeAudit(tx: Tx, a: { schoolId: string; userId: string | null; name: string; ip?: string | null }, surface: "admin" | "family" | "system", action: string, entity: string, entityId: string, summary: string, extra: { before?: unknown; after?: unknown; reason?: string } = {}) {
  await audit(tx, { schoolId: a.schoolId, actorId: a.userId, actorName: a.name, surface, action, entity, entityId, summary, ip: a.ip, ...extra });
}

export const HEAD_KIND_LABEL: Record<FeeHeadKind, string> = {
  tuition: "Tuition",
  transport: "Transport",
  admission: "Admission",
  exam: "Exam",
  late_fine: "Late fine",
  other: "Other",
};

export const APPLIES_LABEL: Record<FeeHeadApplies, string> = {
  all: "Every student",
  new_admissions: "New admissions only",
  opted: "Only students the office adds",
};

export const MODE_LABEL: Record<PaymentMode, string> = {
  cash: "Cash",
  cheque: "Cheque",
  upi: "UPI",
  card: "Card",
  bank: "Bank transfer",
  online: "Online",
};

/** The modes the office can record at the counter (online receipts come from the gateway). */
export const COUNTER_MODES = ["cash", "upi", "cheque", "card", "bank"] as const satisfies readonly PaymentMode[];

/** Rupees in Indian grouping: ₹1,25,000. */
export function rupees(n: number, symbol = "₹") {
  const sign = n < 0 ? "-" : "";
  return `${sign}${symbol}${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.abs(Math.round(n)))}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Receipts state the amount in words, in the Indian system: "Rupees One Lakh Twenty Five Thousand only". */
export function rupeesInWords(n: number) {
  n = Math.round(Math.abs(n));
  if (n === 0) return "Rupees Zero only";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${crore >= 100 ? below1000(crore) : below100(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return `Rupees ${parts.join(" ")} only`;
}
