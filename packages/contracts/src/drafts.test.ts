import { describe, expect, it } from "vitest";
import { DRAFT_DAYS, DRAFT_LIMIT, type DraftKv, createDrafts, mergeTyped, sheetDraft } from "./drafts";

function memoryKv() {
  const data = new Map<string, string>();
  const kv: DraftKv & { data: Map<string, string> } = {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => {
      if (v === null) data.delete(k);
      else data.set(k, v);
    },
  };
  return kv;
}

const A = "membership-a";
const B = "membership-b";

describe("drafts kept on the device", () => {
  it("keeps a draft per person and form, and gives it back with when it was typed", async () => {
    const kv = memoryKv();
    const at = new Date("2026-12-24T10:42:00Z");
    const drafts = createDrafts(kv, () => at);
    await drafts.put(A, "notice", { title: "PTM on Saturday" });
    await drafts.put(B, "notice", { title: "Someone else's" });
    expect(await drafts.read(A, "notice")).toEqual({ savedAt: at.toISOString(), data: { title: "PTM on Saturday" } });
    expect(await drafts.read(A, "diary:")).toBeNull();
    expect((await drafts.read<{ title: string }>(B, "notice"))?.data.title).toBe("Someone else's");
  });

  it("a newer save replaces the older one, and drop forgets it", async () => {
    const drafts = createDrafts(memoryKv());
    await drafts.put(A, "request:s1", { details: "Fev" });
    await drafts.put(A, "request:s1", { details: "Fever since last night" });
    expect((await drafts.read<{ details: string }>(A, "request:s1"))?.data.details).toBe("Fever since last night");
    await drafts.drop(A, "request:s1");
    expect(await drafts.read(A, "request:s1")).toBeNull();
  });

  it(`drops a draft no one came back to in ${DRAFT_DAYS} days`, async () => {
    const kv = memoryKv();
    let now = new Date("2026-12-01T09:00:00Z");
    const drafts = createDrafts(kv, () => now);
    await drafts.put(A, "notice", { title: "Old" });
    now = new Date("2026-12-14T09:00:00Z");
    expect(await drafts.read(A, "notice")).not.toBeNull();
    now = new Date("2026-12-16T09:00:00Z");
    expect(await drafts.read(A, "notice")).toBeNull();
    expect([...kv.data.keys()].filter((k) => k.startsWith("draft:"))).toEqual([]);
    expect(JSON.parse(kv.data.get("drafts") ?? "[]")).toEqual([]);
  });

  it(`keeps at most ${DRAFT_LIMIT}, the oldest going first`, async () => {
    const kv = memoryKv();
    const drafts = createDrafts(kv);
    for (let i = 0; i <= DRAFT_LIMIT; i++) await drafts.put(A, `marks:${i}`, { i });
    expect(await drafts.read(A, "marks:0")).toBeNull();
    expect(await drafts.read(A, "marks:1")).not.toBeNull();
    expect(await drafts.read(A, `marks:${DRAFT_LIMIT}`)).not.toBeNull();
    expect([...kv.data.keys()].filter((k) => k.startsWith("draft:"))).toHaveLength(DRAFT_LIMIT);
  });

  it("two saves at once both stay, and sign-out leaves nothing anyone typed", async () => {
    const kv = memoryKv();
    const drafts = createDrafts(kv);
    await Promise.all([drafts.put(A, "notice", { a: 1 }), drafts.put(A, "diary:", { b: 2 }), drafts.put(B, "marks:x", { c: 3 })]);
    expect(JSON.parse(kv.data.get("drafts") ?? "[]")).toHaveLength(3);
    await drafts.clear();
    expect(kv.data.size).toBe(0);
    expect(await drafts.read(A, "notice")).toBeNull();
  });

  it("a broken or half-written entry reads as no draft", async () => {
    const kv = memoryKv();
    const drafts = createDrafts(kv);
    kv.data.set(`draft:${A}:notice`, "{not json");
    kv.data.set(`draft:${A}:diary:`, JSON.stringify({ data: { title: "x" } }));
    expect(await drafts.read(A, "notice")).toBeNull();
    expect(await drafts.read(A, "diary:")).toBeNull();
  });
});

describe("a mark sheet's draft", () => {
  const school = { s1: "45", s2: "", s3: "AB", s4: "" };

  it("keeps only the boxes changed from the school's sheet, with what the school had", () => {
    expect(sheetDraft(school, { s1: "45", s2: "38", s3: "AB", s4: "" })).toEqual({ base: { s2: "" }, typed: { s2: "38" } });
    expect(sheetDraft(school, { s1: "47", s2: "", s3: "ab ", s4: "12" })).toEqual({ base: { s1: "45", s4: "" }, typed: { s1: "47", s4: "12" } });
    expect(sheetDraft(school, { ...school })).toBeNull();
  });

  it("comes back over an unchanged sheet in full", () => {
    const d = sheetDraft(school, { s1: "47", s2: "38", s3: "AB", s4: "EX" })!;
    expect(mergeTyped(d, school)).toEqual({ texts: { s1: "47", s2: "38", s3: "AB", s4: "EX" }, kept: 3, skipped: 0 });
  });

  it("keeps the school's mark where someone saved it since, and counts it", () => {
    const d = sheetDraft(school, { s1: "47", s2: "38", s3: "AB", s4: "12" })!;
    // the class teacher saved s1 as 46 and s4 as 12 from the admin panel meanwhile
    const now = { s1: "46", s2: "", s3: "AB", s4: "12" };
    expect(mergeTyped(d, now)).toEqual({ texts: { s1: "46", s2: "38", s3: "AB", s4: "12" }, kept: 1, skipped: 1 });
  });

  it("leaves out a student no longer on the sheet, and a new student follows the school", () => {
    const d = sheetDraft(school, { s1: "45", s2: "38", s3: "AB", s4: "20" })!;
    const now = { s1: "45", s2: "", s3: "AB", s5: "" };
    expect(mergeTyped(d, now)).toEqual({ texts: { s1: "45", s2: "38", s3: "AB", s5: "" }, kept: 1, skipped: 0 });
  });
});
