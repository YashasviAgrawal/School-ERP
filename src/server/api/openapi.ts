import { z } from "zod";
import { SURFACE_VERSIONS, type Operation, type SurfaceVersion } from "./contract";
import { ErrorBody } from "./contract/common";
import { SURFACE_NAMES, versionInfo } from "./versions";

/**
 * OpenAPI 3.1 documents generated from the zod contracts (doc: "Each version has an OpenAPI
 * spec in the repository"). JSON Schema 2020-12 is OpenAPI 3.1's own schema language, so zod's
 * JSON Schema output is used as it is, minus noise (`$schema`, the long patterns that repeat a
 * `format`, the safe-integer bounds). Objects don't forbid extra properties: within a version
 * new optional fields may appear and apps must ignore what they don't know.
 */
export type JsonSchema = { [k: string]: unknown };
export type OpenApiDoc = {
  openapi: string;
  info: Record<string, unknown>;
  servers: { url: string }[];
  tags: { name: string }[];
  paths: Record<string, Record<string, Record<string, unknown>>>;
  components: Record<string, Record<string, unknown>>;
};

const SAFE = 9007199254740991;

export function clean(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(clean);
  if (!schema || typeof schema !== "object") return schema;
  const out: JsonSchema = {};
  for (const [k, v] of Object.entries(schema as JsonSchema)) {
    if (k === "$schema" || k === "propertyNames") continue;
    if (k === "additionalProperties" && v === false) continue;
    if (k === "pattern" && "format" in (schema as JsonSchema)) continue;
    if ((k === "minimum" && v === -SAFE) || (k === "maximum" && v === SAFE)) continue;
    out[k] = clean(v);
  }
  return out;
}

export const jsonSchema = (s: z.ZodType, io: "input" | "output") => clean(z.toJSONSchema(s, { target: "draft-2020-12", io, unrepresentable: "any" })) as JsonSchema;

function parameter(name: string, where: "path" | "query", s: z.ZodType) {
  const schema = jsonSchema(s, "input");
  const { description, ...rest } = schema;
  return { name, in: where, required: where === "path" || !s.safeParse(undefined).success, ...(description ? { description } : {}), schema: rest };
}

function operation(sv: SurfaceVersion, o: Operation) {
  const deprecated = versionInfo(sv.surface, sv.version)?.status === "deprecated";
  const params = [
    ...Object.entries(o.params ?? {}).map(([n, s]) => parameter(n, "path", s)),
    ...Object.entries(o.query ?? {}).map(([n, s]) => parameter(n, "query", s)),
    ...(o.clientId ? [{ $ref: "#/components/parameters/ClientId" }] : [{ $ref: "#/components/parameters/ClientIdOptional" }]),
    { $ref: "#/components/parameters/AppVersion" },
    { $ref: "#/components/parameters/AcceptLanguage" },
    ...(o.idempotent ? [{ $ref: "#/components/parameters/IdempotencyKey" }] : []),
  ];
  const ok =
    "file" in o.response
      ? { description: "The file", content: { [o.response.file]: { schema: { type: "string", contentMediaType: o.response.file } } } }
      : { description: "OK", content: { "application/json": { schema: jsonSchema(o.response as z.ZodType, "output") } } };
  const responses: Record<string, unknown> = { "200": ok };
  for (const s of [...new Set(o.errors)].sort()) responses[String(s)] = { $ref: `#/components/responses/E${s}` };
  return {
    operationId: o.id,
    summary: o.summary,
    ...(o.description ? { description: o.description } : {}),
    tags: [o.tag],
    ...(o.auth === false ? { security: [] } : {}),
    ...(deprecated ? { deprecated: true } : {}),
    ...(o.idempotent ? { "x-idempotent": true } : {}),
    parameters: params,
    ...(o.body ? { requestBody: { required: true, content: { "application/json": { schema: jsonSchema(o.body, "input") } } } } : {}),
    responses,
  };
}

const ERRORS: Record<number, string> = {
  400: "Bad request (e.g. UNKNOWN_CLIENT, FINGERPRINT_FAILED)",
  401: "Not signed in, or the token expired (UNAUTHENTICATED), or a wrong PIN (PIN_WRONG)",
  403: "Not allowed for this login (FORBIDDEN, MODULE_NOT_ENABLED)",
  404: "Not found, or not in this login's scope (NOT_FOUND)",
  409: "Conflicts with the current state (e.g. REQUEST_CLOSED, PIN_NOT_SET)",
  422: "Some fields are missing or invalid (VALIDATION_FAILED, with field details)",
  423: "The app is locked: ask for the PIN (PIN_REQUIRED)",
  429: "Too many attempts; try again later (RATE_LIMITED)",
};

export function buildSpec(sv: SurfaceVersion): OpenApiDoc {
  const info = versionInfo(sv.surface, sv.version);
  const paths: OpenApiDoc["paths"] = {};
  for (const o of sv.ops) (paths[o.path] ??= {})[o.method] = operation(sv, o);
  const sortedPaths = Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)));
  return {
    openapi: "3.1.0",
    info: {
      title: `VPS School ERP · ${SURFACE_NAMES[sv.surface]} API`,
      version: sv.version,
      description: `${sv.description}\n\nConventions: JSON with camelCase fields; ids are UUIDs; dates are ISO 8601 and times are in the school's time zone; lists page with \`cursor\` and \`limit\`; one error shape; submit actions take an \`Idempotency-Key\`. Within a version changes are additive only (new endpoints, new optional fields, new enum values apps must tolerate); a breaking change creates a new version of this surface. See CHANGELOG.md beside this file.`,
      "x-status": info?.status ?? "current",
      ...(info?.sunset ? { "x-sunset": info.sunset } : {}),
    },
    servers: [{ url: `/api/${sv.surface}/${sv.version}` }],
    tags: [...new Set(sv.ops.map((o) => o.tag))].map((name) => ({ name })),
    paths: sortedPaths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The accessToken from /api/auth/v1, scoped to this surface" } },
      parameters: {
        ClientId: { name: "X-Client-Id", in: "header", required: true, description: "The app's client id (the common app, or a school's branded app)", schema: { type: "string" } },
        ClientIdOptional: { name: "X-Client-Id", in: "header", required: false, description: "The app's client id; send it on every call", schema: { type: "string" } },
        AppVersion: { name: "X-App-Version", in: "header", required: false, description: "The app's version, e.g. 1.4.0; /config compares it with the minimum", schema: { type: "string" } },
        AcceptLanguage: { name: "Accept-Language", in: "header", required: false, description: "en or hi", schema: { type: "string" } },
        IdempotencyKey: { name: "Idempotency-Key", in: "header", required: false, description: "One per submission: a retry with the same key gets the first answer back instead of submitting twice", schema: { type: "string", maxLength: 200 } },
      },
      responses: Object.fromEntries(Object.entries(ERRORS).map(([s, d]) => [`E${s}`, { description: d, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } }])),
      schemas: { Error: jsonSchema(ErrorBody, "output") },
    },
    ...(sv.ops.some((o) => o.auth !== false) ? { security: [{ bearer: [] }] } : {}),
  } as OpenApiDoc;
}

export const allSpecs = () => SURFACE_VERSIONS.map((sv) => ({ sv, spec: buildSpec(sv) }));

/** The published operation for a request: `/api/family/v1/students/…/diary` → the family spec's getDiary. */
export function matchOperation(method: string, pathname: string) {
  const m = /^\/api\/([a-z]+)\/(v\d+)(\/.*)$/.exec(pathname);
  if (!m) return null;
  const sv = SURFACE_VERSIONS.find((s) => s.surface === m[1] && s.version === m[2]);
  if (!sv) return null;
  const rest = m[3];
  for (const o of sv.ops) {
    if (o.method !== method.toLowerCase()) continue;
    const re = new RegExp(`^${o.path.replace(/\{[^}]+\}/g, "[^/]+")}$`);
    if (re.test(rest)) return { sv, op: o };
  }
  return { sv, op: null };
}
