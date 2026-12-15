import { describe, expect, it } from "vitest";
import { ago, firstName, formatWhen, greeting, greetingKey, indiaHour } from "../src/lib/format";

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

describe("when things happened", () => {
  const now = new Date("2026-12-15T14:00:00Z"); // 7:30 pm on 15 Dec in India

  it("says how long ago for the last week, by India's calendar", () => {
    expect(ago("2026-12-15T13:59:30Z", now)).toEqual({ key: "time.justNow" });
    expect(ago("2026-12-15T14:00:20Z", now)).toEqual({ key: "time.justNow" }); // a clock a little behind
    expect(ago("2026-12-15T13:35:00Z", now)).toEqual({ key: "time.minAgo", n: 25 });
    expect(ago("2026-12-15T09:00:00Z", now)).toEqual({ key: "time.hAgo", n: 5 });
    expect(ago("2026-12-14T18:31:00Z", now)).toEqual({ key: "time.hAgo", n: 19 }); // 12:01 am today in India
    expect(ago("2026-12-14T18:29:00Z", now)).toEqual({ key: "time.yesterday" }); // 11:59 pm yesterday
    expect(ago("2026-12-13T20:00:00Z", now)).toEqual({ key: "time.yesterday" }); // 1:30 am on the 14th, 36 hours back
    expect(ago("2026-12-13T10:00:00Z", now)).toEqual({ key: "time.daysAgo", n: 2 });
    expect(ago("2026-12-12T10:00:00Z", now)).toEqual({ key: "time.daysAgo", n: 3 });
    expect(ago("2026-12-08T10:00:00Z", now)).toBeNull();
  });

  it("writes the date and time in India, in English or Hindi", () => {
    expect(formatWhen("2026-12-15T14:23:00Z", "en", now)).toBe("15 Dec, 7:53 pm");
    expect(formatWhen("2026-12-15T03:05:00Z", "en", now)).toBe("15 Dec, 8:35 am");
    expect(formatWhen("2026-12-15T14:23:00Z", "hi", now)).toBe("15 दिस॰, शाम 7:53");
    expect(formatWhen("2026-12-15T08:00:00Z", "hi", now)).toBe("15 दिस॰, दोपहर 1:30");
    expect(formatWhen("2025-06-01T06:30:00Z", "en", now)).toBe("1 Jun 2025, 12:00 pm");
  });

  it("greets with a key for either language", () => {
    expect(greetingKey(new Date("2026-12-14T02:30:00Z"))).toBe("greeting.morning");
    expect(greetingKey(new Date("2026-12-14T11:30:00Z"))).toBe("greeting.evening");
  });
});
