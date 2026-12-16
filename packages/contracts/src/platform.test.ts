import { describe, expect, it } from "vitest";
import { groupVisits, visitPlace, type PlatformVisitView } from "./platform";

const SCHOOL = "01a275ab-3e24-71de-8220-92e1ec6ecdad";
const ana = { id: "01a275ab-0000-7000-8000-000000000001", name: "Ana", role: "support" as const };
const ravi = { id: "01a275ab-0000-7000-8000-000000000002", name: "Ravi", role: "super_admin" as const };
let n = 0;
const visit = (minutesAgo: number, v: Partial<PlatformVisitView> = {}): PlatformVisitView => ({
  id: `01a275ab-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  at: new Date(Date.UTC(2026, 11, 14, 12, 0) - minutesAgo * 60_000).toISOString(),
  who: ana,
  reason: "Support request from the school",
  access: "read",
  method: "GET",
  path: `/api/v2/platform/schools/${SCHOOL}/admins`,
  ...v,
});

describe("visitPlace", () => {
  it("names the screen a visit opened", () => {
    expect(visitPlace(`/api/v2/platform/schools/${SCHOOL}/admins`)).toBe("admins");
    expect(visitPlace(`/api/v2/platform/schools/${SCHOOL}/support`)).toBe("support view");
    expect(visitPlace(`/api/v2/platform/schools/${SCHOOL}/exports`)).toBe("data export");
    expect(visitPlace(`/api/v2/platform/schools/${SCHOOL}/exports/${ana.id}/download`)).toBe("export download");
    expect(visitPlace(`/api/v2/platform/schools/${SCHOOL}/logo`)).toBeNull();
    expect(visitPlace(null)).toBeNull();
  });
});

describe("groupVisits", () => {
  it("folds looks by one person for one reason close together, newest first", () => {
    const groups = groupVisits([
      visit(0, { path: `/api/v2/platform/schools/${SCHOOL}/support` }),
      visit(5),
      visit(20),
      visit(90), // more than 30 minutes before the previous look: a new visit
    ]);
    expect(groups.map((g) => g.count)).toEqual([3, 1]);
    expect(groups[0]!.at).toBe(visit(0).at);
    expect(groups[0]!.firstAt).toBe(visit(20).at);
    expect(groups[0]!.places).toEqual(["support view", "admins"]);
  });

  it("never folds changes, other people or other reasons", () => {
    const groups = groupVisits([
      visit(0),
      visit(1, { access: "write", reason: "Changed the school's logo" }),
      visit(2, { access: "write", reason: "Changed the school's logo" }),
      visit(3, { who: ravi }),
      visit(4, { reason: "Checking a problem the school reported" }),
      visit(5),
    ]);
    expect(groups.map((g) => g.count)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it("keeps every visit counted", () => {
    const items = Array.from({ length: 12 }, (_, i) => visit(i * 4));
    const groups = groupVisits(items);
    expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(items.length);
  });
});
