import { describe, expect, it } from "vitest";
import { firstName, greeting, indiaHour } from "../src/lib/format";

describe("India time", () => {
  it("reads the hour on a clock in India", () => {
    expect(indiaHour(new Date("2026-12-14T00:00:00Z"))).toBe(5);
    expect(indiaHour(new Date("2026-12-14T18:29:00Z"))).toBe(23);
    expect(indiaHour(new Date("2026-12-14T18:30:00Z"))).toBe(0);
  });

  it("greets by the time of day in India", () => {
    expect(greeting(new Date("2026-12-14T02:30:00Z"))).toBe("Good morning"); // 8:00
    expect(greeting(new Date("2026-12-14T06:30:00Z"))).toBe("Good afternoon"); // 12:00
    expect(greeting(new Date("2026-12-14T11:30:00Z"))).toBe("Good evening"); // 17:00
  });

  it("uses the first name", () => {
    expect(firstName("  Sunita Verma ")).toBe("Sunita");
  });
});
