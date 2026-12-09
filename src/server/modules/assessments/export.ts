import ExcelJS from "exceljs";
import type { ExamMarksheet } from "./results";

const HEAD = "FF4F46E5";
const AB = "FFFDE2E1";
const EX = "FFE0EEFF";

/** One worksheet per section: roll, name, a column per paper, total, %, grade and result. */
export async function marksheetWorkbook(m: ExamMarksheet, school: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  for (const s of m.sections) {
    const ws = wb.addWorksheet(s.label.slice(0, 31), { views: [{ state: "frozen", xSplit: 3, ySplit: 3 }] });
    ws.getCell("A1").value = `${school} — ${m.exam.name}, Class ${s.label} (${s.status.toLowerCase()})`;
    ws.getCell("A1").font = { bold: true, size: 13 };
    const cols = ["Roll", "Admission No", "Name", ...s.papers.map((p) => `${p.name} (${p.max})`), "Total", "Out of", "%", "Grade", "Result"];
    const head = ws.getRow(3);
    head.values = cols;
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    head.height = 30;
    head.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD } }));
    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 14;
    ws.getColumn(3).width = 24;
    s.papers.forEach((_, i) => (ws.getColumn(4 + i).width = 12));
    [8, 8, 7, 7, 18].forEach((w, i) => (ws.getColumn(4 + s.papers.length + i).width = w));

    for (const k of s.students) {
      const row = ws.addRow([k.rollNumber ?? "", k.admissionNo, k.name, ...k.marks.map((v) => v ?? ""), k.got ?? "", k.max ?? "", k.pct ?? "", k.grade ?? "", k.result ?? ""]);
      k.marks.forEach((v, i) => {
        const cell = row.getCell(4 + i);
        cell.alignment = { horizontal: "center" };
        if (v === "AB" || v === "EX") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: v === "AB" ? AB : EX } };
      });
      for (let i = 0; i < 4; i++) row.getCell(4 + s.papers.length + i).alignment = { horizontal: "center" };
    }
    ws.addRow([]);
    const note = ws.addRow(["", "", "AB = absent (counts as 0), EX = exempt (left out of the total)"]);
    note.font = { italic: true, color: { argb: "FF6B7280" }, size: 9 };
  }
  if (!m.sections.length) wb.addWorksheet("No papers").getCell("A1").value = "This exam has no papers yet.";
  return Buffer.from(await wb.xlsx.writeBuffer());
}
