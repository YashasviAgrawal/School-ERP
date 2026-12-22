import type { CoverEntry, WeekEntry } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { en, hi } from "../src/i18n/strings";
import { periodsText, rollRows, withCovers } from "../src/lib/periods";

const S10A = { id: "00000000-0000-4000-8000-0000000010aa", label: "10 A" };
const S9B = { id: "00000000-0000-4000-8000-0000000009bb", label: "9 B" };

const own = (periodNo: number, starts: string, section = S10A, subject: string | null = "Mathematics", label: string | null = null): WeekEntry => ({
  day: 2,
  periodNo,
  starts,
  ends: starts,
  section,
  subject,
  teacher: "Sunita Verma",
  label,
});
const cover: CoverEntry = { periodNo: 2, starts: "08:50", ends: "09:30", section: S9B, subject: "Science", label: null, for: "Farah Siddiqui" };

describe("a teacher's rolls today", () => {
  const { periods } = withCovers([own(4, "10:30"), own(1, "08:10", S10A, null, "Library")], [cover], 2);

  it("come in time order, with each period's section, subject and time, and whom a cover is for", () => {
    const rows = rollRows(
      [
        { sectionId: S10A.id, periodNo: 4, taken: false, missing: 0 },
        { sectionId: S9B.id, periodNo: 2, taken: true, missing: 2 },
        { sectionId: S10A.id, periodNo: 1, taken: true, missing: 0 },
      ],
      periods,
    );
    expect(rows.map((r) => [r.periodNo, r.section, r.subject, r.starts, r.coverFor, r.taken, r.missing])).toEqual([
      [1, "10 A", "Library", "08:10", null, true, 0],
      [2, "9 B", "Science", "08:50", "Farah Siddiqui", true, 2],
      [4, "10 A", "Mathematics", "10:30", null, false, 0],
    ]);
  });

  it("names the periods a child missed", () => {
    expect(
      periodsText([
        { periodNo: 2, subject: "English" },
        { periodNo: 5, subject: null },
      ]),
    ).toBe("2 (English), 5");
  });

  it("are worded in Hindi too", () => {
    for (const k of Object.keys(en).filter((k) => k.startsWith("roll.") || k.startsWith("today.roll") || k.startsWith("cal.missed"))) {
      expect(hi[k as keyof typeof hi], k).toBeTruthy();
      // the same placeholders in both
      const marks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(marks(hi[k as keyof typeof hi]), k).toEqual(marks(en[k as keyof typeof en]));
    }
  });
});
