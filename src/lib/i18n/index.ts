import { DEFAULT_TZ, fmtDate, fmtDateTime, fmtMonth, fmtRelative, fmtTime, greeting } from "@/lib/dates";
import { en, type Dict } from "./en";
import { hi } from "./hi";

export type Lang = "en" | "hi";
export const LANGS: Lang[] = ["en", "hi"];
export const isLang = (v: unknown): v is Lang => v === "en" || v === "hi";

type DateStyle = Parameters<typeof fmtDate>[1];

/** The words of one language, plus dates and times written the same way. */
export type T = Dict & {
  lang: Lang;
  date: (iso: string | Date, style?: DateStyle) => string;
  time: (iso: string | Date, tz?: string) => string;
  dateTime: (iso: string | Date, tz?: string) => string;
  relative: (iso: string | Date) => string;
  month: (month: string) => string;
  greeting: (tz?: string) => string;
};

function build(lang: Lang, dict: Dict): T {
  return {
    ...dict,
    lang,
    date: (iso, style) => fmtDate(iso, style, lang),
    time: (iso, tz = DEFAULT_TZ) => fmtTime(iso, tz, lang),
    dateTime: (iso, tz = DEFAULT_TZ) => fmtDateTime(iso, tz, lang),
    relative: (iso) => fmtRelative(iso, lang),
    month: (m) => fmtMonth(m, lang),
    greeting: (tz = DEFAULT_TZ) => greeting(tz, lang),
  };
}

const T_EN = build("en", en);
const T_HI = build("hi", hi);

/** One shared object per language; safe to call anywhere, server or client. */
export function translator(lang: string | null | undefined): T {
  return lang === "hi" ? T_HI : T_EN;
}

/** A request type's name or description in the reader's language, when the school kept the default wording. */
export const typeText = (t: T, text: string) => t.requests.defaults[text] ?? text;

/** English, for screens that are English-only (the admin panel) and for shared components' default. */
export const EN = T_EN;
