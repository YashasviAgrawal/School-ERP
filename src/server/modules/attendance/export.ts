import ExcelJS from "exceljs";
import { fmtMonth } from "@/lib/dates";
import type { AttendanceStatus } from "./service";

const LETTER: Record<AttendanceStatus, string> = { present: "P", absent: "A", late: "L", leave: "LV" };
const FILL: Record<AttendanceStatus, string> = { present: "FFE7F6EC", absent: "FFFDE2E1", late: "FFFFF1D6", leave: "FFE0EEFF" };
const HEAD = "FF4F46E5";

function header(ws: ExcelJS.Worksheet, row: number) {
  const r = ws.getRow(row);
  r.font = { bold: true, color: { argb: "FFFFFFFF" } };
  r.alignment = { vertical: "middle", horizontal: "center" };
  r.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD } }));
  r.height = 20;
}

type MonthData = {
  section: { label: string; className: string };
  month: string;
  days: { date: string; kind: string; title?: string }[];
  taken: Set<string>;
  students: { name: string; admissionNo: string; rollNumber: number | null; marks: Map<string, AttendanceStatus>; counts: Record<AttendanceStatus, number>; percent: number | null }[];
};

/** The month register as it would be kept on paper: one row per student, one column per day. */
export async function monthRegisterWorkbook(m: MonthData, school: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  const ws = wb.addWorksheet(`${m.section.label} ${m.month}`, { views: [{ state: "frozen", xSplit: 3, ySplit: 3 }] });
  ws.getCell("A1").value = `${school} — Attendance register, Class ${m.section.label}, ${fmtMonth(m.month)}`;
  ws.getCell("A1").font = { bold: true, size: 13 };
  const days = m.days;
  const cols = ["Roll", "Admission No", "Name", ...days.map((d) => String(Number(d.date.slice(8)))), "P", "A", "L", "LV", "%"];
  ws.getRow(3).values = cols;
  header(ws, 3);
  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 14;
  ws.getColumn(3).width = 24;
  days.forEach((_, i) => (ws.getColumn(4 + i).width = 4.2));
  for (let i = 0; i < 5; i++) ws.getColumn(4 + days.length + i).width = i === 4 ? 7 : 5;
  // the weekday letters above the dates
  ws.getRow(2).values = ["", "", "", ...days.map((d) => "SMTWTFS"[new Date(`${d.date}T00:00:00Z`).getUTCDay()])];
  ws.getRow(2).alignment = { horizontal: "center" };
  ws.getRow(2).font = { color: { argb: "FF6B7280" }, size: 9 };

  for (const s of m.students) {
    const row = ws.addRow([
      s.rollNumber ?? "",
      s.admissionNo,
      s.name,
      ...days.map((d) => (d.kind !== "working" ? (d.kind === "holiday" ? "H" : "") : m.taken.has(d.date) && s.marks.has(d.date) ? LETTER[s.marks.get(d.date)!] : "")),
      s.counts.present,
      s.counts.absent,
      s.counts.late,
      s.counts.leave,
      s.percent ?? "",
    ]);
    days.forEach((d, i) => {
      const cell = row.getCell(4 + i);
      cell.alignment = { horizontal: "center" };
      const st = s.marks.get(d.date);
      if (d.kind !== "working") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: d.kind === "holiday" ? "FFFDE8EC" : "FFF1F2F4" } };
      else if (st && m.taken.has(d.date)) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[st] } };
    });
  }
  const legend = ws.addRow([]);
  legend.getCell(3).value = "P present · A absent · L late · LV leave · H holiday. Late counts as attended.";
  legend.getCell(3).font = { italic: true, color: { argb: "FF6B7280" } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Students below the attendance threshold. */
export async function defaultersWorkbook(rows: { name: string; admissionNo: string; classLabel: string; days: number; present: number; absent: number; late: number; leave: number; percent: number | null }[], title: string, below: number) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  const ws = wb.addWorksheet("Below threshold");
  ws.getCell("A1").value = `${title} — attendance below ${below}%`;
  ws.getCell("A1").font = { bold: true, size: 13 };
  ws.getRow(3).values = ["Admission No", "Name", "Class", "School days", "Present", "Late", "Absent", "Leave", "Attendance %"];
  header(ws, 3);
  [14, 24, 8, 12, 9, 8, 9, 8, 13].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  for (const r of rows) ws.addRow([r.admissionNo, r.name, r.classLabel, r.days, r.present, r.late, r.absent, r.leave, r.percent ?? ""]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
