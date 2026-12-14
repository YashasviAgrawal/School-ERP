import type { OpenApiDoc } from "./openapi";

/**
 * TypeScript for the typed api-client package (doc: "The typed api-client package is generated
 * from it"): one file per surface version with an `Operations` map (params, query, body and
 * response of every operation) and the runtime table the client needs (method, path, idempotent).
 */
type Schema = { [k: string]: unknown };
const IDENT = /^[A-Za-z_$][\w$]*$/;

function deref(s: Schema, root: OpenApiDoc): Schema {
  if (typeof s.$ref !== "string") return s;
  return (s.$ref as string).replace(/^#\//, "").split("/").reduce<unknown>((o, k) => (o as Schema)?.[k], root) as Schema;
}

function doc(text: unknown, pad: string) {
  return typeof text === "string" && text ? `${pad}/** ${text.replace(/\*\//g, "*\\/").replace(/\n+/g, " ")} */\n` : "";
}

export function tsType(input: Schema, root: OpenApiDoc, indent = ""): string {
  const s = deref(input, root);
  const alts = (s.anyOf ?? s.oneOf) as Schema[] | undefined;
  if (alts) return [...new Set(alts.map((a) => tsType(a, root, indent)))].join(" | ");
  if ("const" in s) return JSON.stringify(s.const);
  if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
  if (Array.isArray(s.type)) return (s.type as string[]).map((t) => tsType({ ...s, type: t }, root, indent)).join(" | ");
  switch (s.type) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return `Array<${tsType((s.items ?? {}) as Schema, root, indent)}>`;
  }
  if (s.type === "object" || s.properties || s.additionalProperties) {
    const props = Object.entries((s.properties ?? {}) as Record<string, Schema>);
    if (!props.length) return s.additionalProperties && typeof s.additionalProperties === "object" ? `Record<string, ${tsType(s.additionalProperties as Schema, root, indent)}>` : "Record<string, unknown>";
    const req = new Set((s.required ?? []) as string[]);
    const inner = indent + "  ";
    const lines = props.map(([k, v]) => `${doc(deref(v, root).description, inner)}${inner}${IDENT.test(k) ? k : JSON.stringify(k)}${req.has(k) ? "" : "?"}: ${tsType(v, root, inner)};`);
    return `{\n${lines.join("\n")}\n${indent}}`;
  }
  return "unknown";
}

type Param = { name: string; in: string; required?: boolean; schema?: Schema; description?: string };

export function clientFile(spec: OpenApiDoc, source: string) {
  const base = spec.servers[0].url;
  const ops: string[] = [];
  const table: string[] = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, raw] of Object.entries(item)) {
      const o = raw as Schema;
      const id = o.operationId as string;
      const params = ((o.parameters ?? []) as Schema[]).map((p) => deref(p, spec) as unknown as Param);
      const group = (where: string) => {
        const list = params.filter((p) => p.in === where);
        if (!list.length) return "Record<never, never>";
        return `{ ${list.map((p) => `${IDENT.test(p.name) ? p.name : JSON.stringify(p.name)}${p.required ? "" : "?"}: ${tsType(p.schema ?? {}, spec, "      ")}`).join("; ")} }`;
      };
      const body = ((o.requestBody as Schema | undefined)?.content as Record<string, { schema: Schema }> | undefined)?.["application/json"]?.schema;
      const ok = ((o.responses as Schema)["200"] as Schema).content as Record<string, { schema: Schema }>;
      const json = ok["application/json"]?.schema;
      ops.push(
        `${doc(`${o.summary}${o.deprecated ? " (deprecated)" : ""}`, "  ")}  ${id}: {\n    params: ${group("path")};\n    query: ${group("query")};\n    body: ${body ? tsType(body, spec, "    ") : "undefined"};\n    response: ${json ? tsType(json, spec, "    ") : "Blob"};\n  };`,
      );
      table.push(`  ${id}: { method: "${method.toUpperCase()}", path: "${path}", idempotent: ${o["x-idempotent"] === true}, file: ${!json} },`);
    }
  }
  return `// Generated from ${source} by \`npm run api:spec\`. Do not edit by hand.

export const basePath = "${base}";

export interface Operations {
${ops.join("\n")}
}

export const operations = {
${table.join("\n")}
} as const;
`;
}
