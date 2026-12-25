import type { Me } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { keepBreadcrumb, scrubEvent, whoFromMe } from "../src/lib/error-reports-core";

describe("app error reports", () => {
  it("are tagged with the school and role, never the person", () => {
    const me = { user: { name: "Rajesh Sharma", phone: "+919829020001" }, school: { id: "s1" }, role: { key: "parent" } } as unknown as Me;
    expect(whoFromMe(me)).toEqual({ schoolId: "s1", role: "parent" });
    expect(whoFromMe({ ...me, role: { key: null } } as unknown as Me)).toEqual({ schoolId: "s1", role: "custom" });
    expect(whoFromMe(null)).toBeNull();
  });

  it("leave out the user, request details, typed text and touches", () => {
    const e = scrubEvent({
      user: { id: "u1" },
      request: {
        url: "https://api.yourerp.in/api/v2/auth/otp?phone=98290",
        cookies: {},
        headers: { authorization: "Bearer x" },
        data: '{"otp":"1"}',
        query_string: "phone=98290",
      },
      breadcrumbs: [
        { category: "console", data: { arguments: ["Rajesh"] } },
        { category: "touch", data: { label: "Aditya Sharma" } },
        { category: "ui.click" },
        { category: "fetch", data: { url: "https://api.yourerp.in/api/v2/students?q=Aditya", status_code: 500 } },
        { category: "navigation", data: { from: "/fees?child=1", to: "/privacy" } },
      ],
    });
    expect(e.user).toBeUndefined();
    expect(e.request).toEqual({ url: "https://api.yourerp.in/api/v2/auth/otp" });
    expect(e.breadcrumbs).toEqual([
      { category: "fetch", data: { url: "https://api.yourerp.in/api/v2/students", status_code: 500 } },
      { category: "navigation", data: { from: "/fees", to: "/privacy" } },
    ]);
    expect(JSON.stringify(e)).not.toMatch(/Rajesh|Aditya|98290|Bearer/);
  });

  it("drop a personal breadcrumb as it is recorded", () => {
    expect(keepBreadcrumb({ category: "console" })).toBeNull();
    expect(keepBreadcrumb({ category: "xhr", data: { url: "/a?b=1" } })).toEqual({ category: "xhr", data: { url: "/a" } });
  });
});
