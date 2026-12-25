import type { ErrorEvent } from "@sentry/browser";
import { describe, expect, it } from "vitest";
import { errorReportsOn, scrubEvent, startErrorReports } from "../src/lib/error-reports";

describe("web error reports", () => {
  it("stay off without a DSN, and outside a browser", () => {
    expect(startErrorReports({ app: "admin" })).toBe(false);
    expect(startErrorReports({ app: "admin", dsn: "https://k@o0.ingest.example.com/1" })).toBe(false);
    expect(errorReportsOn()).toBe(false);
  });

  it("take out the user, cookies, headers, bodies and what was searched for", () => {
    const e = scrubEvent({
      type: undefined,
      user: { id: "u1", ip_address: "1.2.3.4" },
      request: {
        url: "https://stanthony.erp.in/students?q=Aarav#top",
        cookies: { erp_refresh: "x" },
        headers: { "User-Agent": "x" },
        data: "{}",
        query_string: "q=Aarav",
      },
    } as ErrorEvent);
    expect(e.user).toBeUndefined();
    expect(e.request).toEqual({ url: "https://stanthony.erp.in/students" });
  });
});
