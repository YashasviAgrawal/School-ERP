import { MAX_LEAVE_DAYS, RaiseRequest } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { MEETING_TIMES, clampDays, dobLabel, leaveStarts, leaveTo, newClientKey, parseDob, splitRequests, statusTone } from "../src/lib/requests";

describe("leave days", () => {
  it("a leave of n days ends n - 1 days after it starts", () => {
    expect(leaveTo("2026-12-23", 1)).toBe("2026-12-23");
    expect(leaveTo("2026-12-30", 3)).toBe("2027-01-01");
    expect(leaveTo("2026-12-23", 0)).toBe("2026-12-23");
  });

  it("keeps the number of days between one and the school's limit", () => {
    expect(clampDays(0)).toBe(1);
    expect(clampDays(4)).toBe(4);
    expect(clampDays(MAX_LEAVE_DAYS + 5)).toBe(MAX_LEAVE_DAYS);
  });

  it("offers a week back and a month ahead, today among them", () => {
    const days = leaveStarts("2026-12-22");
    expect(days[0]).toBe("2026-12-15");
    expect(days).toContain("2026-12-22");
    expect(days.at(-1)).toBe("2027-01-21");
  });
});

describe("date of birth as parents type it", () => {
  it("reads day-month-year with any separator, and the ISO form", () => {
    expect(parseDob("21-08-2014")).toBe("2014-08-21");
    expect(parseDob("21/8/2014")).toBe("2014-08-21");
    expect(parseDob(" 1.2.2015 ")).toBe("2015-02-01");
    expect(parseDob("2014-08-21")).toBe("2014-08-21");
  });

  it("refuses days that don't exist, the future and nonsense", () => {
    expect(parseDob("31-02-2014")).toBeNull();
    expect(parseDob("21-13-2014")).toBeNull();
    expect(parseDob("21-08-2099")).toBeNull();
    expect(parseDob("21 August 2014")).toBeNull();
    expect(parseDob("")).toBeNull();
  });

  it("shows the kept date the way it is typed", () => {
    expect(dobLabel("2014-08-21")).toBe("21-08-2014");
    expect(dobLabel("Aarav")).toBe("Aarav");
  });
});

describe("lists and statuses", () => {
  it("puts open requests first, each part newest first", () => {
    const items = [
      { id: "a", status: "approved" as const, updatedAt: "2026-12-20T10:00:00Z" },
      { id: "b", status: "submitted" as const, updatedAt: "2026-12-19T10:00:00Z" },
      { id: "c", status: "in_review" as const, updatedAt: "2026-12-21T10:00:00Z" },
      { id: "d", status: "withdrawn" as const, updatedAt: "2026-12-22T10:00:00Z" },
    ];
    const { open, closed } = splitRequests(items);
    expect(open.map((r) => r.id)).toEqual(["c", "b"]);
    expect(closed.map((r) => r.id)).toEqual(["d", "a"]);
  });

  it("colours each status by what it means", () => {
    expect(statusTone("submitted")).toBe("warning");
    expect(statusTone("in_review")).toBe("info");
    expect(statusTone("approved")).toBe("success");
    expect(statusTone("resolved")).toBe("success");
    expect(statusTone("rejected")).toBe("danger");
    expect(statusTone("withdrawn")).toBe("muted");
  });
});

describe("sending", () => {
  it("makes a fresh client key the API accepts", () => {
    const a = newClientKey();
    expect(a).not.toBe(newClientKey());
    const body = { kind: "query", studentId: "01a28043-9662-721d-a819-3eb02a8aa579", clientKey: a, details: "When is the PTM?" };
    expect(RaiseRequest.safeParse(body).success).toBe(true);
  });

  it("offers meeting times every half hour from 8 am to 4 pm", () => {
    expect(MEETING_TIMES[0]).toBe("08:00");
    expect(MEETING_TIMES).toContain("14:30");
    expect(MEETING_TIMES.at(-1)).toBe("16:00");
  });
});
