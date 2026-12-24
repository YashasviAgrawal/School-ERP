import { SENTENCES, WORDS } from "./hindi";

export type Lang = "en" | "hi";

/** The language an answer is wanted in: Hindi when Accept-Language puts it first ("hi", "hi-IN", "hi;q=1, en"). */
export function langOf(header: unknown): Lang {
  const raw = Array.isArray(header) ? header[0] : header;
  const first = (typeof raw === "string" ? raw : "").split(",")[0]!.trim().toLowerCase();
  return /^hi(\b|[-_;])/.test(first) ? "hi" : "en";
}

type Pattern = { re: RegExp; hi: string; literal: number };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The sentences with values in them, most specific first (the longest fixed text). */
const PATTERNS: Pattern[] = Object.entries(SENTENCES)
  .filter(([en]) => en.includes("{}"))
  .map(([en, hi]) => ({ re: new RegExp(`^${en.split("{}").map(escape).join("(.*?)")}$`, "s"), hi, literal: en.replace(/\{\}/g, "").length }))
  .sort((a, b) => b.literal - a.literal);

/** A value put into a sentence, in Hindi if it is a word or phrase we know; null if not. */
function sayValue(v: string, depth: number): string | null {
  if (WORDS[v] !== undefined) return WORDS[v];
  if (SENTENCES[v] !== undefined) return SENTENCES[v];
  // a phrase with a value of its own ("Sunday is not a school day"); short patterns could match any name
  return depth < 2 ? match(v, depth + 1, 8) : null;
}

function match(text: string, depth: number, minLiteral = 0): string | null {
  for (const p of PATTERNS) {
    if (p.literal < minLiteral) continue;
    const m = p.re.exec(text);
    if (!m) continue;
    const values = m.slice(1);
    let ok = true;
    const out = p.hi.replace(/\{(w?)(\d)\}/g, (_, must: string, n: string) => {
      const v = values[Number(n)] ?? "";
      const said = sayValue(v, depth);
      if (must && said === null) ok = false;
      return said ?? v;
    });
    if (ok) return out;
  }
  return null;
}

/** An English sentence from the API in Hindi, or null when there is no Hindi for it. */
export function inHindi(text: string): string | null {
  return SENTENCES[text] ?? match(text, 0);
}

/** What to say in Hindi when a sentence has none: the meaning of its code, where that says enough. */
const BY_CODE: Record<string, string> = {
  UNAUTHENTICATED: "कृपया फिर से साइन इन करें।",
  FORBIDDEN: "आपको यह करने की अनुमति नहीं है।",
  NOT_FOUND: "यह रिकॉर्ड नहीं मिला।",
  MODULE_DISABLED: "यह सुविधा आपके स्कूल के प्लान में नहीं है।",
  RATE_LIMITED: "बहुत बार कोशिश हुई। कुछ मिनट रुककर फिर से कोशिश करें।",
  VALIDATION_FAILED: "कुछ जानकारी छूट गई है या सही नहीं है।",
  INTERNAL: "हमारी तरफ़ कुछ गड़बड़ हुई। कृपया फिर से कोशिश करें।",
};

type Issue = { path?: unknown; message?: unknown };
const isIssues = (d: unknown): d is Issue[] => Array.isArray(d) && d.every((i) => i && typeof i === "object");

/**
 * An error answer in Hindi. A form's check (the ZodPipe's "field: sentence")
 * is said as its own sentence, without the field's English name. A sentence
 * with no Hindi falls back to its code's meaning (a conflict keeps its English,
 * which says more than a generic line would).
 */
export function hindiError<T extends { code: string; message: string; details?: unknown }>(e: T): T {
  const issues = isIssues(e.details) ? e.details : null;
  const first = issues?.[0];
  let message = inHindi(e.message);
  if (message === null && e.code === "VALIDATION_FAILED" && typeof first?.message === "string" && e.message.endsWith(first.message))
    message = inHindi(first.message);
  message ??= BY_CODE[e.code] ?? null;
  let details = e.details;
  if (issues) details = issues.map((i) => (typeof i.message === "string" ? { ...i, message: inHindi(i.message) ?? i.message } : i));
  else if (e.details && typeof e.details === "object" && "fields" in e.details) {
    const fields = (e.details as { fields: unknown }).fields;
    if (fields && typeof fields === "object")
      details = { ...e.details, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "string" ? (inHindi(v) ?? v) : v])) };
  }
  return { ...e, message: message ?? e.message, details };
}
