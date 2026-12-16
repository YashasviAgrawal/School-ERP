import { type PDFFont, type PDFImage, type PDFPage, PDFDocument, StandardFonts } from "pdf-lib";
import { type PaperLayoutSection, QUESTION_TYPE_LABEL, choiceLetter, fmtMarks } from "@erp/contracts";
import {
  A4,
  INK,
  MARGIN,
  MUTED,
  RULE,
  centre,
  drawLetterhead,
  embedLogo,
  fit,
  footers,
  hex,
  type Letterhead,
  printable,
  right,
  tint,
  wrap,
} from "../files/pdf-kit";

/*
 * A question paper drawn from the bank, or its answer key, as a printable
 * A4 PDF: the school's letterhead, the paper's title, class, subject, time
 * and marks, the general instructions, then each section's questions
 * numbered through, with marks on the right and choices in two columns
 * when they're short. The answer key repeats each question with its answer.
 */

export type PaperPdfInput = {
  school: Letterhead;
  title: string;
  className: string;
  subject: string;
  minutes: number;
  totalMarks: number;
  instructions: string | null;
  sections: PaperLayoutSection[];
  /** the answer key, for teachers */
  key: boolean;
  /** a short code printed on both, to match a key to its paper */
  code: string;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 hours", "1 hour 30 minutes", "45 minutes" */
export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? plural(h, "hour") : null, m ? plural(m, "minute") : null].filter(Boolean).join(" ");
}

/** The instructions every paper starts with, then the school's own. */
export function generalInstructions(sections: PaperLayoutSection[], own: string | null) {
  const total = sections.reduce((a, s) => a + s.questions.length, 0);
  const out = [`This question paper has ${plural(total, "question")} in ${plural(sections.length, "section")}. All questions are compulsory.`];
  let n = 1;
  for (const s of sections) {
    const count = s.questions.length;
    const kind = QUESTION_TYPE_LABEL[s.type].toLowerCase();
    out.push(`${s.title} has ${plural(count, `${kind} question`)} (Q${n}${count > 1 ? `-${n + count - 1}` : ""}) of ${plural(s.marks, "mark")} each.`);
    n += count;
  }
  for (const line of (own ?? "").split("\n")) if (line.trim()) out.push(line.trim());
  return out;
}

export async function paperPdf(d: PaperPdfInput) {
  const doc = await PDFDocument.create();
  doc.setTitle(printable(`${d.title} - ${d.className} ${d.subject}${d.key ? " - answer key" : ""}`));
  doc.setAuthor(printable(d.school.name));
  doc.setSubject(printable(`${d.className} ${d.subject}`));
  doc.setCreator("School ERP");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const brand = hex(d.school.color);
  const logo: PDFImage | null = await embedLogo(doc, d.school.logo);
  const width = A4.w - 2 * MARGIN;
  const bottom = 56;
  const pages: PDFPage[] = [];

  let page = doc.addPage([A4.w, A4.h]);
  pages.push(page);
  let y = drawLetterhead(page, { regular, bold }, d.school, logo, { compact: true });

  const newPage = () => {
    page = doc.addPage([A4.w, A4.h]);
    pages.push(page);
    y = A4.h - 40;
    page.drawText(fit(`${d.title} · ${d.className} ${d.subject}${d.key ? " · Answer key" : ""}`, regular, 8, width - 80), {
      x: MARGIN,
      y,
      size: 8,
      font: regular,
      color: MUTED,
    });
    right(page, d.code, regular, 8, A4.w - MARGIN, y, MUTED);
    y -= 8;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 0.4, color: RULE });
    y -= 22;
  };
  const room = (h: number) => {
    if (y - h < bottom) newPage();
  };

  // heading
  y -= 24;
  centre(page, d.title, bold, 14, y, INK);
  y -= 16;
  centre(page, `${d.className} · ${d.subject}`, regular, 11, y, INK);
  y -= 22;
  page.drawText(`Time: ${duration(d.minutes)}`, { x: MARGIN, y, size: 10, font: bold, color: INK });
  right(page, `Maximum marks: ${fmtMarks(d.totalMarks)}`, bold, 10, A4.w - MARGIN, y, INK);
  y -= 8;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 0.6, color: RULE });

  if (d.key) {
    y -= 26;
    page.drawRectangle({ x: MARGIN, y: y - 7, width, height: 22, color: tint(d.school.color, 0.86) });
    centre(page, "ANSWER KEY  ·  For teachers only, not to be given to students", bold, 9.5, y, brand);
    y -= 10;
  } else {
    y -= 20;
    page.drawText("General instructions", { x: MARGIN, y, size: 10, font: bold, color: INK });
    y -= 14;
    generalInstructions(d.sections, d.instructions).forEach((text, i) => {
      const lines = wrap(text, regular, 9, width - 18);
      room(lines.length * 12);
      page.drawText(`${i + 1}.`, { x: MARGIN, y, size: 9, font: regular, color: MUTED });
      lines.forEach((l, k) => page.drawText(l, { x: MARGIN + 18, y: y - k * 12, size: 9, font: regular, color: MUTED }));
      y -= lines.length * 12 + 2;
    });
  }

  // the questions
  const textX = MARGIN + 30;
  const textW = width - 30 - 36;
  let number = 1;
  for (const s of d.sections) {
    room(60);
    y -= 22;
    centre(page, s.title.toUpperCase(), bold, 11, y, brand);
    y -= 13;
    centre(page, `${QUESTION_TYPE_LABEL[s.type]} questions · ${plural(s.marks, "mark")} each`, italic, 8.5, y, MUTED);
    y -= 18;
    for (const q of s.questions) {
      const size = d.key ? 9.5 : 10.5;
      const lead = size + 4;
      const lines = wrap(q.text, regular, size, textW);
      const options = optionLayout(q.options, regular, size, textW);
      const answer = d.key ? answerLines(q, bold, regular, textW) : [];
      room(lines.length * lead + options.height(lead) + answer.length * 13 + 10);
      page.drawText(`Q${number}.`, { x: MARGIN, y, size, font: bold, color: INK });
      right(page, `[${fmtMarks(q.marks)}]`, regular, size - 1, A4.w - MARGIN, y, MUTED);
      lines.forEach((l, k) => page.drawText(l, { x: textX, y: y - k * lead, size, font: regular, color: d.key ? MUTED : INK }));
      y -= lines.length * lead;
      if (options.rows.length) {
        y -= 2;
        for (const row of options.rows) {
          row.forEach((cell, col) => page.drawText(cell, { x: textX + col * (textW / 2), y, size, font: regular, color: d.key ? MUTED : INK }));
          y -= lead;
        }
      }
      for (const a of answer) {
        page.drawText(a.text, { x: textX, y: y - 1, size: 9.5, font: a.font, color: a.strong ? brand : INK });
        y -= 13;
      }
      y -= d.key ? 8 : 10;
      number++;
    }
  }

  room(30);
  y -= 10;
  centre(page, d.key ? "End of the answer key" : "End of the question paper", italic, 9, y, MUTED);

  footers(pages, regular, `${d.school.name} · ${d.title} · ${d.className} ${d.subject} · ${d.code}`);
  return Buffer.from(await doc.save());
}

/** Choices in two columns when every one fits in half the width, else one a line. */
function optionLayout(options: string[], font: PDFFont, size: number, width: number) {
  const labelled = options.map((o, i) => `(${choiceLetter(i)}) ${printable(o)}`);
  const half = width / 2 - 12;
  const rows: string[][] = [];
  if (labelled.length && labelled.every((o) => font.widthOfTextAtSize(o, size) <= half)) {
    for (let i = 0; i < labelled.length; i += 2) rows.push(labelled.slice(i, i + 2));
  } else {
    for (const o of labelled) for (const [k, l] of wrap(o, font, size, width).entries()) rows.push([k ? `     ${l}` : l]);
  }
  return { rows, height: (lead: number) => rows.length * lead + (rows.length ? 2 : 0) };
}

function answerLines(q: PaperLayoutSection["questions"][number], bold: PDFFont, regular: PDFFont, width: number) {
  if (q.options.length) {
    const i = q.options.indexOf(q.answer ?? "");
    const text = i >= 0 ? `Answer: (${choiceLetter(i)}) ${printable(q.answer!)}` : "Answer: not given in the question bank";
    return wrap(text, bold, 9.5, width).map((t) => ({ text: t, font: bold, strong: true }));
  }
  if (!q.answer) return [{ text: "Answer: not given in the question bank", font: regular, strong: false }];
  const [first, ...rest] = wrap(q.answer, regular, 9.5, width - 50);
  return [{ text: "Answer:", font: bold, strong: true }, ...[first!, ...rest].map((t) => ({ text: t, font: regular, strong: false }))];
}
