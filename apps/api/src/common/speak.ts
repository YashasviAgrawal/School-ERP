import { SENTENCES, WORDS } from "./hindi";

export type Lang = "en" | "hi";

/** The language an answer is wanted in: Hindi when Accept-Language puts it first ("hi", "hi-IN", "hi;q=1, en"). */
export function langOf(header: unknown): Lang {
  const raw = Array.isArray(header) ? header[0] : header;
  const first = (typeof raw === "string" ? raw : "").split(",")[0]!.trim().toLowerCase();
  return /^hi(\b|[-_;])/.test(first) ? "hi" : "en";
}

type Pattern = { re: RegExp; hi: string; literal: number; allSaid: boolean };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A title's full stop ("St. Anthony's", "Dr. Rao", "Smt. Gupta") doesn't end a sentence. */
const TITLE = /\b(?:St|Dr|Mr|Mrs|Ms|Smt|Shri|Prof|Sr|Jr|No)\.\s/g;

/** The sentences with values in them, most specific first (the longest fixed text). */
const PATTERNS: Pattern[] = Object.entries(SENTENCES)
  .filter(([en]) => en.includes("{}"))
  .map(([en, hi]) => ({
    re: new RegExp(`^${en.split("{}").map(escape).join("(.*?)")}$`, "s"),
    hi,
    literal: en.replace(/\{\}/g, "").length,
    allSaid: !/\{\d\}/.test(hi),
  }))
  .sort((a, b) => b.literal - a.literal);

const DAYS: Record<string, string> = { Mon: "सोमवार", Tue: "मंगलवार", Wed: "बुधवार", Thu: "गुरुवार", Fri: "शुक्रवार", Sat: "शनिवार", Sun: "रविवार" };
const MONTHS: Record<string, string> = {
  Jan: "जनवरी",
  Feb: "फ़रवरी",
  Mar: "मार्च",
  Apr: "अप्रैल",
  May: "मई",
  Jun: "जून",
  Jul: "जुलाई",
  Aug: "अगस्त",
  Sep: "सितंबर",
  Sept: "सितंबर",
  Oct: "अक्टूबर",
  Nov: "नवंबर",
  Dec: "दिसंबर",
};
const SP = "[\\s\\u202f]";
const TIME = `\\d{1,2}:\\d{2}${SP}[ap]m`;
const DATE = `(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun), )?(\\d{1,2}) (${Object.keys(MONTHS).join("|")})`;

/** A date as the API writes it ("Wed, 16 Dec", "5 Dec"), in Hindi; null if it isn't one. */
function sayDate(v: string): string | null {
  const m = new RegExp(`^${DATE}$`).exec(v);
  if (!m) return null;
  return `${m[1] ? `${DAYS[m[1]]}, ` : ""}${m[2]} ${MONTHS[m[3]!]}`;
}

/**
 * Values the API writes in a fixed way, said in Hindi: dates and date ranges,
 * a time (kept as written, so a sentence that needs one can tell it apart from
 * any other text), periods, and counts of days and hours.
 */
const VALUES: [RegExp, (m: RegExpExecArray) => string | null][] = [
  [new RegExp(`^${TIME}$`), (m) => m[0]],
  [/^period (\d+)$/, (m) => `पीरियड ${m[1]}`],
  [/^period (\d+) \((.+)\)$/, (m) => `पीरियड ${m[1]} (${m[2]})`],
  [/^periods ([\d, ]+) and (\d+)$/, (m) => `पीरियड ${m[1]} और ${m[2]}`],
  // what a colleague covers: "the 6 A register", "2 registers and 1 period", "period 3, 9:30 am to 10:10 am, 6 A Mathematics"
  [/^the ([^;]+) register$/, (m) => `${m[1]} का रजिस्टर`],
  [/^(\d+) registers$/, (m) => `${m[1]} रजिस्टर`],
  [/^(\d+) periods?$/, (m) => `${m[1]} पीरियड`],
  [
    /^(the [^;]+ register|\d+ registers) and (\d+ periods?)$/,
    (m) => {
      const a = sayValue(m[1]!, 2);
      const b = sayValue(m[2]!, 2);
      return a && b ? `${a} और ${b}` : null;
    },
  ],
  [new RegExp(`^period (\\d+), (${TIME}) to (${TIME}), ([^;]+)$`), (m) => `पीरियड ${m[1]}, ${m[2]} से ${m[3]} तक, ${m[4]}`],
  // a list of those, each said
  [
    /^.+; .+$/,
    (m) => {
      const parts = m[0].split("; ").map((p) => sayValue(p, 2));
      return parts.every((p) => p !== null) ? parts.join("; ") : null;
    },
  ],
  [/^(\d+) school days?$/, (m) => `${m[1]} स्कूल दिन`],
  [/^(\d+) days?$/, (m) => `${m[1]} दिन`],
  [/^(\d+) hours?$/, (m) => `${m[1]} घंटे`],
  [
    /^(.+) to (.+)$/,
    (m) => {
      const a = sayDate(m[1]!);
      const b = sayDate(m[2]!);
      return a && b ? `${a} से ${b} तक` : null;
    },
  ],
  [
    new RegExp(`^(.+), (${TIME})$`),
    (m) => {
      const d = sayDate(m[1]!);
      return d ? `${d}, ${m[2]}` : null;
    },
  ],
  [
    /^overdue since (.+)$/,
    (m) => {
      const d = sayDate(m[1]!);
      return d ? `${d} से बकाया है` : null;
    },
  ],
  [
    /^due on (.+)$/,
    (m) => {
      const d = sayDate(m[1]!);
      return d ? `${d} तक देनी है` : null;
    },
  ],
  // a subject and its time in a list: "Mathematics at 9:30 am, English at 10:10 am"
  [
    new RegExp(`^(?:[^,]+ at ${TIME})(?:, [^,]+ at ${TIME})*$`),
    (m) =>
      m[0]
        .split(", ")
        .map((x) => x.replace(new RegExp(` at (${TIME})$`), " $1"))
        .join(", "),
  ],
];

/** A value put into a sentence, in Hindi if it is a word or phrase we know; null if not. */
function sayValue(v: string, depth: number): string | null {
  if (WORDS[v] !== undefined) return WORDS[v];
  const date = sayDate(v);
  if (date) return date;
  for (const [re, say] of VALUES) {
    const m = re.exec(v);
    const said = m ? say(m) : null;
    if (said !== null) return said;
  }
  if (SENTENCES[v] !== undefined) return SENTENCES[v];
  // a phrase with a value of its own ("Sunday is not a school day"); short patterns could match any name
  return depth < 2 ? match(v, depth + 1, 8) : null;
}

function match(text: string, depth: number, minLiteral = 0): string | null {
  for (const p of PATTERNS) {
    // a short sentence could match anyone's text; it may still be used when every value in it must be said in Hindi
    if (p.literal < minLiteral && !p.allSaid) continue;
    const m = p.re.exec(text);
    if (!m) continue;
    const values = m.slice(1);
    // a value doesn't run across sentences: "{}." isn't a whole paragraph
    if (values.some((v) => /[.?!]\s|\s·\s/.test(v.replace(TITLE, "")))) continue;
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

/**
 * An alert (an inbox item's title or body, or a push) in the language its
 * reader uses. In Hindi: the whole text if it is one of ours; otherwise each
 * sentence (and each part between " · ") on its own, with what isn't ours (a
 * teacher's note, the school's own details) kept as written.
 */
export function sayAlert(text: string, lang: Lang, minLiteral = 8): string {
  if (lang !== "hi" || !text) return text;
  const whole = inHindi(text);
  if (whole !== null) return whole;
  // pieces and the spaces or " · " between them, alternately
  const parts = text.split(/((?<=[.?!])(?<!\b(?:St|Dr|Mr|Mrs|Ms|Smt|Shri|Prof|Sr|Jr|No)\.)\s+|\s·\s)/);
  let said = false;
  for (let i = 0; i < parts.length; i += 2) {
    const hi = SENTENCES[parts[i]!] ?? match(parts[i]!, 0, minLiteral);
    if (hi === null) continue;
    parts[i] = hi;
    said = true;
  }
  return said ? parts.join("") : text;
}

/**
 * An inbox item (or push) for its reader. A school notice is the school's own
 * words, shown as written; only the app's "Urgent: " before its title is said.
 */
export function sayItem<T extends { title: string; body: string; data?: unknown }>(n: T, lang: Lang): T {
  if (lang !== "hi") return n;
  const data = n.data && typeof n.data === "object" ? (n.data as Record<string, unknown>) : {};
  if (typeof data.noticeId === "string") return n.title.startsWith("Urgent: ") ? { ...n, title: `ज़रूरी: ${n.title.slice(8)}` } : n;
  // a cover alert is the app's own words throughout ("For Farah Siddiqui: …. For Ravi Kumar: …."), so its short sentences can be said part by part
  const short = typeof data.coverDate === "string" ? 0 : 8;
  return { ...n, title: sayAlert(n.title, lang, short), body: sayAlert(n.body, lang, short) };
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
