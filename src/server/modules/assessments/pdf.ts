import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { readStoredFile } from "@/server/core/files";
import { fmtDate } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import type { ReportCard } from "./results";

/**
 * Doc: "Report cards come from a per-school template matching its board's format,
 * downloadable as PDF." One A4 page; the template decides the title and columns.
 */
const TEMPLATES = {
  cbse: { title: "Report Card", sub: "Scholastic areas", perExam: ["Marks", "Grade"], final: ["Overall %", "Grade"] },
  icse: { title: "Progress Report", sub: "Marks and percentage", perExam: ["Marks"], final: ["Overall %"] },
  state: { title: "Marks Statement", sub: "Marks obtained", perExam: ["Marks"], final: ["Result"] },
  simple: { title: "Report Card", sub: "Percentage and grade", perExam: ["%"], final: ["Overall %", "Grade"] },
} as const;

/** The standard PDF fonts only know Latin-1; anything else is swapped for a close match. */
function safe(text: string | null | undefined) {
  return (text ?? "")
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

class Writer {
  y: number;
  constructor(
    public page: PDFPage,
    public font: PDFFont,
    public bold: PDFFont,
  ) {
    this.y = page.getHeight();
  }
  text(s: string, x: number, y: number, opts: { size?: number; bold?: boolean; color?: RGB; width?: number; align?: "left" | "center" | "right" } = {}) {
    const f = opts.bold ? this.bold : this.font;
    const size = opts.size ?? 9;
    let t = safe(s);
    if (opts.width && f.widthOfTextAtSize(t, size) > opts.width) {
      while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > opts.width) t = t.slice(0, -1);
      t += "...";
    }
    const w = f.widthOfTextAtSize(t, size);
    const dx = opts.align === "center" && opts.width ? (opts.width - w) / 2 : opts.align === "right" && opts.width ? opts.width - w : 0;
    this.page.drawText(t, { x: x + dx, y, size, font: f, color: opts.color ?? INK });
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
    // a missing or unreadable logo shouldn't stop the report card
  }
  return null;
}

export async function renderReportCard(card: ReportCard, opts: { generatedAt?: Date } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${card.student.name} - ${card.asOf} report card`);
  doc.setAuthor(card.school.name);
  doc.setCreator("VPS School ERP");
  const page = doc.addPage([595.28, 841.89]); // A4
  const w = new Writer(page, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const brand = hex(card.school.brandColor);
  const L = 40;
  const R = page.getWidth() - 40;
  const W = R - L;
  const t = TEMPLATES[card.template] ?? TEMPLATES.cbse;

  // header band
  const top = page.getHeight();
  w.rect(0, top - 96, page.getWidth(), 96, brand);
  const img = await logo(doc, card.school.logoKey);
  let tx = L;
  if (img) {
    const s = img.scaleToFit(56, 56);
    page.drawImage(img, { x: L, y: top - 48 - s.height / 2, width: s.width, height: s.height });
    tx = L + s.width + 14;
  }
  w.text(card.school.name, tx, top - 42, { size: 17, bold: true, color: rgb(1, 1, 1), width: R - tx });
  w.text(card.school.address || card.school.board, tx, top - 58, { size: 8.5, color: rgb(1, 1, 1), width: R - tx });
  w.text([card.school.phone, card.school.email].filter(Boolean).join("  ·  "), tx, top - 71, { size: 8.5, color: rgb(1, 1, 1), width: R - tx });

  // title
  let y = top - 128;
  w.text(t.title, L, y, { size: 15, bold: true });
  w.text(`Session ${card.session}  ·  ${card.asOf}${card.cumulative ? " (cumulative)" : ""}  ·  ${t.sub}`, L, y - 15, { size: 9, color: MUTED });
  w.text(card.school.board, L, y, { size: 9, color: MUTED, width: W, align: "right" });

  // student block
  y -= 36;
  w.rect(L, y - 62, W, 62, SOFT);
  const facts: [string, string][] = [
    ["Student", card.student.name],
    ["Class", `${card.student.classLabel}${card.student.rollNumber ? `  ·  Roll no. ${card.student.rollNumber}` : ""}`],
    ["Admission no.", card.student.admissionNo],
    ["Date of birth", card.student.dateOfBirth ? fmtDate(card.student.dateOfBirth, "medium") : "-"],
    ["Father", card.student.father ?? "-"],
    ["Mother", card.student.mother ?? "-"],
  ];
  facts.forEach(([k, v], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = L + 12 + col * (W / 2);
    const yy = y - 16 - row * 17;
    w.text(k, x, yy, { size: 8, color: MUTED });
    w.text(v, x + 72, yy, { size: 9.5, bold: k === "Student", width: W / 2 - 90 });
  });
  y -= 84;

  // marks table
  const showFinal = card.cumulative || card.template === "state";
  const finalCols = showFinal ? t.final : [];
  const headers = [...card.exams.flatMap(() => t.perExam), ...finalCols];
  const subjectW = 140;
  const colW = (W - subjectW) / Math.max(headers.length, 1);
  const rowH = 18;

  // group header
  w.rect(L, y - rowH, W, rowH, brand);
  w.text("Subject", L + 8, y - 12.5, { size: 8.5, bold: true, color: rgb(1, 1, 1) });
  let x = L + subjectW;
  for (const e of card.exams) {
    const span = colW * t.perExam.length;
    w.text(`${e.name}${card.cumulative ? ` (${e.weight}%)` : ""}`, x, y - 12.5, { size: 8.5, bold: true, color: rgb(1, 1, 1), width: span, align: "center" });
    x += span;
  }
  if (finalCols.length) w.text(card.cumulative ? "Final" : "", x, y - 12.5, { size: 8.5, bold: true, color: rgb(1, 1, 1), width: colW * finalCols.length, align: "center" });
  y -= rowH;
  // column header
  w.rect(L, y - rowH, W, rowH, SOFT);
  headers.forEach((h, i) => w.text(h, L + subjectW + i * colW, y - 12.5, { size: 8, bold: true, color: MUTED, width: colW, align: "center" }));
  y -= rowH;

  const cell = (c: ReportCard["rows"][number]["cells"][number], col: string) => {
    if (!c) return "-";
    if (col === "Marks") return c.flag ?? `${fmtMarks(c.value)}/${fmtMarks(c.max)}`;
    if (col === "Grade") return c.flag ?? c.grade ?? "-";
    if (col === "%") return c.flag ?? (c.pct != null ? `${c.pct}` : "-");
    return "-";
  };
  for (const [i, r] of card.rows.entries()) {
    if (i % 2 === 1) w.rect(L, y - rowH, W, rowH, rgb(0.985, 0.985, 0.99));
    w.text(r.subject, L + 8, y - 12.5, { size: 9, width: subjectW - 12 });
    let k = 0;
    card.exams.forEach((_, ei) => {
      for (const col of t.perExam) {
        const c = r.cells[ei];
        const failed = c && !c.passed;
        w.text(cell(c, col), L + subjectW + k * colW, y - 12.5, { size: 9, width: colW, align: "center", color: failed ? rgb(0.75, 0.15, 0.15) : INK });
        k++;
      }
    });
    for (const col of finalCols) {
      const v = col === "Grade" ? (r.grade ?? "-") : col === "Result" ? (r.final == null ? "-" : r.passed ? "Pass" : "Needs work") : r.final != null ? `${r.final}` : "-";
      w.text(v, L + subjectW + k * colW, y - 12.5, { size: 9, bold: true, width: colW, align: "center", color: col === "Result" && !r.passed ? rgb(0.75, 0.15, 0.15) : INK });
      k++;
    }
    w.line(L, y - rowH, R, y - rowH);
    y -= rowH;
  }
  // totals row
  w.rect(L, y - rowH, W, rowH, SOFT);
  w.text("Total", L + 8, y - 12.5, { size: 9, bold: true });
  let k = 0;
  card.totals.forEach((tot) => {
    for (const col of t.perExam) {
      const v = col === "Marks" ? `${fmtMarks(tot.got)}/${fmtMarks(tot.max)}` : col === "Grade" ? (tot.grade ?? "-") : tot.pct != null ? `${tot.pct}` : "-";
      w.text(v, L + subjectW + k * colW, y - 12.5, { size: 9, bold: true, width: colW, align: "center" });
      k++;
    }
  });
  for (const col of finalCols) {
    const v = col === "Grade" ? (card.final.grade?.grade ?? "-") : col === "Result" ? (card.result ? (card.result.passed ? "Pass" : "Needs work") : "-") : card.final.pct != null ? `${card.final.pct}` : "-";
    w.text(v, L + subjectW + k * colW, y - 12.5, { size: 9, bold: true, width: colW, align: "center" });
    k++;
  }
  y -= rowH + 22;

  // summary
  const pct = card.final.pct;
  const summary: [string, string][] = [
    ["Overall", pct != null ? `${pct}%${card.final.grade ? `  ·  Grade ${card.final.grade.grade}${card.final.grade.remark ? ` (${card.final.grade.remark})` : ""}` : ""}` : "-"],
    ["Result", card.result ? (card.result.passed ? "Passed in all subjects" : `Needs improvement in ${card.result.weak.join(", ")}`) : "-"],
    ["Attendance", card.attendance && card.attendance.days ? `${card.attendance.present} of ${card.attendance.days} days${card.attendance.percent != null ? ` (${card.attendance.percent}%)` : ""}` : "Not recorded"],
  ];
  for (const [kk, v] of summary) {
    w.text(kk, L, y, { size: 8.5, color: MUTED });
    w.text(v, L + 72, y, { size: 10, bold: kk === "Overall", width: W - 72 });
    y -= 16;
  }

  // grade key
  y -= 12;
  w.text(`Grading scale: ${card.scale.name}`, L, y, { size: 8.5, bold: true, color: MUTED });
  y -= 14;
  const bands = card.scale.bands;
  const keyW = W / Math.min(bands.length, 8);
  bands.slice(0, 8).forEach((b, i) => {
    const hi = i === 0 ? 100 : Math.max(bands[i - 1].min - 1, b.min);
    w.rect(L + i * keyW + 1, y - 26, keyW - 2, 30, SOFT);
    w.text(b.grade, L + i * keyW, y - 8, { size: 9, bold: true, width: keyW, align: "center" });
    w.text(`${b.min}-${hi}%`, L + i * keyW, y - 20, { size: 7, color: MUTED, width: keyW, align: "center" });
  });

  // signatures
  const sigY = 92;
  const sigs = [card.classTeacher ? `Class teacher (${card.classTeacher})` : "Class teacher", "Principal", "Parent"];
  sigs.forEach((s, i) => {
    const sx = L + i * (W / 3);
    w.line(sx + 10, sigY, sx + W / 3 - 20, sigY, MUTED, 0.5);
    w.text(s, sx + 10, sigY - 12, { size: 8, color: MUTED, width: W / 3 - 30 });
  });
  w.line(L, 48, R, 48);
  w.text(`Generated on ${fmtDate((opts.generatedAt ?? new Date()).toISOString().slice(0, 10), "medium")} from published marks.`, L, 36, { size: 7.5, color: MUTED });
  w.text(card.school.name, L, 36, { size: 7.5, color: MUTED, width: W, align: "right" });
  return doc.save();
}
