import { type PDFFont, type PDFImage, type PDFPage, PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { CERTIFICATE_LABEL, type CertificateKind, dateInWords, longDate } from "@erp/contracts";

/*
 * The certificate as a printable A4 PDF: the school's letterhead (logo,
 * name, address, board) in its colour, the title, number and date, the text
 * (or, for a TC, the numbered list every board expects), and places to sign.
 * Made by the worker from what the certificate kept on the day it was issued.
 */

export type CertificateDetails = {
  name: string;
  admissionNo: string;
  gender: "male" | "female" | "other" | null;
  dateOfBirth: string | null;
  father: string | null;
  mother: string | null;
  guardian: string | null;
  classLabel: string | null;
  sessionName: string;
  admissionDate: string | null;
  category: string | null;
  subjects?: string[];
  purpose?: string | null;
  conduct?: string;
  remarks?: string | null;
  leftOn?: string;
  reason?: string;
  appliedOn?: string | null;
  promotion?: "yes" | "no" | "na";
};

export type CertificateLetterhead = {
  name: string;
  address: string | null;
  board: string | null;
  color: string | null;
  logo: { bytes: Uint8Array; type: "png" | "jpg" } | null;
};

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 56;
const INK = rgb(0.09, 0.11, 0.16);
const MUTED = rgb(0.39, 0.43, 0.5);
const RULE = rgb(0.85, 0.87, 0.9);

function hex(color: string | null) {
  const m = /^#?([0-9a-f]{6})$/i.exec(color ?? "");
  if (!m) return rgb(0.26, 0.22, 0.79);
  const n = parseInt(m[1]!, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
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

function wrap(text: string, font: PDFFont, size: number, width: number) {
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

const pronoun = (g: CertificateDetails["gender"]) =>
  g === "male"
    ? { child: "son", he: "He", his: "his", him: "him" }
    : g === "female"
      ? { child: "daughter", he: "She", his: "her", him: "her" }
      : { child: "ward", he: "They", his: "their", him: "them" };

function parentage(d: CertificateDetails) {
  const p = pronoun(d.gender);
  if (d.father && d.mother) return `${p.child} of ${d.father} and ${d.mother}`;
  if (d.father || d.mother) return `${p.child} of ${d.father ?? d.mother}`;
  if (d.guardian) return `${p.child} of ${d.guardian} (guardian)`;
  return null;
}

const classWords = (label: string | null) => (label ? (/^\d/.test(label) ? `Class ${label}` : label) : null);

function bonafideText(d: CertificateDetails) {
  const p = pronoun(d.gender);
  const of = parentage(d);
  const cls = classWords(d.classLabel);
  const born = d.dateOfBirth
    ? ` ${p.his[0]!.toUpperCase()}${p.his.slice(1)} date of birth, as per the school's records, is ${longDate(d.dateOfBirth)} (${dateInWords(d.dateOfBirth)}).`
    : "";
  return [
    `This is to certify that ${d.name}${of ? `, ${of},` : ""} is a bonafide student of this school${cls ? `, studying in ${cls}` : ""} in the academic year ${d.sessionName}, with admission number ${d.admissionNo}.${born}`,
    d.purpose
      ? `This certificate is issued on request, for ${d.purpose.charAt(0).toLowerCase()}${d.purpose.slice(1)}.`
      : "This certificate is issued on request.",
  ];
}

function characterText(d: CertificateDetails) {
  const p = pronoun(d.gender);
  const of = parentage(d);
  const since = d.admissionDate ? ` since ${longDate(d.admissionDate)}` : "";
  const cls = classWords(d.classLabel);
  return [
    `This is to certify that ${d.name}${of ? `, ${of},` : ""} has been a student of this school${since}, with admission number ${d.admissionNo}${cls ? `, and was last in ${cls}` : ""}.`,
    `During this time ${p.his} conduct and character have been ${(d.conduct ?? "Good").toLowerCase()}.${d.remarks ? ` ${d.remarks}` : ""}`,
    `We wish ${p.him} every success.${d.purpose ? ` This certificate is issued for ${d.purpose.charAt(0).toLowerCase()}${d.purpose.slice(1)}.` : ""}`,
  ];
}

function transferRows(d: CertificateDetails): [string, string][] {
  const promotion = { yes: "Yes", no: "No", na: "Not applicable" }[d.promotion ?? "na"];
  return [
    ["Name of the student", d.name],
    ["Admission number", d.admissionNo],
    ["Father's name", d.father ?? "-"],
    ["Mother's name", d.mother ?? "-"],
    ...(d.guardian && !d.father && !d.mother ? [["Guardian's name", d.guardian] as [string, string]] : []),
    ["Date of birth (in figures and words)", d.dateOfBirth ? `${longDate(d.dateOfBirth)} (${dateInWords(d.dateOfBirth)})` : "-"],
    ["Gender", d.gender ? { male: "Male", female: "Female", other: "Other" }[d.gender] : "-"],
    ["Category", d.category ?? "-"],
    ["Date of first admission to the school", d.admissionDate ? longDate(d.admissionDate) : "-"],
    ["Class in which the student last studied", `${classWords(d.classLabel) ?? "-"} (${d.sessionName})`],
    ["Subjects studied", d.subjects?.length ? d.subjects.join(", ") : "-"],
    ["Whether qualified for promotion to the next class", promotion],
    ["Date of application for the certificate", d.appliedOn ? longDate(d.appliedOn) : "-"],
    ["Date the student left the school", d.leftOn ? longDate(d.leftOn) : "-"],
    ["Reason for leaving", d.reason ?? "-"],
    ["General conduct", d.conduct ?? "-"],
    ["Remarks", d.remarks ?? "-"],
  ];
}

export async function certificatePdf(input: {
  kind: CertificateKind;
  number: string;
  issuedOn: string;
  issuedBy: string | null;
  details: CertificateDetails;
  school: CertificateLetterhead;
  cancelled?: boolean;
}) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${CERTIFICATE_LABEL[input.kind]} ${input.number}`);
  doc.setAuthor(printable(input.school.name));
  doc.setSubject(printable(input.details.name));
  doc.setCreator("School ERP");
  const page = doc.addPage([A4.w, A4.h]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const brand = hex(input.school.color);
  let logo: PDFImage | null = null;
  if (input.school.logo) {
    try {
      logo = input.school.logo.type === "png" ? await doc.embedPng(input.school.logo.bytes) : await doc.embedJpg(input.school.logo.bytes);
    } catch {
      logo = null;
    }
  }

  // a double frame in the school's colour
  page.drawRectangle({ x: 20, y: 20, width: A4.w - 40, height: A4.h - 40, borderColor: brand, borderWidth: 2 });
  page.drawRectangle({ x: 26, y: 26, width: A4.w - 52, height: A4.h - 52, borderColor: brand, borderWidth: 0.6, opacity: 0 });

  // letterhead
  let y = A4.h - MARGIN - 6;
  const centre = (p: PDFPage, text: string, font: PDFFont, size: number, at: number, color = INK) => {
    const t = printable(text);
    p.drawText(t, { x: (A4.w - font.widthOfTextAtSize(t, size)) / 2, y: at, size, font, color });
  };
  if (logo) {
    const s = logo.scaleToFit(64, 64);
    page.drawImage(logo, { x: MARGIN, y: y - s.height + 14, width: s.width, height: s.height });
  }
  const nameSize = Math.min(22, (A4.w - 2 * MARGIN - (logo ? 150 : 20)) / Math.max(1, bold.widthOfTextAtSize(printable(input.school.name), 1)));
  centre(page, input.school.name, bold, nameSize, y, brand);
  y -= 17;
  if (input.school.address) {
    for (const line of wrap(input.school.address, regular, 9.5, A4.w - 2 * MARGIN - 150)) {
      centre(page, line, regular, 9.5, y, MUTED);
      y -= 12;
    }
  }
  if (input.school.board) {
    centre(page, `Affiliated to ${input.school.board}`, regular, 9.5, y, MUTED);
    y -= 12;
  }
  y -= 10;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.w - MARGIN, y }, thickness: 1.2, color: brand });

  // title, number and date
  y -= 40;
  const title = CERTIFICATE_LABEL[input.kind].toUpperCase();
  const titleSize = 17;
  const titleWidth = bold.widthOfTextAtSize(title, titleSize) + title.length * 1.2;
  let x = (A4.w - titleWidth) / 2;
  for (const ch of title) {
    page.drawText(ch, { x, y, size: titleSize, font: bold, color: INK });
    x += bold.widthOfTextAtSize(ch, titleSize) + 1.2;
  }
  page.drawLine({ start: { x: (A4.w - titleWidth) / 2, y: y - 6 }, end: { x: (A4.w + titleWidth) / 2, y: y - 6 }, thickness: 0.8, color: brand });
  y -= 36;
  page.drawText(`No. ${input.number}`, { x: MARGIN, y, size: 10.5, font: bold, color: INK });
  const dated = `Date: ${longDate(input.issuedOn)}`;
  page.drawText(dated, { x: A4.w - MARGIN - regular.widthOfTextAtSize(dated, 10.5), y, size: 10.5, font: regular, color: INK });
  y -= 34;

  // body
  const width = A4.w - 2 * MARGIN;
  if (input.kind === "transfer") {
    const rows = transferRows(input.details);
    const labelWidth = 210;
    rows.forEach(([label, value], i) => {
      const labelLines = wrap(`${i + 1}. ${label}`, regular, 10, labelWidth - 10);
      const valueLines = wrap(value, bold, 10, width - labelWidth - 8);
      const h = Math.max(labelLines.length, valueLines.length) * 13 + 7;
      labelLines.forEach((l, k) => page.drawText(l, { x: MARGIN, y: y - k * 13, size: 10, font: regular, color: MUTED }));
      valueLines.forEach((l, k) => page.drawText(l, { x: MARGIN + labelWidth, y: y - k * 13, size: 10, font: bold, color: INK }));
      y -= h;
      page.drawLine({ start: { x: MARGIN, y: y + 9 }, end: { x: A4.w - MARGIN, y: y + 9 }, thickness: 0.4, color: RULE });
    });
    y -= 6;
    for (const l of wrap("Certified that the above information is in accordance with the school's records.", serif, 11.5, width)) {
      page.drawText(l, { x: MARGIN, y, size: 11.5, font: serif, color: INK });
      y -= 16;
    }
  } else {
    const paragraphs = input.kind === "bonafide" ? bonafideText(input.details) : characterText(input.details);
    for (const p of paragraphs) {
      for (const l of wrap(p, serif, 13, width)) {
        page.drawText(l, { x: MARGIN, y, size: 13, font: serif, color: INK, lineHeight: 20 });
        y -= 21;
      }
      y -= 12;
    }
  }

  // signatures
  const sigY = 150;
  const sig = (label: string, sub: string | null, at: number, align: "left" | "right") => {
    const w = 150;
    const x0 = align === "left" ? at : at - w;
    page.drawLine({ start: { x: x0, y: sigY }, end: { x: x0 + w, y: sigY }, thickness: 0.6, color: MUTED });
    page.drawText(label, { x: x0, y: sigY - 14, size: 10, font: bold, color: INK });
    if (sub) page.drawText(printable(sub), { x: x0, y: sigY - 27, size: 9, font: regular, color: MUTED });
  };
  sig("Prepared by", input.issuedBy, MARGIN, "left");
  sig("Principal", "Signature with school seal", A4.w - MARGIN, "right");
  page.drawCircle({ x: A4.w / 2, y: sigY + 10, size: 34, borderColor: RULE, borderWidth: 0.8, opacity: 0 });
  centre(page, "School seal", regular, 8, sigY + 7, RULE);

  // footer
  centre(page, `${CERTIFICATE_LABEL[input.kind]} ${input.number}, issued by ${input.school.name}.`, regular, 8, 44, MUTED);

  if (input.cancelled) {
    page.drawText("CANCELLED", { x: 112, y: 330, size: 76, font: bold, color: rgb(0.86, 0.15, 0.15), opacity: 0.22, rotate: degrees(35) });
  }
  return Buffer.from(await doc.save());
}
