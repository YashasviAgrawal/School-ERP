import type { DueInstalment, MyFees, StudentDues } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { daysBetween, defaultPick, feeCard, feesLine, owedOn, paidWithFines, pickTotal, togglePick, unpaid } from "../src/lib/fees";

const fine = (owed = 0) => ({ amount: owed, paid: 0, waived: 0, owed, days: owed ? 20 : 0 });

function inst(id: string, dueOn: string, balance: number, status: DueInstalment["status"], fineOwed = 0): DueInstalment {
  return {
    id,
    name: `Term ${id}`,
    dueOn,
    lines: [],
    payable: 12000,
    paid: 12000 - balance,
    balance,
    advance: 0,
    credit: 0,
    fine: fine(fineOwed),
    clearedOn: balance === 0 ? "2026-05-01" : null,
    status,
    daysOverdue: status === "overdue" ? 30 : 0,
  };
}

const dues: Pick<StudentDues, "instalments"> = {
  instalments: [
    inst("1", "2026-04-10", 0, "paid"),
    inst("2", "2026-07-10", 12000, "overdue", 300),
    inst("3", "2026-10-10", 12000, "overdue"),
    inst("4", "2027-01-10", 12000, "due"),
  ],
};

describe("paying fees in the app", () => {
  it("lists only what still asks for money, fines included", () => {
    expect(unpaid(dues).map((d) => d.id)).toEqual(["2", "3", "4"]);
    expect(owedOn(dues.instalments[1]!)).toBe(12300);
  });

  it("ticks everything overdue to start with, else the next one due", () => {
    expect(defaultPick(dues)).toEqual(["2", "3"]);
    const later = { instalments: [inst("1", "2026-04-10", 0, "paid"), inst("4", "2027-01-10", 12000, "due"), inst("5", "2027-03-10", 12000, "due")] };
    expect(defaultPick(later)).toEqual(["4"]);
    expect(defaultPick({ instalments: [inst("1", "2026-04-10", 0, "paid")] })).toEqual([]);
  });

  it("keeps older dues first: ticking a later one ticks the ones before it, unticking an earlier one unticks the later ones", () => {
    expect(togglePick(dues, [], "4")).toEqual(["2", "3", "4"]);
    expect(togglePick(dues, ["2", "3", "4"], "3")).toEqual(["2"]);
    expect(togglePick(dues, ["2", "3"], "2")).toEqual([]);
    expect(togglePick(dues, ["2"], "3")).toEqual(["2", "3"]);
    // a paid one cannot be ticked
    expect(togglePick(dues, ["2"], "1")).toEqual(["2"]);
  });

  it("adds up the ticked instalments with their fines", () => {
    expect(pickTotal(dues, ["2", "3"])).toBe(24300);
    expect(pickTotal(dues, [])).toBe(0);
  });
});

describe("the year's total paid", () => {
  it("counts late fines paid, so it matches the receipts", () => {
    const paidOff = { ...inst("1", "2026-04-10", 0, "paid"), fine: { amount: 500, paid: 500, waived: 0, owed: 0, days: 60 } };
    const waived = { ...inst("2", "2026-07-10", 0, "paid"), fine: { amount: 500, paid: 0, waived: 500, owed: 0, days: 40 } };
    expect(paidWithFines({ instalments: [paidOff, waived, inst("3", "2026-10-10", 12000, "overdue")] })).toBe(24500);
  });
});

describe("the fees line on the home screen", () => {
  const fees = (d: Partial<StudentDues>, today = "2026-12-21") =>
    ({
      today,
      dues: {
        plan: "published",
        newAdmission: false,
        instalments: [],
        totals: { payable: 0, paid: 0, balance: 0, fineOwed: 0, overdue: 0, due: 0, advance: 0, concession: 0 },
        next: null,
        ...d,
      },
    }) as Pick<MyFees, "dues" | "today">;

  it("leads with money overdue", () => {
    const f = fees({ totals: { payable: 24000, paid: 0, balance: 24000, fineOwed: 500, overdue: 24500, due: 24500, advance: 0, concession: 0 } });
    expect(feesLine(f)).toEqual({ kind: "overdue", amount: 24500 });
  });

  it("then the next amount due, marked when it is close", () => {
    const next = { id: "4", name: "Term 4", dueOn: "2027-01-02", amount: 12000, status: "due" as const };
    expect(feesLine(fees({ next }))).toEqual({ kind: "next", amount: 12000, date: "2027-01-02", soon: true });
    expect(feesLine(fees({ next: { ...next, dueOn: "2027-03-10" } }))).toMatchObject({ kind: "next", soon: false });
  });

  it("says all paid, or nothing when the school has not published the fees", () => {
    expect(feesLine(fees({}))).toEqual({ kind: "paid" });
    expect(feesLine(fees({ plan: "draft" }))).toEqual({ kind: "none" });
  });

  it("counts days between two dates", () => {
    expect(daysBetween("2026-12-21", "2027-01-02")).toBe(12);
    expect(daysBetween("2026-12-21", "2026-12-21")).toBe(0);
  });
});

describe("the fee card on a family's Home", () => {
  it("names the oldest overdue instalment and adds up everything overdue, fines included", () => {
    expect(feeCard({ ...dues, plan: "published" })).toEqual({
      kind: "due",
      name: "Term 2",
      count: 2,
      amount: 24300,
      dueOn: "2026-07-10",
      late: true,
      daysLate: 30,
      partPaid: false,
    });
  });

  it("else the next instalment due, marked part paid when some of it is in", () => {
    const part = { ...inst("4", "2027-01-10", 2000, "due"), paid: 1400, balance: 2000 };
    expect(feeCard({ plan: "published", instalments: [inst("1", "2026-04-10", 0, "paid"), part, inst("5", "2027-03-10", 12000, "due")] })).toMatchObject({
      kind: "due",
      name: "Term 4",
      count: 1,
      amount: 2000,
      late: false,
      partPaid: true,
    });
  });

  it("says all paid with the year's total, or nothing before the school publishes the fees", () => {
    expect(feeCard({ plan: "published", instalments: [inst("1", "2026-04-10", 0, "paid")] })).toEqual({ kind: "paid", paid: 12000 });
    expect(feeCard({ plan: "draft", instalments: dues.instalments })).toEqual({ kind: "none" });
  });
});
