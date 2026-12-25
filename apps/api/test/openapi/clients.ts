import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Spec } from "./build";

/*
 * The calls the admin panel, the console and the app make, read from their
 * source: every API call whose path is written out (api.get("/students"),
 * useApi(`/requests/${id}`), ...). Each must be a route of the spec, so a
 * client can't drift from the API without a test failing.
 */

const REPO = resolve(__dirname, "../../../..");
export const CLIENT_DIRS = [
  "apps/admin/app",
  "apps/admin/components",
  "apps/admin/lib",
  "apps/console/app",
  "apps/console/components",
  "apps/console/lib",
  "apps/mobile/app",
  "apps/mobile/src",
];

/** How each kind of call reaches the API. */
const CALLS: Record<string, string> = {
  "api.get": "get",
  "api.post": "post",
  "api.put": "put",
  "api.patch": "patch",
  "api.delete": "delete",
  useApi: "get",
  useFetch: "get",
  useVisitData: "get",
  fetchFile: "get",
  downloadFile: "get",
};
const CALL = new RegExp(
  `\\b(${Object.keys(CALLS)
    .map((c) => c.replace(".", "\\s*\\.\\s*"))
    .join("|")})\\b(?:<[^()]*?>)?\\(`,
  "g",
);

/** <ExcelButton path="/students/export" />: a download of the list. */
const EXCEL = /<ExcelButton\b[^>]*?\bpath=(?:"(\/[^"]*)"|\{\s*["'`](\/[^"'`]*)["'`]\s*\})/g;

export type ClientCall = { file: string; line: number; verb: string; path: string };

function files(dir: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

/** The first argument's text: up to a comma or closing bracket at its own depth. */
function firstArgument(src: string, from: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < src.length && i < from + 600; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (quote === "`" && c === "$" && src[i + 1] === "{") {
        // a template's ${...}: skip to its closing brace
        let d = 0;
        for (i++; i < src.length; i++) {
          if (src[i] === "{") d++;
          else if (src[i] === "}" && --d === 0) break;
        }
      } else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) return src.slice(from, i);
      depth--;
    } else if (c === "," && depth === 0) return src.slice(from, i);
  }
  return src.slice(from, from + 600);
}

/** API paths written out in an argument: "/x", `/x/${id}` (a ${} becomes {}), without a query. */
function pathsIn(arg: string): string[] {
  const out: string[] = [];
  const literal = /"(\/[^"]*)"|'(\/[^']*)'|`(\/(?:[^`\\$]|\\.|\$(?!\{)|\$\{(?:[^{}]|\{[^{}]*\})*\})*)`/g;
  for (const m of arg.matchAll(literal)) {
    const raw = (m[1] ?? m[2] ?? m[3])!;
    out.push(raw.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "{}").split("?")[0]!);
  }
  return out;
}

export function clientCalls(dirs = CLIENT_DIRS): ClientCall[] {
  const out: ClientCall[] = [];
  for (const dir of dirs)
    for (const file of files(join(REPO, dir))) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(CALL)) {
        const at = m.index + m[0].length;
        const line = src.slice(0, m.index).split("\n").length;
        const verb = CALLS[m[1]!.replace(/\s+/g, "")]!;
        for (const path of pathsIn(firstArgument(src, at))) out.push({ file: relative(REPO, file), line, verb, path });
      }
      for (const m of src.matchAll(EXCEL)) {
        const path = (m[1] ?? m[2])!.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "{}").split("?")[0]!;
        out.push({ file: relative(REPO, file), line: src.slice(0, m.index).split("\n").length, verb: "get", path });
      }
    }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");

/**
 * The spec route a call reaches, if any: a {} in the call stands for any one
 * segment, and so does a {param} in the spec. Like the router, a written-out
 * segment wins over a parameter (/requests/settings, not /requests/{id}).
 */
export function routeFor(spec: Spec, call: Pick<ClientCall, "verb" | "path">): string | null {
  const candidates = [call.path];
  // `/students${query}`: a ${} glued to the end may be a query string
  if (/[^/]\{\}$/.test(call.path)) candidates.push(call.path.replace(/\{\}$/, ""));
  let best: { route: string; score: number } | null = null;
  for (const path of candidates) {
    const segs = path.replace(/\/+$/, "").split("/").slice(1);
    for (const [route, ops] of Object.entries(spec.paths)) {
      if (!ops[call.verb]) continue;
      const parts = route.split("/").slice(1);
      if (parts.length !== segs.length) continue;
      let score = 0;
      const fits = parts.every((p, i) => {
        const seg = segs[i]!;
        if (p === seg) return ++score > 0;
        if (seg === "{}" || /^\{\w+\}$/.test(p)) return true;
        return seg.includes("{}") && new RegExp(`^${seg.split("{}").map(escape).join(".+")}$`).test(p);
      });
      if (fits && (!best || score > best.score)) best = { route: `${call.verb.toUpperCase()} ${route}`, score };
    }
  }
  return best?.route ?? null;
}
