/**
 * Breaking-change check between a published OpenAPI document and a new one (doc, "Versioning
 * rules"): within a version, changes are additive only — new endpoints, new optional fields,
 * new enum values that apps must tolerate. A field removed, renamed or retyped, an optional field
 * made required, or an endpoint removed needs a new version of the surface.
 *
 * Requests are compared one way (everything an old app sends must still be accepted), responses
 * the other (everything an old app reads must still come, with the same type).
 */
type Schema = { [k: string]: unknown };
type Doc = { paths?: Record<string, Record<string, Schema>>; [k: string]: unknown };
type Dir = "request" | "response";

const METHODS = ["get", "post", "put", "patch", "delete"];

function deref(s: unknown, root: Doc): Schema {
  let cur = (s ?? {}) as Schema;
  for (let i = 0; i < 10 && typeof cur.$ref === "string"; i++) cur = (cur.$ref as string).replace(/^#\//, "").split("/").reduce<unknown>((o, k) => (o as Schema)?.[k], root) as Schema;
  return cur ?? {};
}

/** A schema as its non-null alternatives plus whether null is allowed. */
function split(s: Schema, root: Doc) {
  const d = deref(s, root);
  const alts = (d.anyOf ?? d.oneOf) as Schema[] | undefined;
  if (alts) {
    const subs = alts.map((a) => deref(a, root));
    const nonNull = subs.filter((a) => a.type !== "null");
    const nullable = subs.some((a) => a.type === "null") || nonNull.some((a) => Array.isArray(a.type) && (a.type as string[]).includes("null"));
    return { nullable, variants: nonNull.map((a) => stripNull(a)) };
  }
  const nullable = Array.isArray(d.type) && (d.type as string[]).includes("null");
  return { nullable, variants: [stripNull(d)] };
}

function stripNull(s: Schema): Schema {
  if (!Array.isArray(s.type)) return s;
  const t = (s.type as string[]).filter((x) => x !== "null");
  return { ...s, type: t.length === 1 ? t[0] : t };
}

function typesOf(s: Schema): string[] {
  if (s.type === undefined) return "const" in s ? [typeof s.const === "number" ? "number" : typeof s.const] : s.properties ? ["object"] : s.items ? ["array"] : ["any"];
  return Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
}

const fits = (t: string, allowed: string[]) => allowed.includes("any") || allowed.includes(t) || (t === "integer" && allowed.includes("number"));
const valuesOf = (s: Schema) => (Array.isArray(s.enum) ? (s.enum as unknown[]) : "const" in s ? [s.const] : null);

function compare(o: Schema, n: Schema, dir: Dir, path: string, roots: { old: Doc; new: Doc }, out: string[]) {
  const a = split(o, roots.old);
  const b = split(n, roots.new);
  if (dir === "response" && b.nullable && !a.nullable) out.push(`${path}: may now be null`);
  if (dir === "request" && a.nullable && !b.nullable) out.push(`${path}: no longer accepts null`);
  if (a.variants.length !== b.variants.length) {
    if (dir === "response" && b.variants.length > a.variants.length) out.push(`${path}: can now be a different shape`);
    if (dir === "request" && b.variants.length < a.variants.length) out.push(`${path}: accepts fewer shapes than before`);
    return;
  }
  a.variants.forEach((ov, i) => one(ov, b.variants[i], dir, path, roots, out));
}

function one(o: Schema, n: Schema, dir: Dir, path: string, roots: { old: Doc; new: Doc }, out: string[]) {
  const ot = typesOf(o);
  const nt = typesOf(n);
  const [from, to] = dir === "response" ? [nt, ot] : [ot, nt];
  const lost = from.filter((t) => !fits(t, to));
  if (lost.length) return void out.push(`${path}: type changed from ${ot.join("|")} to ${nt.join("|")}`);
  // a response may keep or add a format; a request may keep or drop one
  const formatBreaks = dir === "response" ? o.format !== undefined && n.format !== o.format : n.format !== undefined && n.format !== o.format;
  if (formatBreaks) out.push(`${path}: format changed from ${o.format ?? "none"} to ${n.format ?? "none"}`);
  if (dir === "request") {
    const ov = valuesOf(o);
    const nv = valuesOf(n);
    if (nv && (!ov || ov.some((v) => !nv.includes(v)))) out.push(`${path}: accepts fewer values (${JSON.stringify(ov ?? "any")} → ${JSON.stringify(nv)})`);
    for (const [k, tighter] of [["minItems", (x: number, y: number) => y > x], ["minLength", (x: number, y: number) => y > x], ["maxItems", (x: number, y: number) => y < x], ["maxLength", (x: number, y: number) => y < x]] as const)
      if (typeof n[k] === "number" && (typeof o[k] !== "number" || tighter(o[k] as number, n[k] as number))) out.push(`${path}: ${k} tightened to ${n[k]}`);
  }
  const op = (o.properties ?? {}) as Record<string, Schema>;
  const np = (n.properties ?? {}) as Record<string, Schema>;
  const oreq = new Set((o.required ?? []) as string[]);
  const nreq = new Set((n.required ?? []) as string[]);
  if (o.properties || n.properties) {
    for (const [k, s] of Object.entries(op)) {
      if (!(k in np)) out.push(`${path}.${k}: removed`);
      else {
        if (dir === "response" && oreq.has(k) && !nreq.has(k)) out.push(`${path}.${k}: no longer always present`);
        compare(s, np[k], dir, `${path}.${k}`, roots, out);
      }
    }
    if (dir === "request") for (const k of nreq) if (!oreq.has(k)) out.push(`${path}.${k}: now required`);
  }
  if (o.additionalProperties && typeof o.additionalProperties === "object" && n.additionalProperties && typeof n.additionalProperties === "object")
    compare(o.additionalProperties as Schema, n.additionalProperties as Schema, dir, `${path}{*}`, roots, out);
  if (o.items && n.items) compare(o.items as Schema, n.items as Schema, dir, `${path}[]`, roots, out);
}

type Param = { name: string; in: string; required?: boolean; schema?: Schema };
const paramsOf = (op: Schema, root: Doc) => ((op.parameters ?? []) as Schema[]).map((p) => deref(p, root) as unknown as Param);
const jsonOf = (x: unknown) => (x as Schema | undefined)?.content as Record<string, { schema?: Schema }> | undefined;

/** Every change in `next` that would break an app built against `published`. Empty when only additive. */
export function breakingChanges(published: Doc, next: Doc): string[] {
  const out: string[] = [];
  const roots = { old: published, new: next };
  for (const [path, item] of Object.entries(published.paths ?? {})) {
    for (const method of METHODS) {
      const o = item[method];
      if (!o) continue;
      const where = `${method.toUpperCase()} ${path}`;
      const n = next.paths?.[path]?.[method];
      if (!n) {
        out.push(`${where}: removed`);
        continue;
      }
      const oAuth = !(Array.isArray(o.security) && o.security.length === 0);
      const nAuth = !(Array.isArray(n.security) && n.security.length === 0);
      if (!oAuth && nAuth) out.push(`${where}: now needs a token`);
      const op = paramsOf(o, published);
      const np = paramsOf(n, next);
      for (const p of np) {
        const before = op.find((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.in === p.in);
        if (p.required && !before?.required) out.push(`${where}: ${p.in} parameter ${p.name} is now required`);
        if (before?.schema && p.schema) compare(before.schema, p.schema, "request", `${where} ${p.in} ${p.name}`, roots, out);
      }
      for (const p of op) if (!np.some((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.in === p.in)) out.push(`${where}: ${p.in} parameter ${p.name} removed`);
      const ob = jsonOf(o.requestBody)?.["application/json"]?.schema;
      const nb = jsonOf(n.requestBody)?.["application/json"]?.schema;
      if (!ob && nb && (n.requestBody as Schema).required) out.push(`${where}: now needs a request body`);
      if (ob && !nb) out.push(`${where}: request body removed`);
      if (ob && nb) compare(ob, nb, "request", `${where} body`, roots, out);
      const oc = jsonOf((o.responses as Schema)?.["200"]) ?? {};
      const nc = jsonOf((n.responses as Schema)?.["200"]) ?? {};
      for (const type of Object.keys(oc)) {
        if (!nc[type]) out.push(`${where}: no longer answers ${type}`);
        else if (oc[type].schema && nc[type].schema && type === "application/json") compare(oc[type].schema!, nc[type].schema!, "response", `${where} 200`, roots, out);
      }
    }
  }
  return out;
}
