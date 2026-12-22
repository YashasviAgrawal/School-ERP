import { type PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb } from "pdf-lib";
import { letterheadContact, readSchoolContact, type SchoolAddress } from "@erp/contracts";
import { readBrand } from "../platform/brand";
import type { FileStore } from "./store";

/*
 * What every PDF the worker makes shares: an A4 page, the school's colours
 * and letterhead (logo, name, address, board, contact), text that fits the standard
 * fonts, and lines that wrap. Certificates, report cards and exam papers use it.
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

/** The standard PDF fonts cover Western European text only; anything else is left out rather than breaking the PDF. */
export function printable(s: string) {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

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
  let t = printable(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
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
