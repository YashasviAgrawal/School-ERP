import { type ArgumentsHost, Logger } from "@nestjs/common";
import type { ErrorEvent, NodeOptions } from "@sentry/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorFilter } from "../src/common/error.filter";
import { flushErrorReports, reportError, reportJobFailure, scrub, startErrorReports } from "../src/common/error-reports";
import { Errors } from "../src/common/errors";

/** Events the SDK would have sent, caught by a transport that sends nothing. */
const sent: ErrorEvent[] = [];
const transport: NonNullable<NodeOptions["transport"]> = () => ({
  send: async (envelope) => {
    for (const [header, item] of envelope[1]) if (header.type === "event") sent.push(item as ErrorEvent);
    return {};
  },
  flush: async () => true,
});

function hostFor(req: Record<string, unknown>) {
  const res = { statusCode: 0, body: undefined as unknown, status: (c: number) => ((res.statusCode = c), res), json: (b: unknown) => ((res.body = b), res) };
  const host = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ArgumentsHost;
  return { host, res };
}

async function settle() {
  await flushErrorReports(1000);
  await new Promise((r) => setTimeout(r, 20));
}

describe("error reports", () => {
  // the filter still logs each 500; that isn't what's tested here
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => flushErrorReports(100));

  // the tests below run in order: off first, then on
  it("are off without a DSN, and on with one", async () => {
    // compose passes an unset DSN as an empty value: that is off too, not a bad setting
    process.env.SENTRY_DSN = "";
    expect(startErrorReports("api")).toBe(false);
    reportError(new Error("nobody hears this"));
    await settle();
    expect(sent).toHaveLength(0);
    expect(startErrorReports("api", { dsn: "https://public@o0.ingest.example.com/1", transport, defaultIntegrations: false })).toBe(true);
  });

  it("send a 500 tagged with the school, role, request and route, and nothing personal", async () => {
    sent.length = 0;
    const req = {
      id: "req-123",
      method: "GET",
      route: { path: "/students/:id" },
      url: "/api/v2/students/abc?phone=9810000006",
      headers: { authorization: "Bearer secret", cookie: "erp_refresh=x" },
      auth: { kind: "school", schoolId: "school-1", roleKey: "teacher", userId: "user-1" },
    };
    const { host, res } = hostFor(req);
    new ErrorFilter().catch(new Error("database went away"), host);
    expect(res.statusCode).toBe(500);
    expect((res.body as { error: { code: string; requestId: string } }).error).toMatchObject({ code: "INTERNAL", requestId: "req-123" });
    await settle();
    expect(sent).toHaveLength(1);
    const e = sent[0];
    expect(e.exception?.values?.[0]?.value).toBe("database went away");
    expect(e.tags).toMatchObject({ service: "api", school_id: "school-1", role: "teacher", request_id: "req-123", route: "GET /students/:id" });
    expect(e.user).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain("secret");
    expect(JSON.stringify(e)).not.toContain("9810000006");
  });

  it("tag platform staff by their platform role, and a custom school role as custom", async () => {
    sent.length = 0;
    new ErrorFilter().catch(new Error("a"), hostFor({ method: "POST", auth: { kind: "platform", role: "support" } }).host);
    new ErrorFilter().catch(new Error("b"), hostFor({ method: "POST", auth: { kind: "school", schoolId: "s2", roleKey: null } }).host);
    new ErrorFilter().catch(new Error("c"), hostFor({ method: "GET" }).host);
    await settle();
    expect(sent.map((e) => [e.tags?.school_id, e.tags?.role])).toEqual([
      ["none", "platform:support"],
      ["s2", "custom"],
      ["none", "none"],
    ]);
  });

  it("tag the calling client by its X-Client-Id, and nothing else as one", async () => {
    sent.length = 0;
    new ErrorFilter().catch(new Error("a"), hostFor({ method: "GET", headers: { "x-client-id": "app.common.android" } }).host);
    new ErrorFilter().catch(new Error("b"), hostFor({ method: "GET", headers: { "x-client-id": "admin-web" } }).host);
    new ErrorFilter().catch(new Error("c"), hostFor({ method: "GET", headers: { "x-client-id": "<script>" } }).host);
    await settle();
    expect(sent.map((e) => e.tags?.client ?? null)).toEqual(["app.common.android", "admin-web", null]);
  });

  it("leave out the answers the API meant to give (4xx)", async () => {
    sent.length = 0;
    const { host, res } = hostFor({ method: "GET" });
    new ErrorFilter().catch(Errors.notFound("Student"), host);
    expect(res.statusCode).toBe(404);
    await settle();
    expect(sent).toHaveLength(0);
  });

  it("send a worker job only once its last try has failed", async () => {
    sent.length = 0;
    const job = { name: "report-card", data: { schoolId: "school-9" }, attemptsMade: 1, opts: { attempts: 3 } };
    reportJobFailure("pdf", job, new Error("try 1"));
    reportJobFailure("pdf", { ...job, attemptsMade: 3 }, new Error("try 3"));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0].tags).toMatchObject({ school_id: "school-9", role: "worker", job: "pdf/report-card" });
    expect(sent[0].exception?.values?.[0]?.value).toBe("try 3");
  });

  it("scrub cookies, tokens, bodies, query strings and the user", () => {
    const e = scrub({
      type: undefined,
      user: { id: "u1", email: "a@b.c" },
      request: {
        url: "https://x/api/v2/auth/otp?phone=98",
        cookies: { a: "b" },
        data: '{"otp":"123456"}',
        query_string: "phone=98",
        headers: { Authorization: "x", "x-otp": "1", accept: "json" },
      },
      breadcrumbs: [{ data: { url: "https://x/a?token=1", password: "p", status: 200 } }],
    } as ErrorEvent);
    expect(e.user).toBeUndefined();
    expect(e.request).toEqual({ url: "https://x/api/v2/auth/otp", headers: { accept: "json" } });
    expect(e.breadcrumbs?.[0]?.data).toEqual({ url: "https://x/a", status: 200 });
  });
});
