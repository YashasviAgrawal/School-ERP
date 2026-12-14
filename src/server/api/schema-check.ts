/**
 * A small JSON Schema (2020-12) checker for the subset the contracts use: type, enum, const,
 * properties/required/additionalProperties, items, anyOf/oneOf/allOf, format (uuid, date,
 * date-time), minItems/maxItems, minLength/maxLength and local `$ref`s. The contract tests run
 * every API response through it. `strict` also reports properties the schema doesn't list, so an
 * undocumented field fails the tests (apps themselves must tolerate new fields).
 */
type Schema = { [k: string]: unknown };

const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  date: /^\d{4}-\d{2}-\d{2}$/,
  "date-time": /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
};

function typeOf(v: unknown) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function resolve(s: Schema, root: Schema): Schema {
  let cur = s;
  for (let i = 0; i < 10 && typeof cur.$ref === "string"; i++) {
    const path = (cur.$ref as string).replace(/^#\//, "").split("/");
    cur = path.reduce<unknown>((o, k) => (o as Schema)?.[k], root) as Schema;
    if (!cur) throw new Error(`Unresolved $ref ${s.$ref}`);
  }
  return cur;
}

export function check(schema: Schema, value: unknown, opts: { strict?: boolean; root?: Schema } = {}, path = "$"): string[] {
  const root = opts.root ?? schema;
  const s = resolve(schema, root);
  const errs: string[] = [];
  const types = s.type === undefined ? null : Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
  if (types) {
    const t = typeOf(value);
    if (!types.includes(t) && !(t === "integer" && types.includes("number"))) return [`${path}: expected ${types.join(" or ")}, got ${t}`];
  }
  if ("const" in s && value !== s.const) errs.push(`${path}: expected ${JSON.stringify(s.const)}, got ${JSON.stringify(value)}`);
  if (Array.isArray(s.enum) && !s.enum.includes(value)) errs.push(`${path}: ${JSON.stringify(value)} is not one of ${JSON.stringify(s.enum)}`);
  if (typeof value === "string") {
    if (typeof s.format === "string" && FORMATS[s.format] && !FORMATS[s.format].test(value)) errs.push(`${path}: "${value}" is not a ${s.format}`);
    if (typeof s.minLength === "number" && value.length < s.minLength) errs.push(`${path}: shorter than ${s.minLength}`);
    if (typeof s.maxLength === "number" && value.length > s.maxLength) errs.push(`${path}: longer than ${s.maxLength}`);
  }
  if (Array.isArray(value)) {
    if (typeof s.minItems === "number" && value.length < s.minItems) errs.push(`${path}: fewer than ${s.minItems} items`);
    if (typeof s.maxItems === "number" && value.length > s.maxItems) errs.push(`${path}: more than ${s.maxItems} items`);
    if (s.items && typeof s.items === "object") value.forEach((v, i) => errs.push(...check(s.items as Schema, v, { ...opts, root }, `${path}[${i}]`)));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const props = (s.properties ?? {}) as Record<string, Schema>;
    for (const r of (s.required ?? []) as string[]) if (!(r in value)) errs.push(`${path}.${r}: missing`);
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errs.push(...check(props[k], v, { ...opts, root }, `${path}.${k}`));
      else if (s.additionalProperties && typeof s.additionalProperties === "object") errs.push(...check(s.additionalProperties as Schema, v, { ...opts, root }, `${path}.${k}`));
      else if (s.additionalProperties === false || (opts.strict && s.properties && !s.additionalProperties && v !== undefined)) errs.push(`${path}.${k}: not in the spec`);
    }
  }
  for (const key of ["anyOf", "oneOf"] as const) {
    const list = s[key] as Schema[] | undefined;
    if (!list) continue;
    const results = list.map((sub) => check(sub, value, { ...opts, root }, path));
    const passing = results.filter((r) => !r.length).length;
    if (key === "anyOf" && !passing) errs.push(`${path}: matches none of the alternatives (${results.map((r) => r[0]).join("; ")})`);
    if (key === "oneOf" && passing !== 1) errs.push(`${path}: matches ${passing} of the oneOf alternatives, needs exactly one`);
  }
  for (const sub of (s.allOf ?? []) as Schema[]) errs.push(...check(sub, value, { ...opts, root }, path));
  return errs;
}
