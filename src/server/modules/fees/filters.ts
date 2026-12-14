import { isISODate } from "@/lib/dates";
import { PAYMENT_MODES, type PaymentMode } from "./schema";
import type { ReceiptFilter } from "./collect";

/** The receipts list's filters from the URL (the page and its Excel export read the same ones). */
export function receiptFilter(p: URLSearchParams, today: string): ReceiptFilter & { from: string; to: string } {
  const month = `${today.slice(0, 7)}-01`;
  const from = isISODate(p.get("from")) ? p.get("from")! : month;
  const to = isISODate(p.get("to")) ? p.get("to")! : today;
  const mode = (PAYMENT_MODES as readonly string[]).includes(p.get("mode") ?? "") ? (p.get("mode") as PaymentMode) : undefined;
  const status = p.get("status") === "cancelled" ? "cancelled" : p.get("status") === "paid" ? "paid" : undefined;
  return { from: from <= to ? from : to, to, mode, status, q: p.get("q")?.trim().slice(0, 60) || undefined };
}
