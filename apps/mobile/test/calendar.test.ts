import type { CalendarItem } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import type { T } from "../src/i18n";
import { translate } from "../src/i18n/translate";
import { byDay, comingUp, firstDay, forWords, linkFor, listOf, monthBounds, monthWeeks, timeWords } from "../src/lib/calendar";

const item = (over: Partial<CalendarItem>): CalendarItem => ({
  key: `event:${over.title ?? "x"}`,
  kind: "event",
  id: "e1",
  title: "Annual sports day",
  startsOn: "2027-01-20",
  endsOn: "2027-01-20",
  startsAt: null,
  endsAt: null,
  place: null,
  details: null,
  audience: "school",
  classIds: [],
  appliesTo: "Whole school",
  by: null,
  editable: false,
  ...over,
});
const en: T = (key, vars) => translate("en", key, vars);
const hi: T = (key, vars) => translate("hi", key, vars);

describe("the month", () => {
  it("knows its first and last day, February and the year's end included", () => {
    expect(monthBounds("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthBounds("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("lays the days out in weeks from Monday", () => {
    const weeks = monthWeeks("2026-12"); // 1 December 2026 is a Tuesday
    expect(weeks[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weeks.at(-1)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null, null]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(monthWeeks("2027-02")[0]![0]).toBe("2027-02-01"); // a Monday: no blank before it
  });
});

describe("entries by day", () => {
  const breakTime = item({ kind: "holiday", key: "holiday:w", title: "Winter break", startsOn: "2026-12-25", endsOn: "2027-01-01" });
  const quiz = item({ key: "event:q", title: "Inter-house quiz finals", startsOn: "2026-12-24", endsOn: "2026-12-24" });

  it("puts an entry of several days on each of them, within the range", () => {
    const days = byDay([breakTime, quiz], "2026-12-01", "2026-12-31");
    expect(days.get("2026-12-24")!.map((i) => i.title)).toEqual(["Inter-house quiz finals"]);
    expect(days.get("2026-12-25")!.map((i) => i.title)).toEqual(["Winter break"]);
    expect(days.get("2026-12-31")!.map((i) => i.title)).toEqual(["Winter break"]);
    expect(days.has("2027-01-01")).toBe(false);
  });

  it("lists each entry once, under its first day in the month", () => {
    expect(listOf([breakTime, quiz], "2027-01-01", "2027-01-31")).toEqual([{ day: "2027-01-01", items: [breakTime] }]);
    const dec = listOf([breakTime, quiz], "2026-12-01", "2026-12-31");
    expect(dec.map((g) => g.day)).toEqual(["2026-12-24", "2026-12-25"]);
  });

  it("opens a month on today, else on its first day with something on", () => {
    const days = byDay([quiz], "2026-12-01", "2026-12-31");
    expect(firstDay("2026-12", "2026-12-22", days)).toBe("2026-12-22");
    expect(firstDay("2026-12", "2026-11-30", days)).toBe("2026-12-24");
    expect(firstDay("2027-03", "2026-12-22", new Map())).toBe("2027-03-01");
  });

  it("comes up with what is on now and still to come, soonest first", () => {
    const past = item({ key: "event:p", title: "Annual day", startsOn: "2026-11-28", endsOn: "2026-11-28" });
    expect(comingUp([past, quiz, breakTime], "2026-12-26").map((i) => i.title)).toEqual(["Winter break"]);
    expect(comingUp([past, quiz, breakTime], "2026-12-22", 1).map((i) => i.title)).toEqual(["Inter-house quiz finals"]);
  });
});

describe("the words", () => {
  it("says the time in the reader's language", () => {
    expect(timeWords({ startsAt: "09:00", endsAt: "12:30" }, en, "en")).toBe("9:00 am to 12:30 pm");
    expect(timeWords({ startsAt: "10:00", endsAt: null }, en, "en")).toBe("From 10:00 am");
    expect(timeWords({ startsAt: null, endsAt: null }, en, "en")).toBe("All day");
    expect(timeWords({ startsAt: "09:00", endsAt: "12:30" }, hi, "hi")).toBe("सुबह 9:00 से दोपहर 12:30 तक");
  });

  it("says who it is for, translating all but class names", () => {
    expect(forWords(item({}), hi)).toBe("पूरा स्कूल");
    expect(forWords(item({ audience: "staff", appliesTo: "Staff only" }), en)).toBe("Staff only");
    expect(forWords(item({ audience: "classes", appliesTo: "Class 6, Class 7" }), hi)).toBe("Class 6, Class 7");
  });
});

describe("a tapped message opens", () => {
  it("the calendar on an event's day, with the child it is about", () => {
    expect(linkFor({ eventId: "e1", on: "2026-12-24", studentId: "s1" })).toEqual({ pathname: "/calendar", params: { studentId: "s1", day: "2026-12-24" } });
    expect(linkFor({ eventId: "e1" })).toEqual({ pathname: "/calendar", params: {} });
    expect(linkFor({ eventId: "e1", on: "soon" })).toEqual({ pathname: "/calendar", params: {} });
  });

  it("Exams for a family's class test, Class tests for a teacher's", () => {
    expect(linkFor({ testId: "t1", studentId: "s1" })).toEqual({ pathname: "/exams", params: { studentId: "s1" } });
    expect(linkFor({ testId: "t1" })).toEqual({ pathname: "/tests", params: {} });
  });

  it("the request, the notice, the mark sheet, the exam or the fees as before", () => {
    expect(linkFor({ requestId: "r1", studentId: "s1" })).toEqual({ pathname: "/request/[id]", params: { id: "r1" } });
    expect(linkFor({ noticeId: "n1" })).toEqual({ pathname: "/notice/[id]", params: { id: "n1" } });
    expect(linkFor({ sheetId: "m1" })).toEqual({ pathname: "/marks/[id]", params: { id: "m1" } });
    expect(linkFor({ examId: "x1", studentId: "s1" })).toEqual({ pathname: "/exams", params: { studentId: "s1" } });
    expect(linkFor({ kind: "fee_receipt", studentId: "s1" })).toEqual({ pathname: "/fees", params: { studentId: "s1" } });
  });

  it("the child's attendance on the month for an absence, a missed period or either taken back", () => {
    for (const kind of ["absence", "absence_withdrawn", "period", "period_withdrawn"])
      expect(linkFor({ kind, studentId: "s1", date: "2026-11-03" })).toEqual({ pathname: "/attendance", params: { studentId: "s1", month: "2026-11" } });
    expect(linkFor({ kind: "period_withdrawn", studentId: "s1" })).toEqual({ pathname: "/attendance", params: { studentId: "s1" } });
    expect(linkFor({ kind: "absence", studentId: "s1", date: "today" })).toEqual({ pathname: "/attendance", params: { studentId: "s1" } });
  });

  it("the child's diary for the evening diary, the fees for a credit, and Privacy for a data request", () => {
    expect(linkFor({ kind: "diary", studentId: "s1", date: "2026-12-24" })).toEqual({ pathname: "/homework", params: { studentId: "s1" } });
    expect(linkFor({ kind: "fee_credit", creditId: "c1", studentId: "s1" })).toEqual({ pathname: "/fees", params: { studentId: "s1" } });
    // its requestId is a data request's, not a parent request's
    expect(linkFor({ kind: "data_request", requestId: "d1" })).toEqual({ pathname: "/privacy", params: {} });
  });

  it("nothing for a message that points nowhere", () => {
    expect(linkFor({ kind: "something_new" })).toBeNull();
    expect(linkFor(undefined)).toBeNull();
    expect(linkFor({ noticeId: 5 })).toBeNull();
  });
});
