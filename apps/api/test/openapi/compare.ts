import type { Schema, Spec } from "./build";

/*
 * What a change to the spec does to apps already in people's hands (the
 * design's versioning rules): within a version, changes are additive only.
 *
 * Breaking: a route removed; a success code changed; an answer losing a field,
 * a field that may now be missing or null, a value of a new type; a request
 * newly requiring a field or a query parameter, or no longer taking one it
 * took (a field, a type, an enum value).
 *
 * Additive: new routes, new optional fields and parameters, new fields in an
 * answer, new enum values (apps must tolerate them), fewer values in an answer.
 */

const METHODS = ["get", "post", "put", "patch", "delete"] as const;

type Ctx = { spec: Spec; seen: Set<string> };
function deref(ctx: Ctx, s: Schema | undefined): Schema {
  let out = s ?? {};
  for (let i = 0; i < 20 && typeof out.$ref === "string"; i++) {
    out = ctx.spec.components.schemas[(out.$ref as string).split("/").pop()!] ?? {};
  }
  return out;
}

/** The JSON types a schema allows ("any" when it says nothing). */
function types(ctx: Ctx, raw: Schema | undefined): Set<string> {
  const s = deref(ctx, raw);
  const t = s.type;
  if (Array.isArray(t)) return new Set((t as string[]).map((x) => (x === "integer" ? "number" : x)));
  if (typeof t === "string") return new Set([t === "integer" ? "number" : t]);
  const parts = (s.anyOf ?? s.oneOf ?? s.allOf) as Schema[] | undefined;
  if (parts) {
    const all = new Set<string>();
    for (const p of parts) for (const x of types(ctx, p)) all.add(x);
    return all;
  }
  if ("const" in s) return new Set([s.const === null ? "null" : typeof s.const]);
  if (Array.isArray(s.enum)) return new Set((s.enum as unknown[]).map((v) => (v === null ? "null" : typeof v)));
  return new Set(["any"]);
}
const covers = (outer: Set<string>, inner: Set<string>) => outer.has("any") || [...inner].every((t) => outer.has(t));
const values = (ctx: Ctx, raw: Schema | undefined): unknown[] | null => {
  const s = deref(ctx, raw);
  if (Array.isArray(s.enum)) return s.enum as unknown[];
  if ("const" in s) return [s.const];
  return null;
};
const props = (s: Schema) => (s.properties ?? {}) as Record<string, Schema>;
const req = (s: Schema) => new Set((s.required as string[] | undefined) ?? []);
const parts = (s: Schema) => (s.anyOf ?? s.oneOf) as Schema[] | undefined;

type Out = { breaking: string[]; additive: string[] };

/** Which member of a union a schema is: its shared type, or the constants that tell members apart ("status": "code"). */
function memberKey(ctx: Ctx, raw: Schema, i: number): string {
  if (typeof raw.$ref === "string") return raw.$ref;
  const s = deref(ctx, raw);
  const consts = Object.entries(props(s))
    .filter(([, p]) => "const" in p)
    .map(([k, p]) => `${k}=${JSON.stringify(p.const)}`)
    .sort();
  if (consts.length) return consts.join("&");
  const t = [...types(ctx, s)].sort().join("|");
  return t === "any" || t === "object" ? `#${i}` : t;
}
function pairs(b: Ctx, a: Ctx, x: Schema[], y: Schema[]) {
  const before = new Map(x.map((s, i) => [memberKey(b, s, i), s]));
  const after = new Map(y.map((s, i) => [memberKey(a, s, i), s]));
  return {
    both: [...before].filter(([k]) => after.has(k)).map(([k, s]) => [k, s, after.get(k)!] as const),
    gone: [...before.keys()].filter((k) => !after.has(k)),
    added: [...after.keys()].filter((k) => !before.has(k)),
  };
}

/** An answer: apps read what the published spec promised. */
function answer(b: Ctx, a: Ctx, before: Schema | undefined, after: Schema | undefined, where: string, out: Out, depth = 0) {
  if (depth > 30) return;
  const key = `${JSON.stringify(before)}|${JSON.stringify(after)}|${where}`;
  if (b.seen.has(key)) return;
  b.seen.add(key);
  const x = deref(b, before);
  const y = deref(a, after);
  const tx = types(b, x);
  const ty = types(a, y);
  if (!covers(tx, ty)) out.breaking.push(`${where} can now be ${[...ty].filter((t) => !tx.has(t) && !tx.has("any")).join(" or ")}`);
  const vx = values(b, x);
  const vy = values(a, y);
  if (vx && vy) {
    const added = vy.filter((v) => !vx.includes(v));
    if (added.length) out.additive.push(`${where} has new values: ${added.join(", ")}`);
  }
  if (tx.has("object") || x.properties) {
    const px = props(x);
    const py = props(y);
    for (const [k, s] of Object.entries(px)) {
      if (!(k in py)) {
        if (y.properties || !ty.has("any")) out.breaking.push(`${where}.${k} was removed`);
        continue;
      }
      if (req(x).has(k) && !req(y).has(k)) out.breaking.push(`${where}.${k} may now be missing`);
      answer(b, a, s, py[k], `${where}.${k}`, out, depth + 1);
    }
    for (const k of Object.keys(py)) if (!(k in px)) out.additive.push(`${where}.${k} is new`);
  }
  if (x.items && y.items) answer(b, a, x.items as Schema, y.items as Schema, `${where}[]`, out, depth + 1);
  const ux = parts(x);
  const uy = parts(y);
  if (ux && uy) {
    const p = pairs(b, a, ux, uy);
    for (const [k, s, t] of p.both) answer(b, a, s, t, `${where}|${k}`, out, depth + 1);
    // a new kind of answer is like a new enum value: apps must tolerate it
    for (const k of p.added) out.additive.push(`${where} has a new kind: ${k}`);
  }
}

/** A request: apps send what the published spec took. */
function request(b: Ctx, a: Ctx, before: Schema | undefined, after: Schema | undefined, where: string, out: Out, depth = 0) {
  if (depth > 30) return;
  const x = deref(b, before);
  const y = deref(a, after);
  const tx = types(b, x);
  const ty = types(a, y);
  if (!covers(ty, tx)) out.breaking.push(`${where} no longer takes ${[...tx].filter((t) => !ty.has(t) && !ty.has("any")).join(" or ")}`);
  const vx = values(b, x);
  const vy = values(a, y);
  if (vx && vy) {
    const gone = vx.filter((v) => !vy.includes(v));
    if (gone.length) out.breaking.push(`${where} no longer takes ${gone.join(", ")}`);
    const added = vy.filter((v) => !vx.includes(v));
    if (added.length) out.additive.push(`${where} takes new values: ${added.join(", ")}`);
  } else if (!vx && vy && !tx.has("any")) out.breaking.push(`${where} now takes only ${vy.join(", ")}`);
  const px = props(x);
  const py = props(y);
  for (const k of req(y)) if (!req(x).has(k)) out.breaking.push(`${where}.${k} is now required`);
  for (const [k, s] of Object.entries(px)) {
    if (!(k in py)) out.breaking.push(`${where}.${k} is no longer taken`);
    else request(b, a, s, py[k], `${where}.${k}`, out, depth + 1);
  }
  for (const k of Object.keys(py)) if (!(k in px)) out.additive.push(`${where}.${k} is new`);
  if (x.items && y.items) request(b, a, x.items as Schema, y.items as Schema, `${where}[]`, out, depth + 1);
  const ux = parts(x);
  const uy = parts(y);
  if (ux && uy) {
    const p = pairs(b, a, ux, uy);
    for (const [k, s, t] of p.both) request(b, a, s, t, `${where}|${k}`, out, depth + 1);
    for (const k of p.gone) out.breaking.push(`${where} no longer takes the kind ${k}`);
    for (const k of p.added) out.additive.push(`${where} takes a new kind: ${k}`);
  }
}

/** Breaking and additive differences from the published spec to the current one. */
export function compareSpecs(published: Spec, current: Spec): Out {
  const out: Out = { breaking: [], additive: [] };
  const b: Ctx = { spec: published, seen: new Set() };
  const a: Ctx = { spec: current, seen: new Set() };
  for (const [path, ops] of Object.entries(published.paths)) {
    for (const m of METHODS) {
      const was = ops[m];
      if (!was) continue;
      const now = current.paths[path]?.[m];
      const route = `${m.toUpperCase()} ${path}`;
      if (!now) {
        out.breaking.push(`${route} was removed`);
        continue;
      }
      // what it takes
      const pb = new Map(((was.parameters ?? []) as Schema[]).map((p) => [`${String(p.in)}:${String(p.name)}`, p]));
      const pa = new Map(((now.parameters ?? []) as Schema[]).map((p) => [`${String(p.in)}:${String(p.name)}`, p]));
      for (const [k, p] of pa) {
        const before = pb.get(k);
        if (!before) {
          if (p.required) out.breaking.push(`${route} now requires ${k.replace(":", " parameter ")}`);
          else out.additive.push(`${route} takes ${k.replace(":", " parameter ")}`);
        } else {
          if (p.required && !before.required) out.breaking.push(`${route} now requires ${k.replace(":", " parameter ")}`);
          request(b, a, before.schema as Schema, p.schema as Schema, `${route} ${k}`, out);
        }
      }
      for (const k of pb.keys()) if (!pa.has(k)) out.breaking.push(`${route} no longer takes ${k.replace(":", " parameter ")}`);
      const bodyB = was.requestBody?.content?.["application/json"]?.schema;
      const bodyA = now.requestBody?.content?.["application/json"]?.schema;
      if (bodyB && bodyA) request(b, a, bodyB, bodyA, `${route} body`, out);
      else if (!bodyB && bodyA && now.requestBody?.required) out.breaking.push(`${route} now requires a body`);

      // what it answers
      const ok = (o: typeof was) => Object.keys(o.responses).find((c) => /^2/.test(c));
      if (ok(was) !== ok(now)) out.breaking.push(`${route} answers ${ok(now)} instead of ${ok(was)}`);
      const resB = was.responses[ok(was) ?? ""]?.content;
      const resA = now.responses[ok(now) ?? ""]?.content;
      if (resB?.["application/json"] && resA?.["application/json"])
        answer(b, a, resB["application/json"].schema, resA["application/json"].schema, `${route} answer`, out);
      else if (JSON.stringify(Object.keys(resB ?? {})) !== JSON.stringify(Object.keys(resA ?? {})))
        out.breaking.push(`${route} answers a different kind of content`);
    }
  }
  for (const [path, ops] of Object.entries(current.paths))
    for (const m of METHODS) if (ops[m] && !published.paths[path]?.[m]) out.additive.push(`${m.toUpperCase()} ${path} is new`);
  out.breaking = [...new Set(out.breaking)];
  out.additive = [...new Set(out.additive)];
  return out;
}

/** JSON as the spec file keeps it: two-space indent, a short schema on one line (easy to read in a diff). */
export function stringify(value: unknown): string {
  const inline = (v: unknown): string =>
    Array.isArray(v)
      ? `[${v.map(inline).join(", ")}]`
      : v && typeof v === "object"
        ? Object.keys(v).length
          ? `{ ${Object.entries(v)
              .map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`)
              .join(", ")} }`
          : "{}"
        : JSON.stringify(v);
  const print = (v: unknown, indent: string): string => {
    const flat = inline(v);
    if (!v || typeof v !== "object" || flat.length + indent.length <= 110) return flat;
    const next = `${indent}  `;
    if (Array.isArray(v)) return `[\n${v.map((x) => next + print(x, next)).join(",\n")}\n${indent}]`;
    return `{\n${Object.entries(v)
      .map(([k, x]) => `${next}${JSON.stringify(k)}: ${print(x, next)}`)
      .join(",\n")}\n${indent}}`;
  };
  return `${print(value, "")}\n`;
}
