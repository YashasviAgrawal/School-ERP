import { describe, expect, it } from "vitest";
import { MODULE_KEYS, customModules, schoolModules } from "./index";

describe("a school's features", () => {
  const plan = ["people", "academics", "attendance", "fees"];

  it("are the plan's unless some were chosen by hand", () => {
    expect(schoolModules([], plan)).toEqual(plan);
    expect(schoolModules(null, plan)).toEqual(plan);
    expect(schoolModules(["people", "exams"], plan)).toEqual(["people", "exams"]);
  });

  it("keeps a choice by hand only when it differs from the plan, in the usual order", () => {
    // nothing chosen, or exactly the plan's (in any order): the school follows its plan
    expect(customModules(undefined, plan)).toEqual([]);
    expect(customModules(null, plan)).toEqual([]);
    expect(customModules(["fees", "attendance", "academics", "people"], plan)).toEqual([]);
    // more or fewer than the plan: kept, in the order the console lists them, without repeats
    expect(customModules(["fees", "people", "people"], plan)).toEqual(["people", "fees"]);
    expect(customModules([...plan, "exams"], plan)).toEqual(["people", "academics", "attendance", "exams", "fees"]);
    expect(customModules([...MODULE_KEYS].reverse(), plan)).toEqual(MODULE_KEYS);
  });
});
