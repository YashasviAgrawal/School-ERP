import { describe, expect, it } from "vitest";
import { changes } from "../src/audit";

describe("audit changes", () => {
  it("keeps only what changed and hides secrets", () => {
    const d = changes(
      { name: "Admin", roleId: "r1", passwordHash: "abc", updatedAt: new Date(1) },
      { name: "Admin", roleId: "r2", passwordHash: "def", updatedAt: new Date(2) },
    );
    expect(d).toEqual({ before: { roleId: "r1", passwordHash: "[redacted]" }, after: { roleId: "r2", passwordHash: "[redacted]" } });
  });

  it("records a creation or a deletion whole", () => {
    expect(changes(null, { name: "Class 5", token: "t" })).toEqual({ before: null, after: { name: "Class 5", token: "[redacted]" } });
    expect(changes({ name: "Class 5" }, null)).toEqual({ before: { name: "Class 5" }, after: null });
  });
});
