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
  const e = expr.trim();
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
