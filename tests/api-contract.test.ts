import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest } from "next/server";
import { allSpecs, matchOperation } from "@/server/api/openapi";
import { breakingChanges } from "@/server/api/compat";
import { clientFile } from "@/server/api/client-gen";
import { API_VERSIONS, deprecatedVersions, versionHeaders, type VersionInfo } from "@/server/api/versions";
import { ApiError, createClient } from "../packages/api-client/src/index";
import { contractErrors } from "./helpers/contract";
import { GET as configGET } from "@/app/api/[surface]/v1/config/route";

/**
 * The API contract (doc, "Versioning rules"): each surface version has an OpenAPI spec in the
 * repository, the typed api-client is generated from it, and nothing may break a published spec.
 * The other test files check every real answer against the spec (tests/helpers/contract.ts);
 * this file checks the specs themselves.
 */
const ROOT = join(__dirname, "..");
const API = join(ROOT, "src/app/api");
const specs = allSpecs();

/** Every route file under a versioned surface, as `{ folder, path, methods }` with `{}` for each path parameter. */
function routeFiles() {
  const out: { folder: string; path: string; methods: string[]; file: string }[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "route.ts") {
        const parts = relative(API, dir).split(sep);
        if (!/^v\d+$/.test(parts[1] ?? "")) continue; // /api/files and the logo route are not API surfaces
        const src = readFileSync(p, "utf8");
        const methods = [...src.matchAll(/export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1].toLowerCase());
        out.push({ folder: parts[0], path: `/${parts.slice(2).join("/")}`.replace(/\[[^\]]+\]/g, "{}"), methods, file: relative(ROOT, p) });
      }
    }
  };
  walk(API);
  return out;
}
const shape = (path: string) => path.replace(/\{[^}]+\}/g, "{}");

describe("the published specs", () => {
  it("cover every REST route, and every operation has a route behind it", () => {
    const routes = routeFiles();
    expect(routes.length).toBeGreaterThan(30);
    const missing: string[] = [];
    // each method a route exports is an operation of its surface (a shared [surface] route: of at least one)
    for (const r of routes) {
      for (const m of r.methods) {
        const surfaces = specs.filter(({ sv }) => (r.folder === "[surface]" || sv.surface === r.folder) && sv.ops.some((o) => o.method === m && shape(o.path) === r.path));
        if (!surfaces.length) missing.push(`${m.toUpperCase()} ${r.file} is not in any published spec`);
      }
    }
    // each operation is served: by the surface's own folder or a shared [surface] route
    for (const { sv } of specs) {
      for (const o of sv.ops) {
        const served = routes.some((r) => (r.folder === sv.surface || r.folder === "[surface]") && r.path === shape(o.path) && r.methods.includes(o.method));
        if (!served) missing.push(`${sv.surface} ${sv.version} ${o.id} (${o.method.toUpperCase()} ${o.path}) has no route`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("are up to date with the contracts, and so is the generated client", () => {
    const stale: string[] = [];
    for (const { sv, spec } of specs) {
      const rel = `openapi/${sv.surface}/${sv.version}.json`;
      const file = join(ROOT, rel);
      if (!existsSync(file) || readFileSync(file, "utf8") !== JSON.stringify(spec, null, 2) + "\n") stale.push(rel);
      const client = join(ROOT, `packages/api-client/src/${sv.surface}.${sv.version}.ts`);
      if (!existsSync(client) || readFileSync(client, "utf8") !== clientFile(spec, rel)) stale.push(relative(ROOT, client));
      expect(readFileSync(join(ROOT, "packages/api-client/src/surfaces.ts"), "utf8")).toContain(`"${sv.surface}.${sv.version}"`);
    }
    expect(stale, "run npm run api:spec and commit the result").toEqual([]);
  });

  it("give every operation a unique id, a summary and the error answers it can give", () => {
    for (const { sv, spec } of specs) {
      const ids = sv.ops.map((o) => o.id);
      expect(new Set(ids).size, `${sv.surface} operation ids`).toBe(ids.length);
      for (const [path, item] of Object.entries(spec.paths)) {
        for (const [method, o] of Object.entries(item as Record<string, Record<string, unknown>>)) {
          expect(o.summary, `${method} ${path}`).toBeTruthy();
          const responses = o.responses as Record<string, unknown>;
          expect(responses["200"], `${method} ${path}`).toBeTruthy();
          // a call with a token can always answer 401
          if (!(Array.isArray(o.security) && o.security.length === 0)) expect(responses["401"], `${method} ${path} needs a token, so documents 401`).toBeTruthy();
        }
      }
      // every surface has a changelog beside its specs
      expect(existsSync(join(ROOT, "openapi", sv.surface, "CHANGELOG.md")), `openapi/${sv.surface}/CHANGELOG.md`).toBe(true);
    }
  });

  it("are additive against themselves (the published files compared with the contracts)", () => {
    for (const { sv, spec } of specs) {
      const published = JSON.parse(readFileSync(join(ROOT, "openapi", sv.surface, `${sv.version}.json`), "utf8"));
      expect(breakingChanges(published, spec as never), `${sv.surface} ${sv.version}`).toEqual([]);
      expect(breakingChanges(spec as never, spec as never)).toEqual([]);
    }
  });

  it("match a request to its operation, whatever the ids in the path", () => {
    expect(matchOperation("GET", "/api/family/v1/students/0b9a5a52-2f5e-4c39-9b37-1a2b3c4d5e6f/diary")?.op?.id).toBe("getDiary");
    expect(matchOperation("PUT", "/api/teacher/v1/sections/x/attendance/2027-07-01")?.op?.id).toBe("saveRegister");
    expect(matchOperation("DELETE", "/api/family/v1/me/children")?.op).toBeNull();
    expect(matchOperation("GET", "/api/family/v9/me/children")).toBeNull();
  });
});

describe("the breaking-change check", () => {
  type S = Record<string, unknown>;
  const doc = (op: S | null, path = "/things") => ({ openapi: "3.1.0", paths: op ? { [path]: { post: op } } : {}, components: {} });
  const op = (body: S | null, response: S, extra: S = {}) => ({
    ...(body ? { requestBody: { required: true, content: { "application/json": { schema: body } } } } : {}),
    responses: { "200": { content: { "application/json": { schema: response } } } },
    ...extra,
  });
  const obj = (properties: S, required: string[] = Object.keys(properties)) => ({ type: "object", properties, required });
  const str = { type: "string" };
  const breaks = (a: S, b: S) => breakingChanges(a as never, b as never);

  it("allows additive changes: a new optional request field, a new response field, a new enum value, a new endpoint", () => {
    const before = doc(op(obj({ a: str }), obj({ id: str, kind: { type: "string", enum: ["a", "b"] } })));
    const after = doc(op(obj({ a: str, b: str }, ["a"]), obj({ id: str, kind: { type: "string", enum: ["a", "b", "c"] }, added: str })));
    (after.paths as S)["/new"] = { get: op(null, obj({})) };
    expect(breaks(before, after)).toEqual([]);
  });

  it("refuses a response field removed, made optional, retyped or made nullable", () => {
    const before = doc(op(null, obj({ id: str, name: str, count: { type: "integer" }, note: str })));
    const after = doc(op(null, obj({ id: str, count: { type: "string" }, note: { type: ["string", "null"] } }, ["count", "note"])));
    expect(breaks(before, after)).toEqual(["POST /things 200.id: no longer always present", "POST /things 200.name: removed", "POST /things 200.count: type changed from integer to string", "POST /things 200.note: may now be null"]);
  });

  it("refuses a request field made required, an accepted value dropped, or a limit tightened", () => {
    const before = doc(op(obj({ a: str, b: str, kind: { type: "string", enum: ["x", "y"] }, note: { type: "string", maxLength: 500 } }, ["a"]), obj({})));
    const after = doc(op(obj({ a: str, b: str, kind: { type: "string", enum: ["x"] }, note: { type: "string", maxLength: 100 } }, ["a", "b"]), obj({})));
    expect(breaks(before, after)).toEqual(['POST /things body.kind: accepts fewer values (["x","y"] → ["x"])', "POST /things body.note: maxLength tightened to 100", "POST /things body.b: now required"]);
  });

  it("refuses an endpoint removed, a token newly needed, or a new required parameter", () => {
    expect(breaks(doc(op(null, obj({}))), doc(null))).toEqual(["POST /things: removed"]);
    expect(breaks(doc(op(null, obj({}), { security: [] })), doc(op(null, obj({}))))).toEqual(["POST /things: now needs a token"]);
    const q = (required: boolean) => ({ parameters: [{ name: "month", in: "query", required, schema: str }] });
    expect(breaks(doc(op(null, obj({}), q(false))), doc(op(null, obj({}), q(true))))).toEqual(["POST /things: query parameter month is now required"]);
    expect(breaks(doc(op(null, obj({}), q(false))), doc(op(null, obj({}))))).toEqual(["POST /things: query parameter month removed"]);
  });

  it("follows $refs and nested arrays", () => {
    const withRef = (props: S) => ({ ...doc(op(null, { type: "object", properties: { rows: { type: "array", items: { $ref: "#/components/schemas/Row" } } }, required: ["rows"] })), components: { schemas: { Row: obj(props) } } });
    expect(breaks(withRef({ id: str, title: str }), withRef({ id: str }))).toEqual(["POST /things 200.rows[].title: removed"]);
  });
});

describe("version lifecycle", () => {
  const registry: Record<keyof typeof API_VERSIONS, VersionInfo[]> = {
    ...API_VERSIONS,
    teacher: [
      { version: "v1", status: "deprecated", released: "2026-12-08", sunset: "2028-04-01", successor: "v2" },
      { version: "v2", status: "current", released: "2027-04-01" },
    ],
  };

  it("a deprecated version answers with Deprecation, Sunset and its successor; a current one does not", () => {
    expect(versionHeaders("/api/teacher/v1/me/today", registry)).toEqual({
      "X-API-Version": "v1",
      Deprecation: "true",
      Sunset: new Date("2028-04-01T00:00:00Z").toUTCString(),
      Link: '</api/teacher/v2>; rel="successor-version"',
    });
    expect(versionHeaders("/api/teacher/v2/me/today", registry)).toEqual({ "X-API-Version": "v2" });
    expect(versionHeaders("/api/family/v1/me/children", registry)).toEqual({ "X-API-Version": "v1" });
  });

  it("lists deprecated versions for the admin banner, soonest sunset first", () => {
    expect(deprecatedVersions(registry)).toEqual([expect.objectContaining({ surface: "teacher", name: "Teacher app", version: "v1", sunset: "2028-04-01", successor: "v2" })]);
    // nothing is retiring today
    expect(deprecatedVersions()).toEqual([]);
  });

  it("every live answer names its version", async () => {
    const res = await configGET(new NextRequest("http://localhost/api/platform/v1/config"), { params: Promise.resolve({ surface: "platform" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-api-version")).toBe("v1");
    expect(res.headers.get("deprecation")).toBeNull();
  });
});

describe("the typed api-client", () => {
  const STUDENT = "0b9a5a52-2f5e-4c39-9b37-1a2b3c4d5e6f";
  function fake(status = 200, body: unknown = {}, headers: Record<string, string> = {}) {
    const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      calls.push({ url: String(url), method: String(init.method), headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
    }) as unknown as typeof globalThis.fetch;
    return { calls, fetch };
  }

  it("builds the URL and headers from the generated table", async () => {
    const f = fake(200, { month: "2027-07" });
    const family = createClient("family.v1", { baseUrl: "https://erp.example.in", clientId: "vps-family", appVersion: "1.4.0", language: () => "hi", token: () => "tok", fetch: f.fetch });
    await family.call("getAttendance", { params: { studentId: STUDENT }, query: { month: "2027-07", session: undefined } });
    expect(f.calls[0]).toMatchObject({ url: `https://erp.example.in/api/family/v1/students/${STUDENT}/attendance?month=2027-07`, method: "GET", body: undefined });
    expect(f.calls[0].headers).toEqual({ "X-Client-Id": "vps-family", Accept: "application/json", "X-App-Version": "1.4.0", "Accept-Language": "hi", Authorization: "Bearer tok" });
  });

  it("sends an Idempotency-Key with every submit action, the caller's own when given", async () => {
    const f = fake(200, { id: "r1" });
    const family = createClient("family.v1", { baseUrl: "https://erp.example.in", clientId: "vps-family", fetch: f.fetch });
    const body = { kind: "leave" as const, typeId: STUDENT, fromDate: "2027-07-01", toDate: "2027-07-02", reason: "Fever" };
    await family.call("raiseRequest", { params: { studentId: STUDENT }, body } as never);
    await family.call("raiseRequest", { params: { studentId: STUDENT }, body, idempotencyKey: "same-key" } as never);
    await family.call("markDiarySeen", { params: { studentId: STUDENT }, body: { entryIds: [STUDENT] } });
    expect(f.calls[0].headers["Idempotency-Key"]).toMatch(/[0-9a-f-]{36}/);
    expect(f.calls[0].headers["Content-Type"]).toBe("application/json");
    expect(f.calls[0].body).toEqual(body);
    expect(f.calls[1].headers["Idempotency-Key"]).toBe("same-key");
    expect(f.calls[2].headers["Idempotency-Key"]).toBeUndefined();
  });

  it("throws the API's one error shape, and reports a retiring version once", async () => {
    const gone = fake(404, { error: { code: "NOT_FOUND", message: "Student not found." } });
    const family = createClient("family.v1", { baseUrl: "https://erp.example.in", clientId: "vps-family", fetch: gone.fetch });
    const err = await family.call("getDiary", { params: { studentId: STUDENT } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: "NOT_FOUND", message: "Student not found." });

    const warned: (string | null)[] = [];
    const old = fake(200, { children: [] }, { Deprecation: "true", Sunset: "Sat, 01 Apr 2028 00:00:00 GMT" });
    const teacher = createClient("family.v1", { baseUrl: "https://erp.example.in", clientId: "vps-family", fetch: old.fetch, onDeprecated: ({ sunset }) => warned.push(sunset) });
    await teacher.call("listChildren");
    await teacher.call("listChildren");
    expect(warned).toEqual(["Sat, 01 Apr 2028 00:00:00 GMT"]);
  });

  it("is typed from the spec (checked by npm run typecheck)", () => {
    const family = createClient("family.v1", { baseUrl: "https://erp.example.in", clientId: "vps-family", fetch: fake().fetch });
    // path parameters are required where the operation has them
    // @ts-expect-error getDiary needs params.studentId
    void family.call("getDiary").catch(() => {});
    // @ts-expect-error not an operation of this surface
    void family.call("saveRegister").catch(() => {});
    // @ts-expect-error a body field the spec does not have
    void family.call("markDiarySeen", { params: { studentId: STUDENT }, body: { entryIds: [], extra: 1 } }).catch(() => {});
    expect(true).toBe(true);
  });
});

describe("the answer checker the other tests use", () => {
  const url = "/api/family/v1/me/privacy";
  const good = { version: "2026-12", current: true, acknowledgedAt: null, acknowledgedVersion: null, noticeUrl: "/privacy" };

  it("fails an answer with a field the spec doesn't list, a wrong type, or an undocumented status", () => {
    const real = contractErrors("GET", url, 200, good, "application/json");
    // whatever the privacy answer's exact fields are, a made-up one and a wrong type are both caught
    expect(contractErrors("GET", url, 200, { ...good, madeUp: 1 }, "application/json").length).toBeGreaterThan(real.length);
    expect(contractErrors("GET", "/api/family/v1/me/children", 200, { children: "none" }, "application/json")).not.toEqual([]);
    expect(contractErrors("GET", "/api/family/v1/me/children", 418, { error: { code: "TEAPOT", message: "x" } }, "application/json")).toEqual([
      expect.stringContaining("status 418 is not documented"),
    ]);
    expect(contractErrors("GET", "/api/family/v1/me/children", 401, { message: "no" }, "application/json")).not.toEqual([]);
    expect(contractErrors("PATCH", "/api/family/v1/me/children", 200, {}, "application/json")).toEqual([expect.stringContaining("not an operation")]);
  });
});
