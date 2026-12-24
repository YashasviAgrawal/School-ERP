import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the sentences an API file can answer with: the message of each
 * Errors.validation / conflict / rateLimited and new AppError call, and the
 * word given to Errors.notFound / forbidden / moduleOff. A ternary gives both
 * arms; ${…} inside a template is written {}. What can't be read this way (a
 * variable, a sentence built from nested pieces) is reported, so the test can
 * name it rather than pass it by.
 */
export type Found =
  | { kind: "sentence"; text: string; file: string }
  | { kind: "word"; of: "notFound" | "forbidden" | "moduleOff"; text: string; template: boolean; file: string }
  | { kind: "unreadable"; call: string; src: string; file: string };

const CALL = /\b(?:Errors\.(validation|conflict|rateLimited|forbidden|notFound|moduleOff|unauthenticated)|new AppError)\(/g;

/** The index just past a literal starting at i (", ' or `), following ${…} in templates. */
function skipLiteral(s: string, i: number): number {
  const q = s[i]!;
  i++;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\") i += 2;
    else if (c === q) return i + 1;
    else if (q === "`" && c === "$" && s[i + 1] === "{") i = skipBalanced(s, i + 1);
    else i++;
  }
  return i;
}

/** From an opening bracket at i, the index just past its match. */
function skipBalanced(s: string, i: number): number {
  const open = s[i]!;
  const close = open === "(" ? ")" : open === "[" ? "]" : "}";
  let depth = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipLiteral(s, i);
      continue;
    }
    if (c === "/" && s[i + 1] === "/") {
      i = s.indexOf("\n", i);
      if (i < 0) return s.length;
      continue;
    }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
    i++;
  }
  return i;
}

/** The top-level pieces of s split at sep (commas between arguments, or a ternary's ? and :). */
function splitTop(s: string, seps: string): { piece: string; sep: string }[] {
  const out: { piece: string; sep: string }[] = [];
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'" || c === "`") i = skipLiteral(s, i);
    else if (c === "(" || c === "[" || c === "{") i = skipBalanced(s, i);
    // ?. and ?? aren't a ternary
    else if (seps.includes(c) && !(c === "?" && (s[i + 1] === "." || s[i + 1] === "?" || s[i - 1] === "?"))) {
      out.push({ piece: s.slice(start, i), sep: c });
      start = ++i;
    } else i++;
  }
  out.push({ piece: s.slice(start), sep: "" });
  return out;
}

/** The sentences one message expression can give, or null when it isn't made of whole literals. */
function sentencesOf(expr: string): string[] | null {
  let e = expr.trim();
  while (e.startsWith("(") && skipBalanced(e, 0) === e.length) e = e.slice(1, -1).trim();
  const parts = splitTop(e, "?:");
  if (parts.length >= 3 && parts[0]!.sep === "?") {
    // cond ? a : b (a ternary in an arm is split again)
    const rest = e.slice(parts[0]!.piece.length + 1);
    const arms = splitTop(rest, ":");
    const a = sentencesOf(arms[0]!.piece);
    const b = sentencesOf(rest.slice(arms[0]!.piece.length + 1));
    return a && b ? [...a, ...b] : null;
  }
  if (/^"(?:\\.|[^"\\])*"$/.test(e) || /^'(?:\\.|[^'\\])*'$/.test(e))
    return [JSON.parse(e[0] === "'" ? `"${e.slice(1, -1).replace(/"/g, '\\"')}"` : e) as string];
  if (e.startsWith("`") && skipLiteral(e, 0) === e.length) {
    let out = "";
    let i = 1;
    while (i < e.length - 1) {
      if (e[i] === "\\") {
        out += e[i + 1];
        i += 2;
      } else if (e[i] === "$" && e[i + 1] === "{") {
        const end = skipBalanced(e, i + 1);
        // a piece of the sentence chosen inside ${…} can't be matched: split it into whole sentences
        if (/["'`]/.test(e.slice(i + 2, end - 1))) return null;
        out += "{}";
        i = end;
      } else out += e[i++];
    }
    return [out];
  }
  return null;
}

export function readErrors(root: string, file: string): Found[] {
  const s = readFileSync(join(root, file), "utf8");
  const out: Found[] = [];
  for (const m of s.matchAll(CALL)) {
    const open = m.index + m[0].length - 1;
    const end = skipBalanced(s, open);
    const args = splitTop(s.slice(open + 1, end - 1), ",").map((a) => a.piece);
    const call = m[1] ?? "AppError";
    if (call === "unauthenticated") continue;
    const msg = (call === "conflict" || call === "AppError" ? args[1] : args[0])?.trim() ?? "";
    if (!msg) continue; // the default wording, in errors.ts
    const got = sentencesOf(msg);
    if (call === "notFound" || call === "forbidden" || call === "moduleOff") {
      if (got) for (const t of got) out.push({ kind: "word", of: call, text: t, template: t.includes("{}"), file });
      else out.push({ kind: "unreadable", call, src: msg.slice(0, 120), file });
    } else if (got) for (const t of got) out.push({ kind: "sentence", text: t, file });
    else out.push({ kind: "unreadable", call, src: msg.slice(0, 120), file });
  }
  return out;
}

/** Validation messages written in a contracts file: the last argument of a check (.min(1, "…")), or an error/message field. */
export function readContractMessages(root: string, file: string): string[] {
  const s = readFileSync(join(root, file), "utf8");
  const out = new Set<string>();
  const check = /\.(?:min|max|length|regex|refine|superRefine|email|uuid|int|positive|nonnegative|multipleOf|gte|lte|gt|lt|nonempty)\(/g;
  for (const m of s.matchAll(check)) {
    const open = m.index + m[0].length - 1;
    const args = splitTop(s.slice(open + 1, skipBalanced(s, open) - 1), ",").map((a) => a.piece.trim());
    const last = args[args.length - 1] ?? "";
    if (/^"(?:\\.|[^"\\])*"$/.test(last)) out.add(JSON.parse(last) as string);
  }
  for (const m of s.matchAll(/\b(?:error|message):\s*("(?:\\.|[^"\\])*")/g)) out.add(JSON.parse(m[1]!) as string);
  // a whole sentence given to a helper, e.g. details(3, "Say why your child will be away.")
  for (const m of s.matchAll(/[(,]\s*("(?:\\.|[^"\\])*[.?]")\s*[,)]/g)) out.add(JSON.parse(m[1]!) as string);
  // a sentence for people starts with a capital letter and has a space in it
  return [...out].filter((t) => /^[A-Z]/.test(t) && t.includes(" "));
}

/**
 * The alert texts an API file writes: the title and body of each message put in
 * someone's inbox (and pushed to their phone). An inbox item is the object
 * with a `category:` key; its `title` and `body` are read, and a variable is
 * followed to its `const` / `let` in the same file. The helpers that build the
 * items from a title and a body (`this.messages(to, title, body, …)`,
 * `this.tell(…, title, body, …)`) are read at each call. What can't be read
 * (a person's own words, a helper's result) is reported, so the test can say
 * where its sentences are.
 */
export type Alert = { kind: "sentence"; text: string; file: string; line: number } | { kind: "unreadable"; src: string; file: string; line: number };

/** The spans of the object literals that have `key:` at their top level. */
function objectsWith(s: string, key: string): { start: number; end: number }[] {
  const found = new Set<number>();
  const stack: number[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipLiteral(s, i);
      continue;
    }
    if (c === "/" && s[i + 1] === "/") {
      i = s.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (c === "/" && s[i + 1] === "*") {
      i = s.indexOf("*/", i) + 2;
      if (i < 2) break;
      continue;
    }
    if (c === "{") stack.push(i);
    else if (c === "}") stack.pop();
    else if (stack.length && s.startsWith(`${key}:`, i) && !/[\w.$]/.test(s[i - 1] ?? "")) found.add(stack[stack.length - 1]!);
    i++;
  }
  return [...found].map((start) => ({ start, end: skipBalanced(s, start) }));
}

/** The expression starting at i, up to the next top-level , or ; or closing bracket. */
function exprAt(s: string, i: number): string {
  const start = i;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'" || c === "`") i = skipLiteral(s, i);
    else if (c === "(" || c === "[" || c === "{") i = skipBalanced(s, i);
    else if (c === "," || c === ";" || c === ")" || c === "]" || c === "}") break;
    else i++;
  }
  return s.slice(start, i).trim();
}

/** Where a top-level ?? or || is in e, or -1. */
function topOp(e: string): number {
  let i = 0;
  while (i < e.length) {
    const c = e[i]!;
    if (c === '"' || c === "'" || c === "`") i = skipLiteral(e, i);
    else if (c === "(" || c === "[" || c === "{") i = skipBalanced(e, i);
    else if ((c === "?" && e[i + 1] === "?") || (c === "|" && e[i + 1] === "|")) return i;
    else i++;
  }
  return -1;
}

/** cond ? a : b, split at its own ? and the : that matches it (nested ternaries included), or null. */
function ternary(e: string): [string, string, string] | null {
  const parts = splitTop(e, "?:");
  if (parts.length < 3 || parts[0]!.sep !== "?") return null;
  let depth = 0;
  let at = 0;
  for (let k = 0; k < parts.length - 1; k++) {
    at += parts[k]!.piece.length + 1;
    if (parts[k]!.sep === "?") depth++;
    else if (--depth === 0) {
      const q = parts[0]!.piece.length;
      return [e.slice(0, q), e.slice(q + 1, at - 1), e.slice(at)];
    }
  }
  return null;
}

/**
 * Which helpers build inbox items from a title and a body, per file: the
 * positions of the title and body among their arguments, or "object" when
 * they are given as { title, body }.
 */
export type AlertHelpers = Record<string, number[] | "object">;

export function readAlerts(root: string, file: string, helpers: AlertHelpers = {}): Alert[] {
  const s = readFileSync(join(root, file), "utf8");
  const out: Alert[] = [];
  const lineAt = (i: number) => s.slice(0, i).split("\n").length;
  const read = (expr: string, at: number, depth = 0): void => {
    let e = expr.trim();
    while (e.startsWith("(") && skipBalanced(e, 0) === e.length) e = e.slice(1, -1).trim();
    if (!e) return;
    const unreadable = () => out.push({ kind: "unreadable", src: e.replace(/\s+/g, " ").slice(0, 140), file, line: lineAt(at) });
    const t = ternary(e);
    if (t) {
      read(t[1], at, depth);
      read(t[2], at, depth);
      return;
    }
    const op = topOp(e);
    // note ?? "…": the person's own words, or the school's sentence
    if (op > 0 && /^[\w$.!]+$/.test(e.slice(0, op).trim())) return read(e.slice(op + 2), at, depth);
    if (/^[A-Za-z_$][\w$]*$/.test(e) && depth < 3) {
      // a variable: each value given to it in this function before this point
      const fn = Math.max(0, ...[...s.slice(0, at).matchAll(/\n {2}(?:private |async |public |static )*[a-zA-Z]\w*\s*[(<]/g)].map((x) => x.index));
      const sets = [...s.slice(fn, at).matchAll(new RegExp(`(?:\\b(?:const|let)\\s+|[;{}\\n]\\s*)${e}\\b(?:\\s*:\\s*[\\w<>|\\s]+?)?\\s*=(?!=)\\s*`, "g"))];
      if (sets.length) {
        for (const d of sets) read(exprAt(s, fn + d.index + d[0].length), at, depth + 1);
        return;
      }
    }
    const got = sentencesOf(e);
    if (got) for (const text of got) out.push({ kind: "sentence", text, file, line: lineAt(at) });
    else unreadable();
  };
  const fieldsOf = (src: string) => splitTop(src, ",").map((p) => p.piece);
  for (const o of objectsWith(s, "category")) {
    const fields = fieldsOf(s.slice(o.start + 1, o.end - 1));
    if (!fields.some((f) => /^\s*userId\b/.test(f))) continue;
    for (const piece of fields) {
      const f = /^\s*(title|body)\s*(?::\s*([\s\S]*))?$/.exec(piece);
      if (f) read(f[2] ?? f[1]!, o.start);
    }
  }
  for (const [name, at] of Object.entries(helpers)) {
    for (const m of s.matchAll(new RegExp(`\\bthis\\.${name}\\(`, "g"))) {
      const open = m.index + m[0].length - 1;
      const args = fieldsOf(s.slice(open + 1, skipBalanced(s, open) - 1));
      if (at === "object") {
        for (const x of args.filter((a) => a.trim().startsWith("{")))
          for (const f of fieldsOf(x.trim().slice(1, -1))) {
            const t = /^\s*(title|body)\s*:\s*([\s\S]*)$/.exec(f);
            if (t) read(t[2]!, m.index);
          }
      } else for (const k of at) if (args[k] !== undefined) read(args[k], m.index);
    }
  }
  return out;
}
