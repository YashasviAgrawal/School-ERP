import { describe, expect, it } from "vitest";
import { countdown, idleKey, idleState, parseLastActive, sameIdleState } from "../src/lib/idle";

const MIN = 60_000;

describe("signing out when idle", () => {
  it("keeps the person signed in until the last minute, then counts down, then signs out", () => {
    const t0 = 1_800_000_000_000;
    expect(idleState(t0, t0, 30 * MIN)).toEqual({ phase: "active" });
    expect(idleState(t0, t0 + 28 * MIN, 30 * MIN)).toEqual({ phase: "active" });
    expect(idleState(t0, t0 + 29 * MIN, 30 * MIN)).toEqual({ phase: "warning", secondsLeft: 60 });
    expect(idleState(t0, t0 + 29 * MIN + 18_500, 30 * MIN)).toEqual({ phase: "warning", secondsLeft: 42 });
    expect(idleState(t0, t0 + 30 * MIN, 30 * MIN)).toEqual({ phase: "expired" });
    expect(idleState(t0, t0 + 5 * 60 * MIN, 30 * MIN)).toEqual({ phase: "expired" });
  });

  it("warns for half the time when the limit is shorter than two minutes", () => {
    expect(idleState(0, 30_000, MIN)).toEqual({ phase: "warning", secondsLeft: 30 });
    expect(idleState(0, 29_000, MIN)).toEqual({ phase: "active" });
  });

  it("reads the shared time, ignoring junk and never trusting a time ahead of the clock", () => {
    const now = 1_800_000_000_000;
    expect(parseLastActive(String(now - 5000), now)).toBe(now - 5000);
    expect(parseLastActive(String(now + 3_600_000), now)).toBe(now);
    for (const junk of [null, undefined, "", "soon", "12", "1e12", "-1800000000000", "1800000000000.5"]) expect(parseLastActive(junk, now)).toBeNull();
  });

  it("keeps one key per panel, and shows the countdown as minutes and seconds", () => {
    expect(idleKey("admin")).toBe("erp.admin.lastActive");
    expect(idleKey("console")).toBe("erp.console.lastActive");
    expect(countdown(60)).toBe("1:00");
    expect(countdown(42)).toBe("0:42");
    expect(countdown(5)).toBe("0:05");
    expect(countdown(-3)).toBe("0:00");
  });

  it("tells whether the screen needs redrawing", () => {
    expect(sameIdleState({ phase: "active" }, { phase: "active" })).toBe(true);
    expect(sameIdleState({ phase: "warning", secondsLeft: 5 }, { phase: "warning", secondsLeft: 5 })).toBe(true);
    expect(sameIdleState({ phase: "warning", secondsLeft: 5 }, { phase: "warning", secondsLeft: 4 })).toBe(false);
    expect(sameIdleState({ phase: "active" }, { phase: "warning", secondsLeft: 60 })).toBe(false);
  });
});
