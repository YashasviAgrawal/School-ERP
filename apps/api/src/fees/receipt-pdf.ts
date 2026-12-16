import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { PAYMENT_MODE_LABEL, type PaymentMode, longDate, rupees, rupeesInWords } from "@erp/contracts";
import { A4, INK, MARGIN, MUTED, RULE, WASH, drawLetterhead, embedLogo, fit, footers, hex, type Letterhead, printable, right, tint } from "../files/pdf-kit";

/*
 * A fee receipt as the worker makes it: the school's letterhead, the receipt
 * number and date, whose fees, a line for each fee paid (late fines on their
 * own line), the total in figures and words, how it was paid and who took it.
 * A cancelled receipt keeps its number and is stamped CANCELLED with the
 * reason. The standard PDF fonts have no rupee sign, so amounts read "Rs.".
 */

export type ReceiptData = {
  school: Letterhead;
  number: string;
  paidOn: string;
  session: string;
  student: { name: string; admissionNo: string; section: string | null; parent: string | null };
  lines: { instalment: string; head: string; amount: number }[];
  amount: number;
  mode: PaymentMode;
  reference: string | null;
  source: "counter" | "online";
  collectedByName: string;
  note: string | null;
  cancelled: { on: string; reason: string; byName: string | null } | null;
};

const rs = (n: number) => rupees(n).replace("₹", "Rs. ");

export async function receiptPdf(d: ReceiptData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Fee receipt ${d.number}`);
  doc.setAuthor(printable(d.school.name));
  doc.setCreator("School ERP");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fonts = { regular, bold };
  const page = doc.addPage([A4.w, A4.h]);
  const logo = await embedLogo(doc, d.school.logo);
  const brand = hex(d.school.color);
  const width = A4.w - 2 * MARGIN;
  let y = drawLetterhead(page, fonts, d.school, logo) - 30;

  // title and number
  page.drawText("FEE RECEIPT", { x: MARGIN, y, size: 15, font: bold, color: brand });
  right(page, `Receipt no. ${d.number}`, bold, 11, A4.w - MARGIN, y + 2);
  y -= 16;
  right(page, `Date: ${longDate(d.paidOn)}`, regular, 9.5, A4.w - MARGIN, y, MUTED);
  page.drawText(`Academic year ${d.session}`, { x: MARGIN, y, size: 9.5, font: regular, color: MUTED });
  y -= 24;

  // who it is for
  const box = 62;
  page.drawRectangle({ x: MARGIN, y: y - box, width, height: box, color: WASH, borderColor: RULE, borderWidth: 0.8 });
  const field = (label: string, value: string, x: number, yy: number, w: number) => {
    page.drawText(label, { x, y: yy, size: 8, font: regular, color: MUTED });
    page.drawText(fit(value, bold, 10.5, w), { x, y: yy - 13, size: 10.5, font: bold, color: INK });
  };
  const col = width / 2;
  field("Received from (student)", d.student.name, MARGIN + 12, y - 14, col - 24);
  field("Admission no.", d.student.admissionNo, MARGIN + col, y - 14, col / 2 - 12);
  field("Class", d.student.section ?? "-", MARGIN + col + col / 2, y - 14, col / 2 - 12);
  if (d.student.parent)
    page.drawText(fit(`Parent: ${d.student.parent}`, regular, 9, col - 24), { x: MARGIN + 12, y: y - box + 10, size: 9, font: regular, color: MUTED });
  y -= box + 22;

  // the lines
  const amountX = A4.w - MARGIN - 10;
  page.drawRectangle({ x: MARGIN, y: y - 6, width, height: 22, color: tint(d.school.color, 0.88) });
  page.drawText("Instalment", { x: MARGIN + 10, y, size: 9, font: bold, color: INK });
  page.drawText("Fee", { x: MARGIN + 170, y, size: 9, font: bold, color: INK });
  right(page, "Amount", bold, 9, amountX, y);
  y -= 24;
  for (const l of d.lines) {
    page.drawText(fit(l.instalment, regular, 10, 150), { x: MARGIN + 10, y, size: 10, font: regular, color: INK });
    page.drawText(fit(l.head, regular, 10, 220), { x: MARGIN + 170, y, size: 10, font: regular, color: INK });
    right(page, rs(l.amount), regular, 10, amountX, y);
    y -= 8;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 0.5, color: RULE });
    y -= 14;
  }
  page.drawText("Total received", { x: MARGIN + 170, y, size: 11, font: bold, color: INK });
  right(page, rs(d.amount), bold, 12, amountX, y);
  y -= 18;
  page.drawText(fit(rupeesInWords(d.amount), regular, 9.5, width - 20), { x: MARGIN + 10, y, size: 9.5, font: regular, color: MUTED });
  y -= 30;

  // how and by whom
  const how = `${PAYMENT_MODE_LABEL[d.mode]}${d.reference ? ` (${d.mode === "cheque" ? "cheque no. " : "ref. "}${d.reference})` : ""}`;
  field("Paid by", d.source === "online" ? `Online in the school app${d.reference ? ` (${d.reference})` : ""}` : how, MARGIN, y, col - 12);
  field(d.source === "online" ? "Paid by (parent)" : "Received by", d.collectedByName, MARGIN + col, y, col - 12);
  y -= 36;
  if (d.note) {
    page.drawText(fit(`Note: ${d.note.replace(/₹/g, "Rs. ")}`, regular, 9.5, width), { x: MARGIN, y, size: 9.5, font: regular, color: MUTED });
    y -= 20;
  }

  if (d.cancelled) {
    const red = rgb(0.8, 0.12, 0.12);
    page.drawText("CANCELLED", { x: A4.w / 2 - 150, y: A4.h / 2 - 40, size: 64, font: bold, color: red, opacity: 0.18, rotate: degrees(28) });
    page.drawRectangle({ x: MARGIN, y: y - 34, width, height: 40, color: rgb(1, 0.95, 0.95), borderColor: red, borderWidth: 0.8 });
    page.drawText(`Cancelled on ${longDate(d.cancelled.on)}${d.cancelled.byName ? ` by ${d.cancelled.byName}` : ""}`, {
      x: MARGIN + 10,
      y: y - 12,
      size: 10,
      font: bold,
      color: red,
    });
    page.drawText(fit(`Reason: ${d.cancelled.reason}`, regular, 9.5, width - 20), { x: MARGIN + 10, y: y - 27, size: 9.5, font: regular, color: INK });
  } else {
    // signs just below the receipt, so a half-page print keeps it
    const sy = Math.max(96, y - 30);
    page.drawText("Authorised signatory", { x: A4.w - MARGIN - 110, y: sy, size: 8.5, font: regular, color: MUTED });
    page.drawLine({ start: { x: A4.w - MARGIN - 130, y: sy + 12 }, end: { x: A4.w - MARGIN, y: sy + 12 }, thickness: 0.6, color: RULE });
  }
  footers([page], regular, `A computer-made receipt from ${d.school.name}. Keep it for your records.`);
  return doc.save();
}
