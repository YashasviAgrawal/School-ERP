// fontkit's Indic shaper (conjuncts, the i-matra, reph) expects this global
import "regenerator-runtime/runtime";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as fontkit from "@pdf-lib/fontkit";
import { type PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb } from "pdf-lib";
import { letterheadContact, readSchoolContact, type SchoolAddress } from "@erp/contracts";
import { readBrand } from "../platform/brand";
import type { FileStore } from "./store";

/*
 * What every PDF the worker makes shares: an A4 page, the school's colours
 * and letterhead (logo, name, address, board, contact), one typeface for
 * English and Hindi, and lines that wrap. Certificates, report cards, exam
 * papers and fee receipts use it.
 */

export const A4 = { w: 595.28, h: 841.89 };
export const MARGIN = 56;
export const INK = rgb(0.09, 0.11, 0.16);
export const MUTED = rgb(0.39, 0.43, 0.5);
export const RULE = rgb(0.85, 0.87, 0.9);
export const WASH = rgb(0.96, 0.97, 0.98);

export type Letterhead = {
  name: string;
  address: string | null;
  board: string | null;
  /** "Phone 0141 2345678 · office@school.in · www.school.in" (left out of the compact letterhead) */
  contact: string | null;
  color: string | null;
  logo: { bytes: Uint8Array; type: "png" | "jpg" } | null;
};

export type Fonts = { regular: PDFFont; bold: PDFFont };

/*
 * Hind (Indian Type Foundry, SIL Open Font License, assets/fonts/OFL-Hind.txt)
 * draws Latin and Devanagari in one face, so a Hindi name, remark or question
 * prints as written, conjuncts and matras shaped, next to English. Only the
 * glyphs a document uses are embedded.
 */
const FONT_DIR = path.resolve(__dirname, "../../assets/fonts");
let faces: { regular: Uint8Array; bold: Uint8Array } | null = null;
let drawable: Set<number> | null = null;

function fontFiles() {
  return (faces ??= {
    regular: readFileSync(path.join(FONT_DIR, "Hind-Regular.ttf")),
    bold: readFileSync(path.join(FONT_DIR, "Hind-Bold.ttf")),
  });
}

/** The characters both weights can draw. */
function canDraw(cp: number) {
  if (!drawable) {
    const f = fontFiles();
    const bold = new Set(fontkit.create(f.bold).characterSet);
    drawable = new Set(fontkit.create(f.regular).characterSet.filter((c) => bold.has(c)));
  }
  return drawable.has(cp);
}

const DEVANAGARI = /\p{Script_Extensions=Devanagari}/u;
const LETTER = /[\p{L}\p{M}]/u;

/**
 * Stretches of one script: Hindi, and everything else. Spaces, digits and
 * punctuation stay with the stretch they are in.
 */
export function scriptRuns(text: string) {
  const runs: string[] = [];
  let run = "";
  let deva: boolean | null = null;
  for (const ch of text) {
    const kind = DEVANAGARI.test(ch) ? true : LETTER.test(ch) ? false : null;
    if (kind !== null && deva !== null && kind !== deva) {
      runs.push(run);
      run = "";
    }
    if (kind !== null) deva = kind;
    run += ch;
  }
  if (run) runs.push(run);
  return runs;
}

/*
 * fontkit shapes a whole string as the script of its first letter, so in
 * "Issued by विद्या मंदिर" the Hindi would lose its conjuncts and the i-matra
 * would land after its letter. Each stretch is laid out on its own instead.
 */
const shapeByScript = {
  create(bytes: Uint8Array, name?: string) {
    const font = fontkit.create(bytes, name);
    const layout = font.layout.bind(font);
    font.layout = ((text: string, ...rest: unknown[]) => {
      const runs = scriptRuns(text);
      if (runs.length < 2) return layout(text, ...(rest as []));
      const parts = runs.map((r) => layout(r, ...(rest as [])));
      return { ...parts[0]!, glyphs: parts.flatMap((p) => p.glyphs), positions: parts.flatMap((p) => p.positions) };
    }) as typeof font.layout;
    return font;
  },
};

/** The document's typeface, regular and bold. */
export async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(shapeByScript);
  const f = fontFiles();
  const [regular, bold] = await Promise.all([doc.embedFont(f.regular, { subset: true }), doc.embedFont(f.bold, { subset: true })]);
  return { regular, bold };
}

/** The school's colour, or the product's indigo. */
export function hex(color: string | null) {
  const m = /^#?([0-9a-f]{6})$/i.exec(color ?? "");
  if (!m) return rgb(0.26, 0.22, 0.79);
  const n = parseInt(m[1]!, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** A pale tint of the school's colour, for table headers. */
export function tint(color: string | null, amount = 0.9) {
  const c = hex(color);
  const mix = (v: number) => v + (1 - v) * amount;
  return rgb(mix(c.red), mix(c.green), mix(c.blue));
}

/**
 * Text as the typeface can draw it: English (with accents) and Hindi as
 * written; a letter it lacks falls back to its plain form (an accented
 * letter outside Latin-1 loses the accent), and anything else is left out
 * rather than printing as a box.
 */
export function printable(s: string) {
  let out = "";
  const text = s.normalize("NFC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ");
  for (const ch of text) {
    if (canDraw(ch.codePointAt(0)!)) out += ch;
    else for (const part of ch.normalize("NFKD")) if (!/\p{M}/u.test(part) && canDraw(part.codePointAt(0)!)) out += part;
  }
  return out.replace(/\s+/g, " ").trim();
}

const graphemes = new Intl.Segmenter("hi", { granularity: "grapheme" });

/** Lines of at most `width` points; a blank line in the text stays a paragraph break. */
export function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of printable(para).split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

/** Shorten text with an ellipsis until it fits. */
export function fit(text: string, font: PDFFont, size: number, width: number) {
  const t = printable(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  // a whole letter at a time: a Hindi syllable (क्षि) never loses half of itself
  const parts = Array.from(graphemes.segment(t), (g) => g.segment);
  while (parts.length > 1 && font.widthOfTextAtSize(`${parts.join("")}...`, size) > width) parts.pop();
  return `${parts.join("").trimEnd()}...`;
}

export function centre(page: PDFPage, text: string, font: PDFFont, size: number, y: number, color = INK) {
  const t = printable(text);
  page.drawText(t, { x: (A4.w - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
}

export function right(page: PDFPage, text: string, font: PDFFont, size: number, x: number, y: number, color = INK) {
  const t = printable(text);
  page.drawText(t, { x: x - font.widthOfTextAtSize(t, size), y, size, font, color });
}

/** The school's name, address, board, contact, colour and logo, as the letterhead needs them. */
export async function letterheadOf(
  store: FileStore,
  school: { name: string; board: string | null; address: unknown; contact?: unknown; brand: unknown },
): Promise<Letterhead> {
  const brand = readBrand(school.brand);
  let logo: Letterhead["logo"] = null;
  if (brand.logoKey && /\.(png|jpe?g)$/i.test(brand.logoKey)) {
    try {
      const chunks: Buffer[] = [];
      for await (const ch of await store.read(brand.logoKey)) chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch as string));
      logo = { bytes: Buffer.concat(chunks), type: /\.png$/i.test(brand.logoKey) ? "png" : "jpg" };
    } catch {
      logo = null;
    }
  }
  const a = (school.address ?? {}) as SchoolAddress;
  const address = [a.line1, a.city, [a.state, a.pincode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
  return { name: school.name, address, board: school.board, contact: letterheadContact(readSchoolContact(school.contact)), color: brand.color ?? null, logo };
}

/** The logo in the document, or null when it can't be read. */
export async function embedLogo(doc: PDFDocument, logo: Letterhead["logo"]): Promise<PDFImage | null> {
  if (!logo) return null;
  try {
    return logo.type === "png" ? await doc.embedPng(logo.bytes) : await doc.embedJpg(logo.bytes);
  } catch {
    return null;
  }
}

/**
 * The letterhead at the top of a page: the logo on the left, the name in the
 * school's colour, the address and board in grey, and a rule. Returns where
 * the page's content starts. `compact` makes it smaller, for exam papers.
 */
export function drawLetterhead(page: PDFPage, fonts: Fonts, school: Letterhead, logo: PDFImage | null, opts: { compact?: boolean } = {}) {
  const brand = hex(school.color);
  const { regular, bold } = fonts;
  const small = opts.compact ? 8.5 : 9.5;
  let y = A4.h - MARGIN - (opts.compact ? 0 : 6);
  if (logo) {
    const box = opts.compact ? 46 : 64;
    const s = logo.scaleToFit(box, box);
    page.drawImage(logo, { x: MARGIN, y: y - s.height + (opts.compact ? 12 : 14), width: s.width, height: s.height });
  }
  const largest = opts.compact ? 17 : 22;
  const nameSize = Math.min(largest, (A4.w - 2 * MARGIN - (logo ? 150 : 20)) / Math.max(1, bold.widthOfTextAtSize(printable(school.name), 1)));
  centre(page, school.name, bold, nameSize, y, brand);
  y -= opts.compact ? 14 : 17;
  if (school.address) {
    for (const line of wrap(school.address, regular, small, A4.w - 2 * MARGIN - 150)) {
      centre(page, line, regular, small, y, MUTED);
      y -= small + 2.5;
    }
  }
  if (school.board) {
    centre(page, `Affiliated to ${school.board}`, regular, small, y, MUTED);
    y -= small + 2.5;
  }
  if (school.contact && !opts.compact) {
    centre(page, fit(school.contact, regular, small, A4.w - 2 * MARGIN - 150), regular, small, y, MUTED);
    y -= small + 2.5;
  }
  y -= opts.compact ? 6 : 10;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 1.2, color: brand });
  return y;
}

/** "Page 1 of 3" at the foot of every page, with a line of small print. */
export function footers(pages: PDFPage[], font: PDFFont, note: string) {
  pages.forEach((p, i) => {
    p.drawText(fit(note, font, 7.5, A4.w - 2 * MARGIN - 80), { x: MARGIN, y: 30, size: 7.5, font, color: MUTED });
    right(p, `Page ${i + 1} of ${pages.length}`, font, 7.5, A4.w - MARGIN, 30, MUTED);
  });
}
