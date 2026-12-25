import { type DueInstalment, type MyFees, type StudentDues, amountFor } from "@erp/contracts";

/** What is still owed on an instalment: its balance and any late fine. */
export const owedOn = (d: DueInstalment) => d.balance + d.fine.owed;

/** The instalments that still ask for money, oldest first. */
export function unpaid(dues: Pick<StudentDues, "instalments">) {
  return dues.instalments.filter((d) => owedOn(d) > 0);
}

/** Everything paid this year, late fines included: what the receipts add up to. */
export function paidWithFines(dues: Pick<StudentDues, "instalments">) {
  return dues.instalments.reduce((n, d) => n + d.paid + d.fine.paid, 0);
}

/** What to tick when the pay list opens: everything overdue, or else the next one due. */
export function defaultPick(dues: Pick<StudentDues, "instalments">): string[] {
  const open = unpaid(dues);
  const late = open.filter((d) => d.status === "overdue").map((d) => d.id);
  return late.length ? late : open.slice(0, 1).map((d) => d.id);
}

/**
 * Tick or untick one instalment, keeping the older ones first: ticking one
 * ticks every older unpaid one too, and unticking one unticks every later one.
 */
export function togglePick(dues: Pick<StudentDues, "instalments">, picked: readonly string[], id: string): string[] {
  const order = unpaid(dues).map((d) => d.id);
  const at = order.indexOf(id);
  if (at < 0) return [...picked];
  if (picked.includes(id)) return order.slice(0, at).filter((x) => picked.includes(x));
  return order.slice(0, at + 1).concat(order.slice(at + 1).filter((x) => picked.includes(x)));
}

/** The total for the ticked instalments, fines included. */
export const pickTotal = (dues: Pick<StudentDues, "instalments">, picked: readonly string[]) => amountFor(dues, [...picked]);

export type FeesLine =
  { kind: "none" } | { kind: "paid" } | { kind: "overdue"; amount: number } | { kind: "next"; amount: number; date: string; soon: boolean };

/** The one line the home card shows: overdue money first, then the next amount due, else all paid. */
export function feesLine(f: Pick<MyFees, "dues" | "today">): FeesLine {
  const d = f.dues;
  if (d.plan !== "published") return { kind: "none" };
  if (d.totals.overdue > 0) return { kind: "overdue", amount: d.totals.overdue };
  if (d.next) return { kind: "next", amount: d.next.amount, date: d.next.dueOn, soon: daysBetween(f.today, d.next.dueOn) <= 15 };
  return { kind: "paid" };
}

/** Whole days from one ISO day to another. */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
