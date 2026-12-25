import type { CoverEntry, WeekEntry } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { linkFor } from "../src/lib/calendar";
import { nowAndNext, withCovers } from "../src/lib/periods";

const S6A = { id: "00000000-0000-4000-8000-00000000006a", label: "6 A" };
const S6B = { id: "00000000-0000-4000-8000-00000000006b", label: "6 B" };
const S7A = { id: "00000000-0000-4000-8000-00000000007a", label: "7 A" };

const own = (day: number, periodNo: number, starts: string, ends: string, section = S6A): WeekEntry => ({
  day,
  periodNo,
  starts,
  ends,
  section,
  subject: "Mathematics",
  teacher: "Sunita Verma",
  label: null,
});
const cover = (periodNo: number, starts: string | null, ends: string | null, section = S6B): CoverEntry => ({
  periodNo,
  starts,
  ends,
  section,
  subject: periodNo ? "Science" : null,
  label: null,
  for: "Farah Siddiqui",
});

describe("a teacher's day with cover", () => {
  const week = [own(2, 1, "08:10", "08:50"), own(2, 3, "09:30", "10:10", S7A), own(3, 2, "08:50", "09:30")];

  it("slots the periods taken for a colleague in with the teacher's own, today only", () => {
    const { periods } = withCovers(week, [cover(7, "12:55", "13:35"), cover(2, "08:50", "09:30")], 2);
    const { sorted } = nowAndNext(periods, 0);
    expect(sorted.map((e) => [e.periodNo, e.section.label, e.coverFor ?? null])).toEqual([
      [1, "6 A", null],
      [2, "6 B", "Farah Siddiqui"],
      [3, "7 A", null],
      [7, "6 B", "Farah Siddiqui"],
    ]);
    // a cover period reads like any other: the subject, no teacher of its own
    expect(sorted[1]).toMatchObject({ day: 2, subject: "Science", teacher: null, starts: "08:50", ends: "09:30" });
  });

  it("keeps a covered register out of the periods and hands it back by section", () => {
    const { periods, registers } = withCovers(week, [cover(0, null, null, S7A), cover(4, "10:25", "11:05")], 2);
    expect(periods.filter((e) => e.coverFor).map((e) => e.periodNo)).toEqual([4]);
    expect([...registers]).toEqual([[S7A.id, "Farah Siddiqui"]]);
  });

  it("leaves out a period with no bell times, and changes nothing without cover", () => {
    expect(withCovers(week, [cover(9, null, null)], 2).periods).toHaveLength(2);
    const plain = withCovers(week, [], 3);
    expect(plain.periods.map((e) => e.periodNo)).toEqual([2]);
    expect(plain.registers.size).toBe(0);
  });
});

describe("a tapped cover alert", () => {
  it("opens Today on the day of the cover, and stays in Alerts for a later day", () => {
    expect(linkFor({ coverDate: "2026-12-22" }, "2026-12-22")).toEqual({ pathname: "/home", params: {} });
    expect(linkFor({ coverDate: "2026-12-23" }, "2026-12-22")).toBeNull();
  });
});
