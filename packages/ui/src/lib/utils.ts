import type * as React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { readableOn } from "../tokens";

export { readableOn };

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/**
 * CSS variables that re-theme a subtree with a school's brand colour: its
 * sign-in page, and previews of its colour. The colours made from --brand on
 * :root (primary, ring) are set again here: a custom property is worked out
 * where it is declared, so they would otherwise keep the default colour.
 * Green text ("ink") follows too: the colour itself when it is dark enough to
 * read on white, a darker shade of it when it is not.
 */
export function brandStyle(hex?: string | null): React.CSSProperties | undefined {
  if (!hex || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return undefined;
  const fg = readableOn(hex);
  const ink = fg === "#ffffff" ? hex : `color-mix(in oklch, ${hex} 55%, black)`;
  return {
    ["--brand" as string]: hex,
    ["--brand-foreground" as string]: fg,
    ["--primary" as string]: hex,
    ["--primary-foreground" as string]: fg,
    ["--primary-ink" as string]: ink,
    ["--ring" as string]: ink,
  } as React.CSSProperties;
}

/** Only the school's own colour (--brand), for its mark, without re-theming the panel around it. */
export function schoolColorStyle(hex?: string | null): React.CSSProperties | undefined {
  if (!hex || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return undefined;
  return { ["--brand" as string]: hex, ["--brand-foreground" as string]: readableOn(hex) } as React.CSSProperties;
}

/**
 * The same colours for the whole page, as a style sheet: dialogs and sheets
 * are drawn at the end of <body>, outside the themed subtree. The colour is a
 * checked hex value, so nothing else can get into the sheet.
 */
export function brandRootCss(hex?: string | null) {
  const vars = brandStyle(hex) as Record<string, string> | undefined;
  return vars ? `:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}` : null;
}

export function pluralize(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function percent(part: number, total: number) {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

const HONORIFICS = new Set(["dr", "dr.", "mr", "mr.", "mrs", "mrs.", "ms", "ms.", "prof", "prof.", "shri", "smt", "smt."]);
/** "Dr. Meera Kapoor" → "Meera" */
export function firstName(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/);
  return parts.find((p) => !HONORIFICS.has(p.toLowerCase())) ?? parts[0] ?? "";
}

/** 9876543210 → "98765 43210", the way numbers are read out in India. */
export function prettyMobile(mobile: string): string;
export function prettyMobile(mobile: string | null | undefined): string | null;
export function prettyMobile(mobile: string | null | undefined) {
  return mobile ? mobile.replace(/^(\d{5})(\d{5})$/, "$1 $2") : null;
}

/** A well-formed UUID (route params are checked before they reach a uuid column). */
export function isUuid(v: string | null | undefined): v is string {
  return !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
