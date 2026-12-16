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

  it("keeps money paid against an instalment outside the plan as paid ahead", () => {
    const d = computeDues(
      input({
        paid: [{ instalmentId: "old", headId: "tuition", amount: 4000, paidOn: "2026-05-01" }],
        otherInstalments: [{ id: "old", name: "Old term", dueOn: "2026-04-15", position: 0 }],
      }),
    );
    expect(d.instalments.find((i) => i.id === "old")).toMatchObject({ payable: 0, paid: 4000, advance: 4000, status: "paid" });
    expect(d.totals.advance).toBe(4000);
  });
});
