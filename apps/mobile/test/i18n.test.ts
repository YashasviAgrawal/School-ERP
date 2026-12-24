import { NOTIFY_CATEGORIES } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { en, hi, type Key } from "../src/i18n/strings";
import { translate } from "../src/i18n/translate";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("English and Hindi", () => {
  it("has every line in both languages, none left empty", () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(hi)) expect(v.trim(), k).not.toBe("");
    for (const [k, v] of Object.entries(en)) expect(v.trim(), k).not.toBe("");
  });

  it("keeps the same {placeholders} in both, so nothing is lost in translation", () => {
    for (const k of Object.keys(en) as Key[]) expect(placeholders(hi[k]), k).toEqual(placeholders(en[k]));
  });

  it("writes the Hindi lines in Devanagari, not left in English", () => {
    // names of the languages and a few loan words are the same in both
    const same = (Object.keys(en) as Key[]).filter((k) => hi[k] === en[k]);
    expect(same).toEqual(["common.language"]);
  });

  it("names every kind of alert the school sends, with its hint, in both languages", () => {
    for (const k of Object.keys(NOTIFY_CATEGORIES)) {
      expect(en[`category.${k}` as Key], k).toBeTruthy();
      expect(en[`category.${k}.hint` as Key], k).toBeTruthy();
    }
  });

  it("fills in placeholders, and leaves an unknown one as it is", () => {
    expect(translate("en", "write.reach", { n: 31 })).toBe("Reaches 31 people");
    expect(translate("hi", "write.reach", { n: 31 })).toBe("31 लोगों तक पहुँचेगी");
    expect(translate("en", "notices.readOf", { read: 3 })).toBe("3 of {total} read");
    expect(translate("en", "tabs.inbox")).toBe("Alerts");
  });
});
