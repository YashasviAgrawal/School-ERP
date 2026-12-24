import { describe, expect, it } from "vitest";
import { type DuesInput, type HeadRow, computeDues } from "../src/fees/dues";

const heads = new Map<string, HeadRow>([
  ["tuition", { id: "tuition", name: "Tuition", kind: "tuition", applies: "all", position: 0 }],
  ["bus", { id: "bus", name: "Transport", kind: "transport", applies: "opted", position: 1 }],
  ["adm", { id: "adm", name: "Admission", kind: "admission", applies: "new_admissions", position: 2 }],
]);

const plan: DuesInput["plan"] = {
  status: "published",
  instalments: [
    {
      id: "t1",
      name: "Term 1",
      dueOn: "2026-04-10",
      position: 0,
      amounts: [
        { headId: "tuition", amount: 12000 },
        { headId: "bus", amount: 3000 },
        { headId: "adm", amount: 5000 },
      ],
    },
    {
      id: "t2",
      name: "Term 2",
      dueOn: "2026-10-10",
      position: 1,
      amounts: [
        { headId: "tuition", amount: 12000 },
        { headId: "bus", amount: 3000 },
      ],
    },
  ],
};

const input = (over: Partial<DuesInput["student"]> = {}, rest: Partial<DuesInput> = {}): DuesInput => ({
  heads,
  plan,
  session: { startsOn: "2026-04-01", endsOn: "2027-03-31" },
  student: { joinedOn: null, leftOn: null, newAdmission: false, opted: new Map(), concessions: [], paid: [], otherInstalments: [], waived: new Map(), ...over },
  rule: { mode: "per_day", amount: 10, graceDays: 0, max: 500 },
  today: "2026-12-16",
  ...rest,
});

describe("fees: what a student owes", () => {
  it("charges every-student heads; transport only when added; admission only to new students", () => {
    const old = computeDues(input());
    expect(old.instalments.map((i) => [i.id, i.payable])).toEqual([
      ["t1", 12000],
      ["t2", 12000],
    ]);
    const bus = computeDues(input({ newAdmission: true, opted: new Map([["bus", 3600]]) }));
    expect(bus.instalments[0]!.lines.map((l) => [l.head, l.payable])).toEqual([
      ["Tuition", 12000],
      ["Transport", 3600],
      ["Admission", 5000],
    ]);
    expect(bus.totals.payable).toBe(12000 + 3600 + 5000 + 12000 + 3600);
  });

  it("takes concessions off: percentages add up, fixed amounts per head", () => {
    const d = computeDues(
      input({
        concessions: [
          { mode: "percent", value: 10, headIds: ["tuition"] },
          { mode: "amount", value: 500, headIds: [] },
        ],
      }),
    );
    expect(d.instalments[0]!.lines[0]).toMatchObject({ amount: 12000, concession: 1700, payable: 10300 });
    expect(d.totals.concession).toBe(3400);
  });

  it("starts a mid-year joiner from the instalment they join in", () => {
    const d = computeDues(input({ joinedOn: "2026-11-02" }));
    expect(d.instalments.map((i) => i.id)).toEqual(["t2"]);
  });

  it("stops fees for someone who left before an instalment's period", () => {
    const d = computeDues(input({ leftOn: "2026-08-31" }));
    expect(d.instalments.map((i) => i.id)).toEqual(["t1"]);
  });

  it("grows the late fine until the day an instalment is paid off, then keeps it", () => {
    const open = computeDues(input());
    // Term 1 unpaid since 10 April: 250 days at ₹10, capped at ₹500; Term 2 is 67 days late
    expect(open.instalments[0]).toMatchObject({ status: "overdue", daysOverdue: 250, fine: { amount: 500, owed: 500, days: 250 } });
    expect(open.instalments[1]!.fine).toMatchObject({ amount: 500, days: 67 });
    const paid = computeDues(input({ paid: [{ instalmentId: "t1", headId: "tuition", amount: 12000, paidOn: "2026-04-20" }] }));
    expect(paid.instalments[0]).toMatchObject({ balance: 0, clearedOn: "2026-04-20", fine: { amount: 100, owed: 100, days: 10 }, status: "overdue" });
    const fineToo = computeDues(
      input({
        paid: [
          { instalmentId: "t1", headId: "tuition", amount: 12000, paidOn: "2026-04-20" },
          { instalmentId: "t1", headId: null, amount: 100, paidOn: "2026-04-20" },
        ],
      }),
    );
    expect(fineToo.instalments[0]).toMatchObject({ status: "paid", daysOverdue: 0 });
    expect(fineToo.next).toMatchObject({ id: "t2", amount: 12500, status: "overdue" });
  });

  it("lets a waived fine go and counts part payments", () => {
    const d = computeDues(
      input({ paid: [{ instalmentId: "t2", headId: "tuition", amount: 5000, paidOn: "2026-11-01" }], waived: new Map([["t1", 500]]) }, { today: "2026-11-05" }),
    );
    expect(d.instalments[0]!.fine).toMatchObject({ amount: 500, waived: 500, owed: 0 });
    expect(d.instalments[1]).toMatchObject({ paid: 5000, balance: 7000, status: "overdue", daysOverdue: 26 });
    expect(d.totals).toMatchObject({ payable: 24000, paid: 5000, balance: 19000, fineOwed: 260, overdue: 19260, due: 19260 });
  });

  it("shows nothing owed before a plan is published, except to the office's preview", () => {
    const draft = { ...plan!, status: "draft" as const };
    expect(computeDues(input({}, { plan: draft }))).toMatchObject({ plan: "draft", instalments: [], totals: { due: 0 } });
    expect(computeDues(input({}, { plan: draft, includeDraft: true })).totals.payable).toBe(24000);
    expect(computeDues(input({}, { plan: null })).plan).toBe("none");
  });

  it("uses money paid against an instalment outside the plan (a class change) for the fees still owed", () => {
    const d = computeDues(
      input({
        paid: [{ instalmentId: "old", headId: "tuition", amount: 4000, paidOn: "2026-05-01" }],
        otherInstalments: [{ id: "old", name: "Old term", dueOn: "2026-04-15", position: 0 }],
      }),
    );
    expect(d.instalments.find((i) => i.id === "old")).toMatchObject({ payable: 0, paid: 4000, advance: 4000, status: "paid" });
    expect(d.instalments.find((i) => i.id === "t1")).toMatchObject({ payable: 12000, paid: 0, credit: 4000, balance: 8000, clearedOn: null });
    expect(d.totals).toMatchObject({ advance: 4000, balance: 8000 + 12000 });
    expect(d.credit).toMatchObject({ paidAhead: 4000, used: 4000, left: 0, overdrawn: 0 });
  });

  it("uses money paid beyond an instalment (a concession given after it was paid) for the next one", () => {
    const d = computeDues(
      input({
        paid: [{ instalmentId: "t1", headId: "tuition", amount: 12000, paidOn: "2026-04-05" }],
        concessions: [{ mode: "percent", value: 25, headIds: ["tuition"] }],
      }),
    );
    expect(d.instalments[0]).toMatchObject({ payable: 9000, paid: 12000, advance: 3000, balance: 0, status: "paid" });
    expect(d.instalments[1]).toMatchObject({ payable: 9000, credit: 3000, balance: 6000 });
    // the counter can only take what is still owed on each head
    expect(d.instalments[1]!.lines[0]).toMatchObject({ payable: 9000, paid: 0, balance: 6000 });
    expect(d.credit).toMatchObject({ paidAhead: 3000, used: 3000, left: 0 });
  });

  it("leaves money beyond the whole year's fees to refund or carry; refunds and carry-overs come out of it", () => {
    const paid = [
      { instalmentId: "t1", headId: "tuition", amount: 12000, paidOn: "2026-04-05" },
      { instalmentId: "t2", headId: "tuition", amount: 12000, paidOn: "2026-10-01" },
      { instalmentId: "old", headId: "tuition", amount: 5000, paidOn: "2026-05-01" },
    ];
    const otherInstalments = [{ id: "old", name: "Old term", dueOn: "2026-04-15", position: 0 }];
    expect(computeDues(input({ paid, otherInstalments })).credit).toMatchObject({ left: 5000, refunded: 0, carriedForward: 0 });
    const d = computeDues(input({ paid, otherInstalments, credits: { in: [], refunded: 2000, carriedOut: 1000 } }));
    // paid ahead is what was paid beyond the instalments before the refund and the carry-over
    expect(d.credit).toMatchObject({ paidAhead: 5000, used: 0, left: 2000, refunded: 2000, carriedForward: 1000, overdrawn: 0 });
    // the instalment the money was paid on now holds what is left of it; the year's fees stay paid
    expect(d.instalments.find((i) => i.id === "old")).toMatchObject({ paid: 2000, advance: 2000 });
    expect(d.totals).toMatchObject({ balance: 0, due: 0 });
  });

  it("pays this year's instalments with money brought forward, oldest first, from the day it came in", () => {
    const d = computeDues(input({ credits: { in: [{ amount: 15000, on: "2026-04-01", from: "2025-26" }], refunded: 0, carriedOut: 0 } }));
    expect(d.instalments[0]).toMatchObject({ credit: 12000, balance: 0, clearedOn: "2026-04-01", status: "paid", fine: { amount: 0 } });
    expect(d.instalments[1]).toMatchObject({ credit: 3000, balance: 9000 });
    expect(d.credit).toMatchObject({ broughtForward: 15000, used: 15000, left: 0, from: ["2025-26"] });
    expect(d.next).toMatchObject({ id: "t2", amount: 9000 + 500 });
    // money that came in after the due date: the late fine runs until then, and it doesn't pay the fine
    const late = computeDues(input({ credits: { in: [{ amount: 12000, on: "2026-05-01", from: "2025-26" }], refunded: 0, carriedOut: 0 } }));
    expect(late.instalments[0]).toMatchObject({ balance: 0, clearedOn: "2026-05-01", fine: { amount: 210, owed: 210 }, status: "overdue" });
    // more than this year's fees: the rest is left
    const more = computeDues(input({ credits: { in: [{ amount: 30000, on: "2026-04-01", from: "2025-26" }], refunded: 0, carriedOut: 0 } }));
    expect(more.credit).toMatchObject({ broughtForward: 30000, used: 24000, left: 6000 });
  });

  it("makes money refunded beyond what is paid ahead now (the fees went up afterwards) owed again", () => {
    const d = computeDues(
      input({ paid: [{ instalmentId: "t1", headId: "tuition", amount: 12000, paidOn: "2026-04-05" }], credits: { in: [], refunded: 3000, carriedOut: 0 } }),
    );
    expect(d.credit).toMatchObject({ left: 0, overdrawn: 3000 });
    expect(d.instalments[0]).toMatchObject({ paid: 9000, balance: 3000, clearedOn: null, status: "overdue" });
  });
});
