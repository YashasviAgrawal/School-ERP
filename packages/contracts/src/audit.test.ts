import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, AUDIT_KINDS, auditChangeText, auditChanges, EXPORT_LISTS } from "./index";

describe("the audit log in words", () => {
  it("spells out a change field by field, before and after", () => {
    expect(auditChanges("member.role", { role: "Teacher" }, { role: "Office staff" })).toEqual([{ label: "Role", before: "Teacher", after: "Office staff" }]);
    expect(auditChangeText("member.status", { status: "active" }, { status: "suspended" })).toBe("Access: Active → Suspended");
    expect(auditChangeText("request.resolve", { status: "Submitted" }, { status: "Resolved", certificate: "BC/2026-27/0004" })).toBe(
      "Status: Submitted → Resolved\nCertificate: BC/2026-27/0004",
    );
    // added and removed fields, and nothing for a field that stayed the same
    expect(auditChangeText("student.update", { name: "Aarav", rollNo: 4 }, { name: "Aarav", class: "6 A" })).toBe("Roll no.: was 4\nClass: 6 A");
  });

  it("reads a role's permissions by their names, and a download's filters as words", () => {
    expect(auditChangeText("role.permissions", { permissions: {} }, { permissions: { "students.view": "assigned" } })).toMatch(/: Own classes$/);
    expect(auditChangeText("data.export", null, { list: "Parents", rows: 3, filters: { q: "sharma", app: "never" } })).toBe(
      "List: Parents\nRows: 3\nFilters: Search: sharma, App: never",
    );
  });

  it("has a label for downloads, a filter for them, and a name for every list that downloads", () => {
    expect(AUDIT_ACTIONS["data.export"]).toBe("Downloaded a list to Excel");
    expect(AUDIT_KINDS.find((k) => k.v === "data.")?.label).toBe("Excel downloads");
    expect(Object.values(EXPORT_LISTS)).toContain("Audit log");
  });
});
