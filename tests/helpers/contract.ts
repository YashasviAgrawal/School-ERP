import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { matchOperation } from "@/server/api/openapi";
import { check } from "@/server/api/schema-check";

/**
 * Contract tests (doc: "Contract tests in CI fail any change that breaks a published spec").
 * Every REST call the tests make passes through `observe`, which checks the answer against the
 * published OpenAPI file in /openapi (not the zod source): a 2xx body must match the operation's
 * 200 schema exactly — a field the spec doesn't list fails too — and any other status must be
 * one the operation documents, in the common error shape. With DUMP_API set, calls are recorded.
 */
type Doc = { paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: object }> }> }>>; components: object };
const specs = new Map<string, Doc>();
const specOf = (surface: string, version: string) => {
  const key = `${surface}/${version}`;
  if (!specs.has(key)) specs.set(key, JSON.parse(readFileSync(join(__dirname, "../../openapi", surface, `${version}.json`), "utf8")));
  return specs.get(key)!;
};

/** Calls checked, by operation; the contract test reads it to report coverage. */
export const seen = new Map<string, number>();

export function contractErrors(method: string, url: string, status: number, body: unknown, contentType: string | null): string[] {
  const path = new URL(url, "http://localhost").pathname;
  if (!/^\/api\/[a-z]+\/v\d+\//.test(path)) return []; // files and logos are not versioned API surfaces
  const match = matchOperation(method, path);
  if (!match) return [`${method} ${path}: no such API surface or version`];
  if (!match.op) return status === 404 ? [] : [`${method} ${path}: not an operation of ${match.sv.surface} ${match.sv.version}, but answered ${status}`];
  const where = `${method} ${path} (${match.sv.surface} ${match.sv.version} ${match.op.id}) → ${status}`;
  seen.set(`${match.sv.surface}.${match.sv.version}.${match.op.id}`, (seen.get(`${match.sv.surface}.${match.sv.version}.${match.op.id}`) ?? 0) + 1);
  const doc = specOf(match.sv.surface, match.sv.version);
  const op = doc.paths[match.op.path]?.[match.op.method];
  if (!op) return [`${where}: missing from the published spec; run npm run api:spec`];
  if (status >= 200 && status < 300) {
    const content = op.responses["200"]?.content ?? {};
    const json = content["application/json"];
    if (!json) return contentType && Object.keys(content).some((t) => contentType.startsWith(t)) ? [] : [`${where}: answered ${contentType}, the spec says ${Object.keys(content).join(", ")}`];
    return check(json.schema as never, body, { strict: true, root: doc as never }).map((e) => `${where}: ${e}`);
  }
  const listed = op.responses[String(status)];
  if (!listed) return [`${where}: status ${status} is not documented for this operation`];
  return check({ $ref: "#/components/schemas/Error" }, body, { strict: true, root: doc as never }).map((e) => `${where}: ${e}`);
}

export function observe(method: string, url: string, status: number, body: unknown, contentType: string | null) {
  if (process.env.DUMP_API) appendFileSync(process.env.DUMP_API, JSON.stringify({ method, url, status, contentType, body }) + "\n");
  const errors = contractErrors(method, url, status, body, contentType);
  if (errors.length) throw new Error(`The answer breaks the published API spec:\n  ${errors.slice(0, 12).join("\n  ")}`);
}
