import { en, hi, type Key } from "./strings";

export type Locale = "en" | "hi";
export type Vars = Record<string, string | number>;

const TABLES: Record<Locale, Record<Key, string>> = { en, hi };

/** A line in the given language with its {placeholders} filled in (English if a line is missing). */
export function translate(l: Locale, key: Key, vars?: Vars) {
  const s = TABLES[l][key] ?? en[key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : s;
}
