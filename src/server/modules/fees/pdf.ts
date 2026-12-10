import { degrees, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import type { Tx } from "@/server/db/client";
import { readStoredFile } from "@/server/core/files";
import { getSetting } from "@/server/core/settings";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { MODE_LABEL, rupees, rupeesInWords } from "./common";
import { receiptDetail, type ReceiptDetail } from "./collect";

/** The standard PDF fonts only know Latin-1 (no ₹ sign): amounts are written "Rs. 12,500". */
function safe(text: string | null | undefined) {
  return (text ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function hex(color: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(color);
  const n = m ? parseInt(m[1], 16) : 0x4f46e5;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const INK = rgb(0.11, 0.12, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.86, 0.87, 0.9);
const SOFT = rgb(0.96, 0.965, 0.975);
const RED = rgb(0.8, 0.15, 0.15);
const rs = (n: number) => rupees(n, "Rs. ");

class Pen {
  constructor(
    public page: PDFPage,
    public font: PDFFont,
    public bold: PDFFont,
  ) {}
  text(s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: RGB; width?: number; align?: "left" | "right" | "center" } = {}) {
    const f = o.bold ? this.bold : this.font;
    const size = o.size ?? 9;
    let t = safe(s);
    if (o.width && f.widthOfTextAtSize(t, size) > o.width) {
      while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > o.width) t = t.slice(0, -1);
      t += "...";
    }
    const w = f.widthOfTextAtSize(t, size);
    const dx = o.align === "right" && o.width ? o.width - w : o.align === "center" && o.width ? (o.width - w) / 2 : 0;
    this.page.drawText(t, { x: x + dx, y, size, font: f, color: o.color ?? INK });
  }
  rect(x: number, y: number, w: number, h: number, color: RGB) {
    this.page.drawRectangle({ x, y, width: w, height: h, color });
  }
  line(x1: number, y1: number, x2: number, y2: number, color = LINE, thickness = 0.6) {
    this.page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color, thickness });
  }
}

async function logo(doc: PDFDocument, key: string | null): Promise<PDFImage | null> {
  if (!key) return null;
  try {
    const bytes = await readStoredFile(key);
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return await doc.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await doc.embedJpg(bytes);
  } catch {
    // a missing logo shouldn't stop the receipt
  }
  return null;
}

/** One A5 receipt: school, student, what was paid for, the amount in words, and how it was paid. */
export async function renderReceipt(r: ReceiptDetail, logoKey: string | null, tz?: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Receipt ${r.receiptNo}`);
  doc.setAuthor(r.school.name);
  doc.setCreator("VPS School ERP");
  const page = doc.addPage([419.53, 595.28]); // A5 portrait
  const pen = new Pen(page, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const brand = hex(r.school.brandColor);
  const L = 28;
  const R = page.getWidth() - 28;
  const W = R - L;
  const top = page.getHeight();

  pen.rect(0, top - 78, page.getWidth(), 78, brand);
  const img = await logo(doc, logoKey);
  let tx = L;
  if (img) {
    const s = img.scaleToFit(44, 44);
    page.drawImage(img, { x: L, y: top - 39 - s.height / 2, width: s.width, height: s.height });
    tx = L + s.width + 10;
  }
  const white = rgb(1, 1, 1);
  pen.text(r.school.name, tx, top - 32, { size: 14, bold: true, color: white, width: R - tx });
  pen.text([r.school.addressLine, r.school.city, r.school.state, r.school.pincode].filter(Boolean).join(", "), tx, top - 46, { size: 7.5, color: white, width: R - tx });
  pen.text([r.school.phone, r.school.email].filter(Boolean).join("  ·  "), tx, top - 57, { size: 7.5, color: white, width: R - tx });

  let y = top - 104;
  pen.text("Fee Receipt", L, y, { size: 14, bold: true });
  pen.text(r.receiptNo, L, y, { size: 10, bold: true, width: W, align: "right" });
  y -= 14;
  pen.text(`Session ${r.session}`, L, y, { size: 8.5, color: MUTED });
  pen.text(`Date ${fmtDate(r.paidOn, "medium")}`, L, y, { size: 8.5, color: MUTED, width: W, align: "right" });

  y -= 16;
  pen.rect(L, y - 44, W, 44, SOFT);
  const facts: [string, string][] = [
    ["Student", r.student.name],
    ["Admission no.", r.student.admissionNo],
    ["Class", r.student.classLabel ?? "-"],
    ["Paid by", r.source === "online" ? "Online payment" : MODE_LABEL[r.mode]],
  ];
  facts.forEach(([k, v], i) => {
    const x = L + 10 + (i % 2) * (W / 2);
    const yy = y - 15 - Math.floor(i / 2) * 16;
    pen.text(k, x, yy, { size: 7.5, color: MUTED });
    pen.text(v, x + 62, yy, { size: 9, bold: k === "Student", width: W / 2 - 76 });
  });
  y -= 62;

  // what was paid for
  const colAmt = 90;
  pen.rect(L, y - 18, W, 18, brand);
  pen.text("Particulars", L + 8, y - 12.5, { size: 8.5, bold: true, color: white });
  pen.text("Amount", R - colAmt, y - 12.5, { size: 8.5, bold: true, color: white, width: colAmt - 8, align: "right" });
  y -= 18;
  for (const l of r.lines) {
    if (y < 150) break;
    y -= 17;
    pen.text(`${l.instalment} · ${l.head}`, L + 8, y + 5, { size: 9, width: W - colAmt - 16 });
    pen.text(rs(l.amount), R - colAmt, y + 5, { size: 9, width: colAmt - 8, align: "right" });
    pen.line(L, y, R, y);
  }
  y -= 20;
  pen.text("Total received", L + 8, y + 5, { size: 10, bold: true });
  pen.text(rs(r.amount), R - colAmt, y + 5, { size: 11, bold: true, width: colAmt - 8, align: "right" });
  pen.line(L, y, R, y, INK, 1);
  y -= 16;
  pen.text(rupeesInWords(r.amount), L + 8, y, { size: 8.5, color: MUTED, width: W - 16 });

  y -= 22;
  const how: [string, string][] = [
    ["Mode", MODE_LABEL[r.mode]],
    ...(r.reference ? ([[r.mode === "cheque" ? "Cheque no." : r.source === "online" ? "Payment ID" : "Reference", r.reference]] as [string, string][]) : []),
    ["Received by", r.source === "online" ? "Online (paid by parent)" : r.collectedByName],
    ...(r.note ? ([["Note", r.note]] as [string, string][]) : []),
  ];
  for (const [k, v] of how) {
    pen.text(k, L + 8, y, { size: 8, color: MUTED });
    pen.text(v, L + 80, y, { size: 8.5, width: W - 90 });
    y -= 13;
  }

  if (r.status === "cancelled") {
    y -= 6;
    pen.text(`Cancelled${r.cancelledAt ? ` on ${fmtDate(r.cancelledAt, "medium")}` : ""}${r.cancelledByName ? ` by ${r.cancelledByName}` : ""}: ${r.cancelReason ?? ""}`, L + 8, y, { size: 8.5, bold: true, color: RED, width: W - 16 });
    page.drawText("CANCELLED", { x: 70, y: 190, size: 58, font: pen.bold, color: RED, opacity: 0.18, rotate: degrees(28) });
  }

  pen.line(L, 54, R, 54);
  pen.text("This is a computer-generated receipt and needs no signature.", L, 40, { size: 7.5, color: MUTED });
  pen.text(`Printed ${fmtDateTime(new Date(), tz)}`, L, 40, { size: 7.5, color: MUTED, width: W, align: "right" });
  return doc.save();
}

/** The receipt PDF; the caller checks who may see it. */
export async function receiptPdf(tx: Tx, schoolId: string, paymentId: string, tz?: string) {
  const r = await receiptDetail(tx, schoolId, paymentId);
  const logoKey = (await getSetting(tx, schoolId, "branding.logoKey")) || null;
  const bytes = await renderReceipt(r, logoKey, tz);
  return { bytes, receipt: r, filename: `receipt-${r.receiptNo.replace(/[^A-Za-z0-9]+/g, "-")}.pdf` };
}

export function pdfResponse(bytes: Uint8Array, filename: string) {
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${filename}"`, "cache-control": "private, no-store" },
  });
}
