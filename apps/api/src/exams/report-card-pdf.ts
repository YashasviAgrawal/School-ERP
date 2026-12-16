import { type PDFFont, type PDFPage, PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { FLAG_SHORT, type GradeBand, type MarkFlag, fmtMarks, longDate } from "@erp/contracts";
import {
  A4,
  INK,
  MARGIN,
  MUTED,
  RULE,
  WASH,
  centre,
  drawLetterhead,
  embedLogo,
  fit,
  hex,
  type Letterhead,
  printable,
  right,
  tint,
  wrap,
} from "../files/pdf-kit";

/*
 * A student's report card for one exam as a printable A4 PDF: the school's
 * letterhead, the student, each subject's marks with the class average and
 * the highest, the total and grade, attendance up to the exam, the year so
 * far (when more than one weighted exam is out), the grading scale and
 * places to sign. Made by the worker when a class's results go out.
 */

export type ReportCardData = {
  school: Letterhead;
  exam: { name: string; session: string; publishedOn: string | null };
  student: {
    name: string;
    admissionNo: string;
    section: string;
    rollNo: number | null;
    dateOfBirth: string | null;
    father: string | null;
    mother: string | null;
    guardian: string | null;
  };
  subjects: {
    name: string;
    max: number;
    value: number | null;
    flag: MarkFlag | null;
    percent: number | null;
    grade: string | null;
    classAverage: number | null;
    highest: number | null;
    passed: boolean;
  }[];
  total: { value: number; max: number; percent: number | null; grade: string | null; remark: string | null; passed: boolean };
  attendance: { attended: number; days: number; percent: number | null } | null;
  year: { exams: { name: string; weight: number; percent: number }[]; percent: number; grade: string | null } | null;
  scale: { name: string; bands: GradeBand[] };
  classTeacher: string | null;
  madeOn: string;
};

const FAIL = rgb(0.75, 0.15, 0.15);

/** "91-100", "81-90", ... from the bands' lowest marks. */
export function bandRanges(bands: GradeBand[]) {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  return sorted.map((b, i) => {
    const top = i === 0 ? 100 : Number.isInteger(sorted[i - 1]!.min) && Number.isInteger(b.min) ? sorted[i - 1]!.min - 1 : sorted[i - 1]!.min;
    return { grade: b.grade, range: top <= b.min ? `${b.min}` : `${b.min}-${top}`, remark: b.remark };
  });
}

export async function reportCardPdf(d: ReportCardData) {
  const doc = await PDFDocument.create();
  doc.setTitle(printable(`Report card - ${d.student.name} - ${d.exam.name} ${d.exam.session}`));
  doc.setAuthor(printable(d.school.name));
  doc.setSubject(printable(d.student.name));
  doc.setCreator("School ERP");
  const page = doc.addPage([A4.w, A4.h]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const brand = hex(d.school.color);
  const light = tint(d.school.color, 0.88);
  const logo = await embedLogo(doc, d.school.logo);
  const width = A4.w - 2 * MARGIN;

  page.drawRectangle({ x: 20, y: 20, width: A4.w - 40, height: A4.h - 40, borderColor: brand, borderWidth: 1.4 });
  let y = drawLetterhead(page, { regular, bold }, d.school, logo);

  // title
  y -= 30;
  spaced(page, "REPORT CARD", bold, 15, y, INK);
  y -= 17;
  centre(page, `${d.exam.name} · Academic session ${d.exam.session}`, regular, 10.5, y, MUTED);

  // the student
  y -= 22;
  const family: [string, string][] =
    d.student.father || d.student.mother
      ? [
          ["Father", d.student.father ?? "-"],
          ["Mother", d.student.mother ?? "-"],
        ]
      : [
          ["Guardian", d.student.guardian ?? "-"],
          ["", ""],
        ];
  const details: [string, string][] = [
    ["Name", d.student.name],
    ["Admission no.", d.student.admissionNo],
    ["Class", d.student.section],
    ["Roll no.", d.student.rollNo != null ? String(d.student.rollNo) : "-"],
    ...family,
    ["Date of birth", d.student.dateOfBirth ? longDate(d.student.dateOfBirth) : "-"],
    ["Class teacher", d.classTeacher ?? "-"],
  ];
  const rowH = 17;
  const boxH = Math.ceil(details.length / 2) * rowH + 12;
  page.drawRectangle({ x: MARGIN, y: y - boxH, width, height: boxH, color: WASH, borderColor: RULE, borderWidth: 0.6 });
  details.forEach(([label, value], i) => {
    const col = i % 2;
    const x = MARGIN + 12 + col * (width / 2);
    const at = y - 18 - Math.floor(i / 2) * rowH;
    page.drawText(label, { x, y: at, size: 8.5, font: regular, color: MUTED });
    page.drawText(fit(value, bold, 10, width / 2 - 104), { x: x + 76, y: at, size: 10, font: bold, color: INK });
  });
  y -= boxH + 22;

  // marks
  const cols = [
    { title: "Subject", w: 150, align: "left" as const },
    { title: "Max", w: 50, align: "right" as const },
    { title: "Marks", w: 60, align: "right" as const },
    { title: "%", w: 52, align: "right" as const },
    { title: "Grade", w: 48, align: "right" as const },
    { title: "Class avg.", w: 62, align: "right" as const },
    { title: "Highest", w: width - 150 - 50 - 60 - 52 - 48 - 62, align: "right" as const },
  ];
  const cell = (texts: string[], at: number, font: PDFFont, size: number, colors: (typeof INK)[] = []) => {
    let x = MARGIN;
    cols.forEach((c, i) => {
      const t = texts[i] ?? "";
      if (c.align === "left") page.drawText(fit(t, font, size, c.w - 12), { x: x + 8, y: at, size, font, color: colors[i] ?? INK });
      else right(page, t, font, size, x + c.w - 8, at, colors[i] ?? INK);
      x += c.w;
    });
  };
  const line = 20;
  page.drawRectangle({ x: MARGIN, y: y - 6, width, height: line, color: light });
  cell(
    cols.map((c) => c.title),
    y,
    bold,
    9,
  );
  y -= line;
  const failed: string[] = [];
  d.subjects.forEach((s, i) => {
    if (i % 2 === 1) page.drawRectangle({ x: MARGIN, y: y - 6, width, height: line, color: WASH });
    const marks = s.flag ? FLAG_SHORT[s.flag] : s.value != null ? fmtMarks(s.value) : "-";
    if (!s.passed && s.flag !== "exempt") failed.push(s.name);
    cell(
      [
        s.name,
        fmtMarks(s.max),
        `${marks}${!s.passed && s.flag !== "exempt" ? " *" : ""}`,
        s.percent != null ? s.percent.toFixed(1) : "-",
        s.grade ?? "-",
        s.classAverage != null ? fmtMarks(s.classAverage) : "-",
        s.highest != null ? fmtMarks(s.highest) : "-",
      ],
      y,
      regular,
      10,
      [INK, MUTED, !s.passed && s.flag !== "exempt" ? FAIL : INK, INK, INK, MUTED, MUTED],
    );
    y -= line;
  });
  page.drawLine({ start: { x: MARGIN, y: y + 14 }, end: { x: A4.w - MARGIN, y: y + 14 }, thickness: 0.8, color: brand });
  cell(
    ["Total", fmtMarks(d.total.max), fmtMarks(d.total.value), d.total.percent != null ? d.total.percent.toFixed(1) : "-", d.total.grade ?? "-", "", ""],
    y,
    bold,
    10.5,
  );
  y -= 12;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 0.4, color: RULE });

  // result
  y -= 22;
  const result = d.total.passed ? "Passed" : `Needs to improve in ${failed.join(", ") || "some subjects"}`;
  page.drawText("Result", { x: MARGIN, y, size: 9, font: regular, color: MUTED });
  page.drawText(fit(result, bold, 12, width - 200), { x: MARGIN + 50, y: y - 1, size: 12, font: bold, color: d.total.passed ? brand : FAIL });
  if (d.total.grade) {
    const g = `Grade ${d.total.grade}${d.total.remark ? ` · ${d.total.remark}` : ""}`;
    right(page, g, bold, 12, A4.w - MARGIN, y - 1, INK);
  }
  if (failed.length) {
    y -= 15;
    page.drawText("* below the pass mark for the paper", { x: MARGIN + 50, y, size: 8, font: regular, color: MUTED });
  }

  // attendance and the year so far
  y -= 26;
  const half = (width - 16) / 2;
  const boxTop = y;
  const panels: { title: string; lines: [string, string, boolean?][] }[] = [];
  if (d.attendance)
    panels.push({
      title: "Attendance",
      lines: [
        ["Days attended", `${d.attendance.attended} of ${d.attendance.days}`],
        ["Attendance", d.attendance.percent != null ? `${d.attendance.percent.toFixed(1)}%` : "-", true],
      ],
    });
  if (d.year)
    panels.push({
      title: "The year so far",
      lines: [
        ...d.year.exams.map((e): [string, string] => [`${e.name} (${e.weight}%)`, `${e.percent.toFixed(1)}%`]),
        ["Weighted", `${d.year.percent.toFixed(1)}%${d.year.grade ? ` · ${d.year.grade}` : ""}`, true],
      ],
    });
  let tallest = 0;
  panels.forEach((p, i) => {
    const x = MARGIN + i * (half + 16);
    const h = 24 + p.lines.length * 15 + 6;
    tallest = Math.max(tallest, h);
    page.drawRectangle({ x, y: boxTop - h, width: half, height: h, borderColor: RULE, borderWidth: 0.6 });
    page.drawText(p.title, { x: x + 10, y: boxTop - 16, size: 9.5, font: bold, color: brand });
    p.lines.forEach(([label, value, strong], k) => {
      const at = boxTop - 33 - k * 15;
      page.drawText(fit(label, regular, 9, half - 100), { x: x + 10, y: at, size: 9, font: regular, color: MUTED });
      right(page, value, strong ? bold : regular, 9.5, x + half - 10, at, INK);
    });
  });
  y = boxTop - tallest - (panels.length ? 20 : 0);

  // grading scale
  page.drawText(`Grading scale (${printable(d.scale.name)})`, { x: MARGIN, y, size: 8.5, font: bold, color: MUTED });
  y -= 13;
  const scale = bandRanges(d.scale.bands)
    .map((b) => `${b.grade} ${b.range}%`)
    .join("  ·  ");
  for (const l of wrap(scale, regular, 8.5, width)) {
    page.drawText(l, { x: MARGIN, y, size: 8.5, font: regular, color: MUTED });
    y -= 12;
  }

  // remarks, written by hand
  const sigY = 104;
  const remarksTop = Math.min(y - 20, 250);
  const lines = Math.max(1, Math.min(4, Math.floor((remarksTop - sigY - 58) / 22)));
  page.drawText("Class teacher's remarks", { x: MARGIN, y: remarksTop, size: 9.5, font: bold, color: brand });
  for (let i = 1; i <= lines; i++) {
    const at = remarksTop - 8 - i * 22;
    page.drawLine({ start: { x: MARGIN, y: at }, end: { x: A4.w - MARGIN, y: at }, thickness: 0.4, color: RULE });
  }

  // signatures
  const sig = (label: string, sub: string | null, x: number) => {
    page.drawLine({ start: { x, y: sigY }, end: { x: x + 130, y: sigY }, thickness: 0.6, color: MUTED });
    page.drawText(label, { x, y: sigY - 13, size: 9.5, font: bold, color: INK });
    if (sub) page.drawText(fit(sub, regular, 8.5, 130), { x, y: sigY - 25, size: 8.5, font: regular, color: MUTED });
  };
  sig("Class teacher", d.classTeacher, MARGIN);
  sig("Parent", null, (A4.w - 130) / 2);
  sig("Principal", null, A4.w - MARGIN - 130);

  // footer
  const published = d.exam.publishedOn ? `results published ${longDate(d.exam.publishedOn)}` : null;
  centre(page, [`Made ${longDate(d.madeOn)}`, published, d.school.name].filter(Boolean).join(" · "), regular, 7.5, 34, MUTED);
  return Buffer.from(await doc.save());
}

/** Capitals with a little letter spacing, centred, underlined in the school's colour. */
function spaced(page: PDFPage, text: string, font: PDFFont, size: number, y: number, color = INK) {
  const w = font.widthOfTextAtSize(text, size) + text.length * 1.2;
  let x = (A4.w - w) / 2;
  for (const ch of text) {
    page.drawText(ch, { x, y, size, font, color });
    x += font.widthOfTextAtSize(ch, size) + 1.2;
  }
}
