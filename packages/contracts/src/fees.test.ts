import { describe, expect, it } from "vitest";
import {
  CollectBody,
  ConcessionBody,
  FeePlanBody,
  FeeSettingsBody,
  GatewayBody,
  NotifySettings,
  addDays,
  ageingOf,
  allocate,
  amountFor,
  concessionText,
  daysBetween,
  fineFor,
  lateFineText,
  rupees,
  rupeesInWords,
  type DueInstalment,
} from "./index";

const inst = (id: string, lines: [string, number][], fineOwed = 0): DueInstalment => ({
  id,
  name: id,
  dueOn: "2026-04-10",
  lines: lines.map(([headId, balance]) => ({ headId, head: headId, kind: "tuition", amount: balance, concession: 0, payable: balance, paid: 0, balance })),
  payable: lines.reduce((s, [, b]) => s + b, 0),
  paid: 0,
  balance: lines.reduce((s, [, b]) => s + b, 0),
  advance: 0,
  credit: 0,
  fine: { amount: fineOwed, paid: 0, waived: 0, owed: fineOwed, days: fineOwed ? 5 : 0 },
  clearedOn: null,
  status: "overdue",
  daysOverdue: 5,
});

describe("fees: money and dates", () => {
  it("writes rupees with Indian grouping", () => {
    expect(rupees(0)).toBe("₹0");
    expect(rupees(999)).toBe("₹999");
    expect(rupees(1000)).toBe("₹1,000");
    expect(rupees(12500)).toBe("₹12,500");
    expect(rupees(100000)).toBe("₹1,00,000");
    expect(rupees(1234567)).toBe("₹12,34,567");
    expect(rupees(-4500)).toBe("-₹4,500");
  });

  it("writes amounts in words for receipts", () => {
    expect(rupeesInWords(1)).toBe("One rupee only");
    expect(rupeesInWords(12500)).toBe("Twelve thousand five hundred rupees only");
    expect(rupeesInWords(100000)).toBe("One lakh rupees only");
    expect(rupeesInWords(1234567)).toBe("Twelve lakh thirty-four thousand five hundred and sixty-seven rupees only");
    expect(rupeesInWords(10500050)).toBe("One crore five lakh fifty rupees only");
  });

  it("counts days across months and leap years", () => {
    expect(addDays("2026-04-30", 1)).toBe("2026-05-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(daysBetween("2026-04-10", "2026-05-10")).toBe(30);
    expect(daysBetween("2026-05-10", "2026-04-10")).toBe(-30);
  });

  it("works out late fines: grace, flat or per day, capped", () => {
    const flat = { mode: "flat" as const, amount: 200, graceDays: 5, max: 0 };
    expect(fineFor(flat, "2026-04-10", "2026-04-15")).toEqual({ amount: 0, days: 0 });
    expect(fineFor(flat, "2026-04-10", "2026-04-16")).toEqual({ amount: 200, days: 1 });
    expect(fineFor(flat, "2026-04-10", "2026-06-16").amount).toBe(200);
    const daily = { mode: "per_day" as const, amount: 20, graceDays: 0, max: 500 };
    expect(fineFor(daily, "2026-04-10", "2026-04-10")).toEqual({ amount: 0, days: 0 });
    expect(fineFor(daily, "2026-04-10", "2026-04-13")).toEqual({ amount: 60, days: 3 });
    expect(fineFor(daily, "2026-04-10", "2026-07-10")).toEqual({ amount: 500, days: 91 });
    expect(fineFor({ mode: "none", amount: 50, graceDays: 0, max: 0 }, "2026-04-10", "2026-07-10").amount).toBe(0);
    expect(lateFineText(daily)).toBe("₹20 a day from the day after the due date, at most ₹500");
    expect(lateFineText(flat)).toBe("₹200 once after 5 days");
    expect(lateFineText({ mode: "none", amount: 0, graceDays: 0, max: 0 })).toBe("No late fine");
  });

  it("puts overdue amounts in ageing buckets", () => {
    expect(ageingOf(0)).toBeNull();
    expect(ageingOf(1)).toBe("1-30");
    expect(ageingOf(30)).toBe("1-30");
    expect(ageingOf(31)).toBe("31-60");
    expect(ageingOf(90)).toBe("61-90");
    expect(ageingOf(400)).toBe("90+");
  });

  it("describes a concession", () => {
    const names: Record<string, string> = { t: "Tuition", b: "Transport" };
    expect(concessionText({ mode: "percent", value: 10, headIds: ["t"] }, (id) => names[id])).toBe("10% off Tuition");
    expect(concessionText({ mode: "amount", value: 1500, headIds: [] }, (id) => names[id])).toBe("₹1,500 off each fee per instalment");
  });
});

describe("fees: spreading a payment", () => {
  const dues = {
    instalments: [
      inst(
        "q1",
        [
          ["tuition", 9000],
          ["lab", 1000],
        ],
        300,
      ),
      inst("q2", [["tuition", 9000]], 0),
    ],
  };

  it("pays the oldest instalment's heads, then its fine, then the next", () => {
    expect(amountFor(dues, ["q1", "q2"])).toBe(19300);
    const all = allocate(dues, ["q1", "q2"], 19300);
    expect(all.left).toBe(0);
    expect(all.lines).toEqual([
      { instalmentId: "q1", headId: "tuition", amount: 9000 },
      { instalmentId: "q1", headId: "lab", amount: 1000 },
      { instalmentId: "q1", headId: null, amount: 300 },
      { instalmentId: "q2", headId: "tuition", amount: 9000 },
    ]);
  });

  it("stops where a part payment runs out, and keeps what didn't fit", () => {
    const part = allocate(dues, ["q1", "q2"], 9500);
    expect(part.lines).toEqual([
      { instalmentId: "q1", headId: "tuition", amount: 9000 },
      { instalmentId: "q1", headId: "lab", amount: 500 },
    ]);
    expect(allocate(dues, ["q2"], 10000)).toMatchObject({ left: 1000 });
  });

  it("leaves out a fine being let go", () => {
    const skip = new Set(["q1"]);
    expect(amountFor(dues, ["q1"], skip)).toBe(10000);
    expect(allocate(dues, ["q1"], 10000, skip).lines.some((l) => l.headId === null)).toBe(false);
  });
});

describe("fees: what the API accepts", () => {
  it("needs a cheque number for a cheque and refuses part rupees", () => {
    const base = {
      studentId: "0190b6a4-0000-7000-8000-000000000001",
      instalmentIds: ["0190b6a4-0000-7000-8000-000000000002"],
      amount: 500,
      mode: "cheque",
      paidOn: "2026-12-16",
    };
    expect(CollectBody.safeParse(base).success).toBe(false);
    expect(CollectBody.safeParse({ ...base, reference: "004512" }).success).toBe(true);
    expect(CollectBody.safeParse({ ...base, mode: "cash", amount: 500.5 }).success).toBe(false);
    expect(CollectBody.safeParse({ ...base, mode: "online" }).success).toBe(false);
  });

  it("keeps percentages at most 100 and instalment names unique", () => {
    expect(ConcessionBody.safeParse({ name: "Sibling", mode: "percent", value: 120 }).success).toBe(false);
    expect(ConcessionBody.safeParse({ name: "Sibling", mode: "amount", value: 1200 }).success).toBe(true);
    const plan = FeePlanBody.safeParse({
      instalments: [
        { name: "Term 1", dueOn: "2026-04-10", amounts: {} },
        { name: "term 1", dueOn: "2026-10-10", amounts: {} },
      ],
    });
    expect(plan.success).toBe(false);
  });

  it("checks the receipt prefix and the Razorpay key id", () => {
    const s = FeeSettingsBody.parse({ lateFine: {}, reminders: {}, receiptPrefix: "sa-fee" });
    expect(s.receiptPrefix).toBe("SA-FEE");
    expect(s.reminders).toEqual({ beforeDays: 3, overdueEvery: 7, overdueMax: 3, perFamilyMonthly: 4 });
    expect(FeeSettingsBody.safeParse({ lateFine: {}, reminders: {}, receiptPrefix: "R/1" }).success).toBe(false);
    expect(GatewayBody.safeParse({ provider: "razorpay", keyId: "abc" }).success).toBe(false);
    expect(GatewayBody.safeParse({ provider: "razorpay", keyId: "rzp_test_AbC123xyz" }).success).toBe(true);
    expect(GatewayBody.safeParse({ provider: "test" }).success).toBe(true);
  });

  it("reads notify settings saved before fee messages existed", () => {
    const old = { notice: { sms: "never", whatsapp: "never" }, urgent: { sms: "always", whatsapp: "never" }, attendance: { sms: "no_app", whatsapp: "never" } };
    expect(NotifySettings.parse(old)).toMatchObject({ fees: { sms: "no_app", whatsapp: "never" }, receipt: { sms: "never", whatsapp: "never" } });
  });
});
