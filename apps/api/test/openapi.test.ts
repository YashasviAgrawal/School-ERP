import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ROUTES } from "./isolation/routes";
import { CHANGELOG_FILE, SPEC_FILE, type Spec, buildSpec, routes } from "./openapi/build";
import { clientCalls, routeFor } from "./openapi/clients";
import { compareSpecs, stringify } from "./openapi/compare";

/**
 * The design's versioning rules: each version has an OpenAPI spec in the
 * repository, each surface keeps a changelog, and contract tests in CI fail
 * any change that breaks a published spec.
 *
 * The spec is built from the code (test/openapi/build.ts) and compared with
 * the published one, apps/api/openapi/v2.json. A breaking change fails here
 * (it needs a new version). An additive one fails until the published spec
 * is brought up to date with `pnpm --filter @erp/api openapi`, which writes
 * it only when nothing breaks, and the change is noted in the changelog.
 */

const WRITE = process.env.OPENAPI_WRITE === "1";
let spec: Spec;
let published: Spec | null;

beforeAll(() => {
  spec = buildSpec();
  published = existsSync(SPEC_FILE) ? (JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Spec) : null;
}, 120_000);

describe("the OpenAPI spec of /api/v2", () => {
  it("has every route the API answers, each saying who may call it", () => {
    // the isolation registry is checked against the live router (isolation/routes.test.ts)
    expect(routes().map((r) => r.key)).toEqual(Object.keys(ROUTES).sort());
    const ops = Object.values(spec.paths).flatMap((p) => Object.values(p));
    expect(ops).toHaveLength(Object.keys(ROUTES).length);
    expect(ops.filter((o) => o["x-access"].kind === "none").map((o) => o.operationId)).toEqual([]);
    expect(new Set(ops.map((o) => o.operationId)).size).toBe(ops.length);
  });

  it("describes what each route takes and answers", () => {
    const req = spec.paths["/my/requests"]!.post!;
    expect(req.security).toEqual([{ school: [] }]);
    expect(req.requestBody?.content["application/json"]?.schema).toMatchObject({ oneOf: expect.any(Array) });
    expect(req.responses["201"]?.content?.["application/json"]?.schema).toEqual({ $ref: "#/components/schemas/RequestDetail" });
    const detail = spec.components.schemas.RequestDetail!;
    expect(detail.properties).toMatchObject({ id: { type: "string" }, status: { $ref: "#/components/schemas/RequestStatus" } });
    expect((detail.properties as Record<string, unknown>).meetingAt).toEqual({ type: ["string", "null"] });
    expect(spec.paths["/requests/export"]!.get!.responses["200"]?.content).toHaveProperty("application/octet-stream");
    expect(spec.paths["/health"]!.get!.security).toEqual([]);
    expect(spec.paths["/requests"]!.get!.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "status", in: "query", required: false })]),
    );
    expect(spec.paths["/requests/{id}"]!.get!.parameters).toEqual([{ name: "id", in: "path", required: true, schema: { type: "string" } }]);
  });

  it("doesn't break the published spec", () => {
    if (WRITE && !published) return; // the first one published
    expect(published, "publish it first: pnpm --filter @erp/api openapi").not.toBeNull();
    const { breaking } = compareSpecs(published!, spec);
    expect(breaking, "a breaking change needs a new API version (PROGRESS.md: decisions)").toEqual([]);
  });

  it("is published as it stands, with a changelog", () => {
    // written only when nothing breaks: a breaking change can't be published over the old spec
    if (WRITE && (!published || compareSpecs(published, spec).breaking.length === 0)) {
      mkdirSync(dirname(SPEC_FILE), { recursive: true });
      writeFileSync(SPEC_FILE, stringify(spec));
    }
    const { additive } = published ? compareSpecs(published, spec) : { additive: [] };
    const now = stringify(spec);
    expect(
      readFileSync(SPEC_FILE, "utf8") === now,
      `openapi/v2.json is out of date (${additive.slice(0, 8).join("; ") || "descriptions"}): run pnpm --filter @erp/api openapi and note it in openapi/CHANGELOG.md`,
    ).toBe(true);
    expect(readFileSync(CHANGELOG_FILE, "utf8")).toMatch(/^## \d{4}-\d{2}-\d{2}/m);
  });
});

describe("the admin panel, the console and the app", () => {
  // their types come from the same contracts as the spec; this keeps their calls to routes the spec has
  it("call only routes the spec has", () => {
    const calls = clientCalls();
    expect(calls.length).toBeGreaterThan(400);
    for (const app of ["apps/admin/", "apps/console/", "apps/mobile/"]) expect(calls.some((c) => c.file.startsWith(app))).toBe(true);
    expect(calls.filter((c) => !routeFor(spec, c)).map((c) => `${c.verb.toUpperCase()} ${c.path} (${c.file}:${c.line})`)).toEqual([]);
  });

  it("are matched the way the router matches", () => {
    expect(routeFor(spec, { verb: "get", path: "/requests/settings" })).toBe("GET /requests/settings");
    expect(routeFor(spec, { verb: "get", path: "/requests/{}" })).toBe("GET /requests/{id}");
    expect(routeFor(spec, { verb: "get", path: "/students{}" })).toBe("GET /students");
    expect(routeFor(spec, { verb: "post", path: "/requests/{}/nope" })).toBeNull();
    expect(routeFor(spec, { verb: "delete", path: "/health" })).toBeNull();
  });
});

describe("what counts as breaking", () => {
  const base = (): Spec => ({
    openapi: "3.1.0",
    info: {},
    servers: [],
    components: {
      securitySchemes: {},
      schemas: {
        Item: {
          type: "object",
          properties: { id: { type: "string" }, kind: { type: "string", enum: ["a", "b"] }, note: { type: ["string", "null"] } },
          required: ["id", "kind"],
        },
      },
    },
    paths: {
      "/items": {
        get: {
          operationId: "list",
          tags: [],
          security: [],
          "x-access": { kind: "public" },
          parameters: [{ name: "q", in: "query", required: false, schema: { type: "string" } }],
          responses: {
            "200": { description: "", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Item" } } } } },
          },
        },
        post: {
          operationId: "add",
          tags: [],
          security: [],
          "x-access": { kind: "public" },
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object", properties: { name: { type: "string" }, kind: { type: "string", enum: ["a", "b"] } }, required: ["name"] },
              },
            },
          },
          responses: { "201": { description: "", content: { "application/json": { schema: { $ref: "#/components/schemas/Item" } } } } },
        },
      },
    },
  });
  const change = (edit: (s: Spec) => void) => {
    const after = base();
    edit(after);
    return compareSpecs(base(), after);
  };
  const item = (s: Spec) => s.components.schemas.Item as { properties: Record<string, Record<string, unknown>>; required: string[] };
  const body = (s: Spec) =>
    s.paths["/items"]!.post!.requestBody!.content["application/json"]!.schema as { properties: Record<string, Record<string, unknown>>; required: string[] };

  it("nothing changed is nothing", () => expect(change(() => undefined)).toEqual({ breaking: [], additive: [] }));

  it("breaks: a route removed, a field gone from an answer, a field that may now be missing or null, another type", () => {
    expect(change((s) => delete s.paths["/items"]!.post).breaking).toEqual(["POST /items was removed"]);
    expect(change((s) => delete item(s).properties.kind).breaking).toEqual(["GET /items answer[].kind was removed", "POST /items answer.kind was removed"]);
    expect(change((s) => (item(s).required = ["id"])).breaking).toContain("GET /items answer[].kind may now be missing");
    expect(change((s) => (item(s).properties.id = { type: ["string", "null"] })).breaking).toContain("POST /items answer.id can now be null");
    expect(change((s) => (item(s).properties.id = { type: "number" })).breaking).toContain("POST /items answer.id can now be number");
    expect(change((s) => (s.paths["/items"]!.post!.responses = { "200": s.paths["/items"]!.post!.responses["201"]! })).breaking).toEqual([
      "POST /items answers 200 instead of 201",
    ]);
  });

  it("breaks: a request newly requiring a field or parameter, or no longer taking one", () => {
    expect(change((s) => body(s).required.push("kind")).breaking).toEqual(["POST /items body.kind is now required"]);
    expect(change((s) => delete body(s).properties.kind).breaking).toEqual(["POST /items body.kind is no longer taken"]);
    expect(change((s) => (body(s).properties.kind!.enum = ["a"])).breaking).toEqual(["POST /items body.kind no longer takes b"]);
    expect(change((s) => (s.paths["/items"]!.get!.parameters![0]!.required = true)).breaking).toEqual(["GET /items now requires query parameter q"]);
    expect(change((s) => (s.paths["/items"]!.get!.parameters = [])).breaking).toEqual(["GET /items no longer takes query parameter q"]);
  });

  it("is additive: new routes, new optional fields and parameters, new fields and enum values in an answer", () => {
    const r = change((s) => {
      s.paths["/items/{id}"] = { get: { ...s.paths["/items"]!.get!, operationId: "one" } };
      body(s).properties.colour = { type: "string" };
      s.paths["/items"]!.get!.parameters!.push({ name: "page", in: "query", required: false, schema: { type: "string" } });
      item(s).properties.colour = { type: "string" };
      item(s).properties.kind!.enum = ["a", "b", "c"];
      body(s).properties.kind!.enum = ["a", "b", "c"];
    });
    expect(r.breaking).toEqual([]);
    expect(r.additive).toEqual(
      expect.arrayContaining([
        "GET /items/{id} is new",
        "POST /items body.colour is new",
        "GET /items takes query parameter page",
        "GET /items answer[].colour is new",
        "GET /items answer[].kind has new values: c",
        "POST /items body.kind takes new values: c",
      ]),
    );
  });

  it("pairs the kinds of a union by what tells them apart, not by their order", () => {
    const kind = (status: string, extra: Record<string, unknown> = {}) => ({
      type: "object",
      properties: { status: { type: "string", const: status }, ...extra },
      required: ["status", ...Object.keys(extra)],
    });
    const withUnion = (members: Record<string, unknown>[]) => {
      const s = base();
      s.paths["/items"]!.post!.requestBody!.content["application/json"]!.schema = { anyOf: members };
      s.paths["/items"]!.post!.responses["201"]!.content!["application/json"]!.schema = { anyOf: members };
      return s;
    };
    const a = kind("code", { stepToken: { type: "string" } });
    const b = kind("signed_in", { me: { type: "object" } });
    expect(compareSpecs(withUnion([a, b]), withUnion([b, a]))).toEqual({ breaking: [], additive: [] });
    expect(compareSpecs(withUnion([a, b]), withUnion([b])).breaking).toEqual(['POST /items body no longer takes the kind status="code"']);
    expect(compareSpecs(withUnion([a, b]), withUnion([kind("code"), b])).breaking).toEqual([
      'POST /items body|status="code".stepToken is no longer taken',
      'POST /items answer|status="code".stepToken was removed',
    ]);
    expect(compareSpecs(withUnion([a]), withUnion([a, b])).additive).toEqual([
      'POST /items body takes a new kind: status="signed_in"',
      'POST /items answer has a new kind: status="signed_in"',
    ]);
  });
});
