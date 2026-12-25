import "reflect-metadata";
import { RequestMethod } from "@nestjs/common";
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA, RESPONSE_PASSTHROUGH_METADATA, ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
import { ApiErrorBody } from "@erp/contracts";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";
import { z } from "zod";
import { AppModule } from "../../src/app.module";
import { ACCESS_KEY, type AccessRule } from "../../src/auth/decorators";
import { ZodPipe } from "../../src/common/zod.pipe";

/*
 * The OpenAPI spec of /api/v2, built from the code itself (the design: "Each
 * version has an OpenAPI spec in the repository"):
 *
 *   - routes, who may call them and success codes: Nest's own metadata on
 *     the controllers (the same the router uses);
 *   - what a route takes (body, query): the Zod schema of its ZodPipe, as
 *     JSON Schema for what a client sends;
 *   - what it answers: the controller method's return type, read with the
 *     TypeScript checker. Named types (the contracts' views) become shared
 *     components.
 *
 * test/openapi.test.ts compares it with the published spec (openapi/v2.json)
 * and fails on a breaking change, or on a spec left out of date.
 */

export type Schema = Record<string, unknown>;
export type Operation = {
  operationId: string;
  summary?: string;
  tags: string[];
  security: Record<string, string[]>[];
  "x-access": Record<string, unknown>;
  parameters?: Schema[];
  requestBody?: { required: boolean; content: Record<string, { schema: Schema }> };
  responses: Record<string, { description: string; content?: Record<string, { schema: Schema }> }>;
};
export type Spec = {
  openapi: string;
  info: Record<string, unknown>;
  servers: { url: string }[];
  paths: Record<string, Record<string, Operation>>;
  components: { securitySchemes: Record<string, unknown>; schemas: Record<string, Schema> };
};

export const PREFIX = "/api/v2";
const API = resolve(__dirname, "../..");
const REPO = resolve(API, "../..");
const VERBS: Partial<Record<RequestMethod, string>> = {
  [RequestMethod.GET]: "get",
  [RequestMethod.POST]: "post",
  [RequestMethod.PUT]: "put",
  [RequestMethod.PATCH]: "patch",
  [RequestMethod.DELETE]: "delete",
};

type Ctor = { name: string; prototype: Record<string, unknown> };
type ModuleRef = Ctor | { module: Ctor; imports?: ModuleRef[]; controllers?: Ctor[] } | { forwardRef: () => ModuleRef };

/** Every controller the app module reaches. */
export function controllers(root: ModuleRef = AppModule as unknown as Ctor): Ctor[] {
  const seen = new Set<unknown>();
  const out = new Set<Ctor>();
  const visit = (ref: ModuleRef | undefined) => {
    if (!ref) return;
    if ("forwardRef" in ref) return visit(ref.forwardRef());
    if (seen.has(ref)) return;
    seen.add(ref);
    const mod = "module" in ref ? ref.module : ref;
    const extra = "module" in ref ? ref : { imports: [], controllers: [] };
    for (const c of [...((Reflect.getMetadata("controllers", mod) as Ctor[] | undefined) ?? []), ...(extra.controllers ?? [])]) out.add(c);
    for (const i of [...((Reflect.getMetadata("imports", mod) as ModuleRef[] | undefined) ?? []), ...(extra.imports ?? [])]) visit(i);
  };
  visit(root);
  return [...out].sort((a, b) => a.name.localeCompare(b.name));
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : [typeof v === "string" ? v : ""]);
const join2 = (...parts: string[]) =>
  `/${parts
    .map((p) => p.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/")}`;

export type Route = {
  /** "GET /api/v2/requests/:id", as the router lists it */
  key: string;
  verb: string;
  path: string;
  controller: Ctor;
  method: string;
};

/** The routes as Nest registers them under /api/v2. */
export function routes(list = controllers()): Route[] {
  const out: Route[] = [];
  for (const controller of list) {
    const bases = asList(Reflect.getMetadata(PATH_METADATA, controller));
    for (const method of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = controller.prototype[method];
      if (method === "constructor" || typeof handler !== "function") continue;
      const verb = VERBS[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod];
      const paths = Reflect.getMetadata(PATH_METADATA, handler) as unknown;
      if (!verb || paths === undefined) continue;
      for (const base of bases)
        for (const p of asList(paths)) {
          const path = join2(PREFIX, base, p);
          out.push({ key: `${verb.toUpperCase()} ${path}`, verb, path, controller, method });
        }
    }
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/* ------------------------------------------------------------ what it takes */

/** A schema's long regex is left out where its format says the same (uuid, date, email). */
function trim(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(trim);
  if (!v || typeof v !== "object") return v;
  const o = v as Schema;
  return Object.fromEntries(
    Object.entries(o)
      .filter(([k]) => !(k === "pattern" && typeof o.format === "string") && k !== "$schema")
      .map(([k, x]) => [k, trim(x)]),
  );
}

function jsonSchema(schema: z.ZodType): Schema {
  try {
    return trim(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })) as Schema;
  } catch {
    return {};
  }
}

type Arg = { index: number; data?: unknown; pipes?: unknown[] };
function args(route: Route): { type: number; arg: Arg }[] {
  const meta = (Reflect.getMetadata(ROUTE_ARGS_METADATA, route.controller, route.method) ?? {}) as Record<string, Arg>;
  return Object.entries(meta)
    .map(([k, arg]) => ({ type: /^(\d+):\d+$/.test(k) ? Number(k.split(":")[0]) : -1, arg }))
    .filter((a) => a.type >= 0)
    .sort((a, b) => a.arg.index - b.arg.index);
}
const zodOf = (arg: Arg) => {
  const pipe = arg.pipes?.find((p) => p instanceof ZodPipe) as unknown as { schema: z.ZodType } | undefined;
  return pipe?.schema;
};

/* ---------------------------------------------------------- what it answers */

let program: { checker: ts.TypeChecker; classes: Map<string, ts.ClassDeclaration>; names: Map<ts.Type, string> } | null = null;
function checker() {
  if (program) return program;
  const config = ts.getParsedCommandLineOfConfigFile(join(API, "tsconfig.build.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
  if (!config) throw new Error("can't read tsconfig.build.json");
  const p = ts.createProgram({ rootNames: config.fileNames, options: { ...config.options, noEmit: true } });
  const classes = new Map<string, ts.ClassDeclaration>();
  for (const file of p.getSourceFiles()) {
    if (!file.fileName.startsWith(join(API, "src"))) continue;
    ts.forEachChild(file, (node) => {
      if (ts.isClassDeclaration(node) && node.name && /\.controller\.ts$/.test(file.fileName)) classes.set(node.name.text, node);
    });
  }
  // every exported type of the contracts and the API by name: a type the checker reached through
  // z.infer<typeof X> is the same object as the one declared as X, though it no longer carries the name
  const tc = p.getTypeChecker();
  const names = new Map<ts.Type, string>();
  const taken = new Set<string>();
  const files = p
    .getSourceFiles()
    .filter((f) => oursFile(f.fileName) && !f.fileName.endsWith(".test.ts"))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));
  for (const file of files)
    for (const st of file.statements) {
      if (!(ts.isTypeAliasDeclaration(st) || ts.isInterfaceDeclaration(st)) || st.typeParameters?.length) continue;
      if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      const sym = tc.getSymbolAtLocation(st.name);
      if (!sym) continue;
      const type = tc.getDeclaredTypeOfSymbol(sym);
      if (names.has(type) || !(type.flags & ts.TypeFlags.Object || type.isUnion() || type.isIntersection())) continue;
      let name = st.name.text;
      for (let n = 2; taken.has(name); n++) name = `${st.name.text}${n}`;
      taken.add(name);
      names.set(type, name);
    }
  program = { checker: tc, classes, names };
  return program;
}

/** Our own code: a name from it is worth a shared component. */
const oursFile = (f: string) => (f.startsWith(join(REPO, "packages/contracts")) || f.startsWith(join(API, "src"))) && !f.includes("node_modules");
const ours = (decl: ts.Declaration | undefined) => oursFile(decl?.getSourceFile().fileName ?? "");

class Schemas {
  readonly components: Record<string, Schema> = {};
  private readonly names = new Map<ts.Symbol, string>();
  private readonly building = new Set<string>();
  constructor(
    private readonly tc: ts.TypeChecker,
    private readonly known: Map<ts.Type, string>,
  ) {}

  /** A JSON Schema for a value of this type, as it is sent (Dates as strings, undefined left out). */
  of(type: ts.Type, depth = 0): Schema {
    const named = this.named(type);
    if (named) {
      if (!this.components[named] && !this.building.has(named)) {
        this.building.add(named);
        this.components[named] = this.build(type, depth);
        this.building.delete(named);
      }
      return { $ref: `#/components/schemas/${named}` };
    }
    return this.build(type, depth);
  }

  private named(type: ts.Type): string | null {
    const byType = this.known.get(type);
    if (byType) return byType;
    const alias = type.aliasSymbol && !type.aliasTypeArguments?.length ? type.aliasSymbol : null;
    const sym = alias ?? (type.symbol && type.symbol.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.Class) ? type.symbol : null);
    if (!sym || !ours(sym.declarations?.[0])) return null;
    const known = this.names.get(sym);
    if (known) return known;
    let name = sym.name;
    const used = new Set([...this.names.values(), ...this.known.values()]);
    for (let n = 2; used.has(name); n++) name = `${sym.name}${n}`;
    this.names.set(sym, name);
    return name;
  }

  private build(type: ts.Type, depth: number): Schema {
    const tc = this.tc;
    const f = type.flags;
    if (depth > 14 || f & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
    if (f & ts.TypeFlags.StringLiteral) return { type: "string", const: (type as ts.StringLiteralType).value };
    if (f & ts.TypeFlags.NumberLiteral) return { type: "number", const: (type as ts.NumberLiteralType).value };
    if (f & ts.TypeFlags.BooleanLiteral) return { type: "boolean", const: (type as unknown as { intrinsicName: string }).intrinsicName === "true" };
    if (f & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral)) return { type: "string" };
    if (f & ts.TypeFlags.Number) return { type: "number" };
    if (f & ts.TypeFlags.Boolean) return { type: "boolean" };
    if (f & (ts.TypeFlags.BigInt | ts.TypeFlags.BigIntLiteral)) return { type: "string" };
    if (f & ts.TypeFlags.Null) return { type: "null" };
    if (f & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return {};
    if (f & ts.TypeFlags.Never) return { not: {} };
    if (type.isUnion()) return this.union(type.types, depth);
    const name = type.symbol?.name;
    if (name === "Date") return { type: "string", format: "date-time" };
    if (name === "Decimal") return { type: "string", format: "decimal" };
    if (name === "Buffer" || name === "Uint8Array" || name === "StreamableFile") return { type: "string", format: "binary" };
    if (name === "Map" || name === "Set") return {};
    if (tc.isArrayType(type) || tc.isTupleType(type)) {
      const items = tc.getTypeArguments(type as ts.TypeReference);
      if (tc.isTupleType(type)) return { type: "array", prefixItems: items.map((t) => this.of(t, depth + 1)), items: false };
      return { type: "array", items: items[0] ? this.of(items[0], depth + 1) : {} };
    }
    if (f & ts.TypeFlags.Object || type.isIntersection()) return this.object(type, depth);
    return {};
  }

  private union(members: ts.Type[], depth: number): Schema {
    const kept = members.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)));
    const nullable = kept.some((t) => t.flags & ts.TypeFlags.Null);
    let rest = kept.filter((t) => !(t.flags & ts.TypeFlags.Null));
    // true | false is a boolean
    const bools = rest.filter((t) => t.flags & ts.TypeFlags.BooleanLiteral);
    if (bools.length === 2) rest = [...rest.filter((t) => !(t.flags & ts.TypeFlags.BooleanLiteral)), this.tc.getBooleanType()];
    let out: Schema;
    if (rest.length && rest.every((t) => t.flags & ts.TypeFlags.StringLiteral)) {
      out = { type: "string", enum: rest.map((t) => (t as ts.StringLiteralType).value).sort() };
    } else if (rest.length && rest.every((t) => t.flags & ts.TypeFlags.NumberLiteral)) {
      out = { type: "number", enum: rest.map((t) => (t as ts.NumberLiteralType).value).sort((a, b) => a - b) };
    } else if (rest.length === 1) {
      out = this.of(rest[0]!, depth + 1);
    } else if (rest.length === 0) {
      return nullable ? { type: "null" } : {};
    } else {
      // the checker orders a union by its own type ids, which move when unrelated code changes
      out = { anyOf: rest.map((t) => this.of(t, depth + 1)).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))) };
    }
    if (!nullable) return out;
    if (typeof out.type === "string" && !out.$ref)
      return { ...out, type: [out.type, "null"], ...(Array.isArray(out.enum) ? { enum: [...(out.enum as unknown[]), null] } : {}) };
    return { anyOf: [...((out.anyOf as Schema[] | undefined) ?? [out]), { type: "null" }] };
  }

  private object(type: ts.Type, depth: number): Schema {
    const tc = this.tc;
    const properties: Record<string, Schema> = {};
    const required: string[] = [];
    for (const prop of tc.getPropertiesOfType(type)) {
      const t = tc.getTypeOfSymbol(prop);
      // methods aren't sent
      if (tc.getSignaturesOfType(t, ts.SignatureKind.Call).length && !tc.getPropertiesOfType(t).length) continue;
      const optional =
        Boolean(prop.flags & ts.SymbolFlags.Optional) ||
        (t.isUnion() && t.types.some((m) => m.flags & ts.TypeFlags.Undefined)) ||
        Boolean(t.flags & ts.TypeFlags.Undefined);
      properties[prop.name] = this.of(t, depth + 1);
      if (!optional) required.push(prop.name);
    }
    const index = tc.getIndexInfosOfType(type).find((i) => i.keyType.flags & ts.TypeFlags.String);
    return {
      type: "object",
      properties,
      ...(required.length ? { required } : {}),
      ...(index ? { additionalProperties: this.of(index.type, depth + 1) } : {}),
    };
  }
}

/* ------------------------------------------------------------------- spec */

function access(route: Route): { security: Record<string, string[]>[]; rule: Record<string, unknown> } {
  const handler = route.controller.prototype[route.method] as object;
  const rule = (Reflect.getMetadata(ACCESS_KEY, handler) ?? Reflect.getMetadata(ACCESS_KEY, route.controller)) as AccessRule | undefined;
  if (!rule || rule.kind === "public") return { security: [], rule: { kind: rule?.kind ?? "none" } };
  if (rule.kind === "platform") return { security: [{ platform: [] }], rule: { kind: "platform", ...(rule.roles ? { roles: rule.roles } : {}) } };
  if (rule.kind === "permission") return { security: [{ school: [] }], rule: { kind: "permission", anyOf: rule.anyOf } };
  return { security: [{ school: [] }], rule: { kind: "member", ...(rule.audiences ? { audiences: rule.audiences } : {}) } };
}

export function buildSpec(): Spec {
  const { checker: tc, classes, names } = checker();
  const schemas = new Schemas(tc, names);
  const paths: Spec["paths"] = {};
  const ids = new Map<string, number>();
  for (const route of routes()) {
    const path = route.path.slice(PREFIX.length).replace(/:(\w+)/g, "{$1}") || "/";
    const tag = String(asList(Reflect.getMetadata(PATH_METADATA, route.controller))[0] || "root").split("/")[0]!;
    let operationId = `${route.controller.name.replace(/Controller$/, "")}.${route.method}`;
    const seen = ids.get(operationId) ?? 0;
    ids.set(operationId, seen + 1);
    if (seen) operationId += `.${seen + 1}`;
    const { security, rule } = access(route);
    const op: Operation = { operationId, tags: [tag], security, "x-access": rule, responses: {} };

    // what it takes
    const parameters: Schema[] = [...route.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    let writesItself = false;
    for (const { type, arg } of args(route)) {
      const zod = zodOf(arg);
      if (type === RouteParamtypes.BODY && zod) op.requestBody = { required: true, content: { "application/json": { schema: jsonSchema(zod) } } };
      if (type === RouteParamtypes.QUERY && zod) {
        const q = jsonSchema(zod);
        const props = (q.properties ?? {}) as Record<string, Schema>;
        const req = new Set((q.required as string[] | undefined) ?? []);
        for (const [name, schema] of Object.entries(props)) parameters.push({ name, in: "query", required: req.has(name), schema });
      }
      if (type === RouteParamtypes.FILE || type === RouteParamtypes.FILES)
        op.requestBody = { required: true, content: { "multipart/form-data": { schema: { type: "object" } } } };
      if (type === RouteParamtypes.RESPONSE && !Reflect.getMetadata(RESPONSE_PASSTHROUGH_METADATA, route.controller, route.method)) writesItself = true;
    }
    if (parameters.length) op.parameters = parameters;

    // what it answers
    const code = String(
      (Reflect.getMetadata(HTTP_CODE_METADATA, route.controller.prototype[route.method] as object) as number | undefined) ??
        (route.verb === "post" ? 201 : 200),
    );
    const decl = classes
      .get(route.controller.name)
      ?.members.find((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && m.name.getText() === route.method);
    const sig = decl && tc.getSignatureFromDeclaration(decl);
    const answer = sig ? tc.getAwaitedType(tc.getReturnTypeOfSignature(sig)) : undefined;
    if (writesItself) op.responses[code] = { description: "Answered by the route itself (a page or a redirect)." };
    else if (!answer || answer.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) op.responses[code] = { description: "Done." };
    else if (answer.symbol?.name === "StreamableFile")
      op.responses[code] = { description: "A file.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } };
    else op.responses[code] = { description: "OK.", content: { "application/json": { schema: schemas.of(answer) } } };
    op.responses["4XX"] = {
      description: "The one error shape, its message in the language asked for.",
      content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
    };

    (paths[path] ??= {})[route.verb] = op;
  }

  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return {
    openapi: "3.1.0",
    info: {
      title: "School ERP API",
      version: "2",
      description:
        "One API for the admin panel, the console and the apps. Every client sends X-Client-Id (app.<brand>.<platform>, admin-web or console-web); apps also send X-App-Version and Accept-Language, and an Idempotency-Key on submits. Within v2, changes are additive only; a breaking change makes a new version, and while v2 is being retired every answer carries Deprecation and Sunset headers.",
    },
    servers: [{ url: PREFIX }],
    paths: sorted(Object.fromEntries(Object.entries(paths).map(([p, ops]) => [p, sorted(ops)]))),
    components: {
      securitySchemes: {
        school: { type: "http", scheme: "bearer", description: "A school member's access token (the web apps send it as a cookie)." },
        platform: { type: "http", scheme: "bearer", description: "A platform (console) access token." },
      },
      schemas: sorted({ ...schemas.components, ApiError: jsonSchema(ApiErrorBody) }),
    },
  };
}

export const SPEC_FILE = join(API, "openapi", "v2.json");
export const CHANGELOG_FILE = join(dirname(SPEC_FILE), "CHANGELOG.md");
