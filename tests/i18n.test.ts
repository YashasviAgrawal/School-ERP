/**
 * English and Hindi (doc, UX rules: "English and Hindi from day one,
 * switchable on the profile screen"). TypeScript already checks that hi.ts has
 * every key en.ts has; these tests check the words themselves.
 */
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { hi } from "@/lib/i18n/hi";
import { EN, translator, typeText } from "@/lib/i18n";
import { DEFAULT_TYPES } from "@/server/modules/requests/service";
import { editWindow, type WindowCode } from "@/server/modules/attendance/service";
import type { SheetLock } from "@/server/modules/assessments/marks";

type Leaf = { path: string; en: unknown; hi: unknown };

/** Every string (or function) in the dictionary, with its path. */
function leaves(a: unknown, b: unknown, path = ""): Leaf[] {
  if (typeof a === "string" || typeof a === "function") return [{ path, en: a, hi: b }];
  if (Array.isArray(a)) return a.flatMap((x, i) => leaves(x, (b as unknown[])?.[i], `${path}[${i}]`));
  if (a && typeof a === "object") return Object.keys(a).flatMap((k) => leaves((a as Record<string, unknown>)[k], (b as Record<string, unknown>)?.[k], path ? `${path}.${k}` : k));
  return [];
}

const call = (f: unknown) => (typeof f === "function" ? (f as (...a: unknown[]) => string)("Aarav", "Asha", "x") : f);
const DEVANAGARI = /[ऀ-ॿ]/;
// words a Hindi-speaking family says in English too
// (requests.ago only joins two translated values)
const SAME_IN_BOTH = new Set(["language.english", "language.hindi", "calType.ptm", "statusShort.present", "requests.ago", "teacher.nt.pdf", "fees.mode.upi"]);

describe("dictionaries", () => {
  const all = leaves(en, hi);

  it("has the same keys in both languages", () => {
    expect(all.length).toBeGreaterThan(300);
    for (const l of all) expect(l.hi, l.path).toBeDefined();
    // arrays (day names, quick-pick chips) are the same length
    expect(hi.days.short).toHaveLength(en.days.short.length);
    expect(hi.requests.form.reasons).toHaveLength(en.requests.form.reasons.length);
  });

  it("every Hindi string is written in Hindi, not left in English", () => {
    const untranslated = all.filter((l) => {
      if (SAME_IN_BOTH.has(l.path) || l.path.endsWith("[0]")) return false; // index 0 of day lists is a blank
      const h = String(call(l.hi) ?? "");
      return h !== "" && !DEVANAGARI.test(h);
    });
    expect(untranslated.map((l) => l.path)).toEqual([]);
  });

  it("no string is empty unless English is empty too", () => {
    for (const l of all) {
      const e = String(call(l.en) ?? "");
      const h = String(call(l.hi) ?? "");
      if (e) expect(h, l.path).not.toBe("");
    }
  });

  it("strings that take a value put it in the sentence", () => {
    expect(hi.home.inSchool("आरव")).toBe("आरव स्कूल में है");
    expect(en.home.inSchool("Aarav")).toBe("Aarav is in school");
    expect(hi.common.marksOf("18", "20")).toBe("20 में से 18 अंक");
    expect(en.requests.form.applyDays(1)).toBe("Apply for 1 day of leave");
    expect(en.requests.form.applyDays(3)).toBe("Apply for 3 days of leave");
    expect(hi.requests.form.applyDays(3)).toBe("3 दिन की छुट्टी के लिए आवेदन करें");
  });
});

describe("translator", () => {
  it("falls back to English for anything but hi", () => {
    expect(translator("hi").lang).toBe("hi");
    expect(translator("en")).toBe(EN);
    expect(translator(null)).toBe(EN);
    expect(translator("fr")).toBe(EN);
  });

  it("writes dates in the reader's language, with Latin digits", () => {
    const t = translator("hi");
    expect(t.date("2026-12-10", "weekday")).toBe("गुरुवार, 10 दिसंबर");
    expect(EN.date("2026-12-10", "weekday")).toBe("Thursday, 10 December");
    expect(t.month("2026-12")).toBe("दिसंबर 2026");
    expect(t.relative(new Date())).toBe("अभी");
    expect(EN.relative(new Date(Date.now() - 5 * 60_000))).toBe("5 min ago");
  });

  it("shows the school's default request types in Hindi, and a renamed one as the school wrote it", () => {
    const t = translator("hi");
    for (const d of DEFAULT_TYPES) {
      expect(DEVANAGARI.test(typeText(t, d.name)), d.name).toBe(true);
      expect(DEVANAGARI.test(typeText(t, d.description)), d.description).toBe(true);
      expect(typeText(EN, d.name)).toBe(d.name);
    }
    expect(typeText(t, "Bus pass")).toBe("Bus pass");
  });
  it("explains a locked attendance register in the teacher's language, matching the English the API sends", () => {
    const day: Parameters<typeof editWindow>[0]["day"] = { date: "2026-12-09", kind: "working" };
    const base = { date: "2026-12-09", today: "2026-12-09", day, marked: false, access: { mark: true, editPast: false }, teacherCanEditUntil: "end_of_day" as const, sessionClosed: false };
    const cases: [Parameters<typeof editWindow>[0], WindowCode | null][] = [
      [base, null],
      [{ ...base, marked: true }, "until_midnight"],
      [{ ...base, marked: true, teacherCanEditUntil: "never" }, "submitted"],
      [{ ...base, date: "2026-12-08" }, "late"],
      [{ ...base, date: "2026-12-01" }, "office_only"],
      [{ ...base, date: "2026-12-10" }, "future"],
      [{ ...base, access: { mark: false, editPast: false } }, "view_only"],
      [{ ...base, sessionClosed: true }, "closed"],
      [{ ...base, day: { date: "2026-12-09", kind: "holiday", title: "Diwali" } }, "holiday"],
      [{ ...base, day: { date: "2026-12-09", kind: "weekly_off", title: "Sunday" } }, "weekly_off"],
      [{ ...base, day: { date: "2026-12-09", kind: "outside_session" } }, "outside_session"],
      [{ ...base, marked: true, access: { mark: true, editPast: true } }, "audit"],
      [{ ...base, date: "2026-12-01", access: { mark: true, editPast: true } }, "past_edit"],
    ];
    for (const [input, code] of cases) {
      const w = editWindow(input);
      expect(w.code, JSON.stringify(input)).toBe(code);
      if (!code) continue;
      const say = (t: typeof EN) => {
        const v = t.teacher.att.why[code];
        return typeof v === "function" ? v(input.day.title) : v;
      };
      expect(say(EN)).toBe(w.reason);
      expect(DEVANAGARI.test(say(translator("hi"))), code).toBe(true);
    }
  });

  it("has words for every reason a marks sheet is locked", () => {
    const codes: SheetLock[] = ["not_held", "submitted_check", "submitted", "verified", "published_edit", "published", "not_yours"];
    for (const c of codes)
      for (const t of [EN, translator("hi")]) {
        const v = t.teacher.mk.lock[c];
        expect(typeof v === "function" ? v("10 Dec", true) : v, c).toBeTruthy();
      }
  });
});
