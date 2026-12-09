import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Readable text colour (near-white or near-black) for a hex background. */
export function readableOn(hex: string) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "#ffffff";
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? "#111827" : "#ffffff";
}

/**
 * CSS variables that re-theme a subtree with a school's brand colour. The
 * colours made from --brand on :root (primary, ring) are set again here: a
 * custom property is worked out where it is declared, so they would otherwise
 * keep the default colour.
 */
export function brandStyle(hex?: string | null): React.CSSProperties | undefined {
  if (!hex || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return undefined;
  const fg = readableOn(hex);
  return {
    ["--brand" as string]: hex,
    ["--brand-foreground" as string]: fg,
    ["--primary" as string]: hex,
    ["--primary-foreground" as string]: fg,
    ["--ring" as string]: hex,
  } as React.CSSProperties;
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
