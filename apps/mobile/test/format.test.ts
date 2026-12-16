import { describe, expect, it } from "vitest";
import {
  ago,
  clockLabel,
  dayTitle,
  firstName,
  formatWhen,
  greeting,
  greetingKey,
  indiaDate,
  indiaHour,
  indiaMinutes,
  monthTitle,
  shiftMonth,
  timeLabel,
  weekday,
} from "../src/lib/format";
import { nowAndNext } from "../src/lib/periods";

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

describe("days and periods", () => {
  it("knows the day in India, which starts five and a half hours before UTC's", () => {
    expect(indiaDate(new Date("2026-12-15T18:29:00Z"))).toBe("2026-12-15");
    expect(indiaDate(new Date("2026-12-15T18:30:00Z"))).toBe("2026-12-16");
    expect(indiaMinutes(new Date("2026-12-16T02:40:00Z"))).toBe(8 * 60 + 10);
  });

  it("names days, months and clock times in both languages", () => {
    expect(dayTitle("2026-12-16")).toBe("Wednesday, 16 Dec");
    expect(dayTitle("2026-12-20", "hi")).toBe("रविवार, 20 दिस॰");
    expect(weekday(6, "en", true)).toBe("Sat");
    expect(monthTitle("2027-01", "hi")).toBe("जनवरी 2027");
    expect(clockLabel("08:10")).toBe("8:10 am");
    expect(clockLabel("12:55")).toBe("12:55 pm");
    expect(clockLabel("14:15", "hi")).toBe("दोपहर 2:15");
    expect(timeLabel("2026-12-16T03:35:00Z")).toBe("9:05 am");
  });

  it("steps months across the year's end", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });

  it("finds the period on now and the next one", () => {
    const e = (periodNo: number, starts: string, ends: string) => ({
      day: 3,
      periodNo,
      starts,
      ends,
      section: { id: "s", label: "6 A" },
      subject: "English",
      teacher: null,
      label: null,
    });
    const day = [e(2, "08:50", "09:30"), e(1, "08:10", "08:50")];
    expect(nowAndNext(day, 8 * 60 + 20).current?.periodNo).toBe(1);
    expect(nowAndNext(day, 8 * 60 + 20).next?.periodNo).toBe(2);
    expect(nowAndNext(day, 7 * 60).current).toBeNull();
    expect(nowAndNext(day, 7 * 60).next?.periodNo).toBe(1);
    expect(nowAndNext(day, 10 * 60).next).toBeNull();
  });
});
