import ExcelJS from "exceljs";
import { BLOOD_GROUPS } from "@erp/contracts";
import { Errors } from "../common/errors";

/*
 * Excel in and out: reading what schools actually send (xlsx or csv, their
 * own column names, dates typed every which way) and writing workbooks that
 * look finished (a coloured header that stays put, filters, real dates).
 */

export const MAX_IMPORT_ROWS = 2000;
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BRAND = "FF4F46E5";

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("error" in v) return "";
  }
  return String(v).trim();
}

/** A small RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF, a BOM). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((x) => x.trim()));
}

export type Sheet = { headers: string[]; rows: { line: number; cells: string[] }[] };

/** The first visible sheet of an .xlsx (not the instructions), or a .csv, as a header row and data rows. */
export async function readSheet(data: Buffer, fileName: string): Promise<Sheet> {
  let grid: { line: number; cells: string[] }[] = [];
  if (/\.csv$/i.test(fileName)) {
    grid = parseCsv(data.toString("utf8")).map((cells, i) => ({ line: i + 1, cells }));
  } else {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(data as unknown as ArrayBuffer);
    } catch {
      throw Errors.validation("We couldn't read this file. Save it as an Excel workbook (.xlsx) or CSV and try again.");
    }
    const ws = wb.worksheets.find((w) => w.state !== "hidden" && !/instruction|how to/i.test(w.name)) ?? wb.worksheets[0];
    if (!ws) throw Errors.validation("This workbook has no sheets.");
    ws.eachRow({ includeEmpty: false }, (row, line) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c).value));
      grid.push({ line, cells });
    });
  }
  grid = grid.filter((r) => r.cells.some((c) => c !== ""));
  if (!grid.length) throw Errors.validation("The file is empty.");
  const [head, ...rows] = grid;
  if (rows.length > MAX_IMPORT_ROWS) throw Errors.validation(`Import up to ${MAX_IMPORT_ROWS} rows at a time. This file has ${rows.length}.`);
  if (!rows.length) throw Errors.validation("The file has a header row but no rows under it.");
  return { headers: head!.cells, rows };
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The file's columns matched to our fields, accepting the names schools actually use. */
export function mapHeaders(headers: string[], aliases: Record<string, string[]>) {
  const index: Record<string, number> = {};
  const unknown: string[] = [];
  headers.forEach((h, i) => {
    const n = norm(h.replace(/\*/g, ""));
    if (!n) return;
    const field = Object.entries(aliases).find(([key, list]) => norm(key) === n || list.includes(n))?.[0];
    if (field && index[field] === undefined) index[field] = i;
    else if (!field) unknown.push(h);
  });
  return { index, unknown };
}

export type RawRow = { line: number; values: Record<string, string> };

export function toRawRows(sheet: Sheet, index: Record<string, number>): RawRow[] {
  return sheet.rows.map((r) => ({ line: r.line, values: Object.fromEntries(Object.entries(index).map(([f, i]) => [f, (r.cells[i] ?? "").trim()])) }));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Dates the way offices type them: 21/08/2015, 21-8-15, 21.08.2015, 21 Aug 2015, 2015-08-21, or an Excel serial number. */
export function parseDate(input: string, today = new Date()): string | null {
  const s = input.trim();
  if (!s) return null;
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  const year = (y: string) => {
    if (y.length === 4) return Number(y);
    const n = Number(y);
    return n <= today.getUTCFullYear() % 100 ? 2000 + n : 1900 + n;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2}|\d{4})$/.exec(s);
  if (m) return valid(year(m[3]!), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s\-/.]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{2}|\d{4})$/i.exec(s);
  if (m && MONTHS.includes(m[2]!.toLowerCase())) return valid(year(m[3]!), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]));
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((Number(s) - 25569) * 86400000));
    return d.getUTCFullYear() > 1950 ? d.toISOString().slice(0, 10) : null;
  }
  return null;
}

/** null: left blank; undefined: typed but not understood. */
export function parseGender(s: string): "male" | "female" | "other" | null | undefined {
  const n = norm(s);
  if (!n) return null;
  if (["m", "male", "boy", "b", "ladka"].includes(n)) return "male";
  if (["f", "female", "girl", "g", "ladki"].includes(n)) return "female";
  if (["o", "other", "others", "transgender"].includes(n)) return "other";
  return undefined;
}

export function parseBloodGroup(s: string): (typeof BLOOD_GROUPS)[number] | null | undefined {
  const t = s
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/POSITIVE|POS|\+VE|VE\+/, "+")
    .replace(/NEGATIVE|NEG|-VE|VE-/, "-");
  if (!t) return null;
  return (BLOOD_GROUPS as readonly string[]).includes(t) ? (t as (typeof BLOOD_GROUPS)[number]) : undefined;
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };

/** "Class VI", "6th", "Std. 6", "6" → "6"; "Nur" → "nursery"; "K.G. 1" / "LKG" → "lkg". */
export function classKey(s: string) {
  let n = s
    .toLowerCase()
    .replace(/\b(class|std|standard|grade)\b\.?/g, "")
    .replace(/[^a-z0-9]/g, "");
  n = n.replace(/^(\d+)(st|nd|rd|th)$/, "$1");
  if (ROMAN[n]) n = String(ROMAN[n]);
  if (["nur", "nursary", "prenursery", "pn"].includes(n)) n = "nursery";
  if (["kg1", "lowerkg", "jrkg", "juniorkg"].includes(n)) n = "lkg";
  if (["kg2", "upperkg", "srkg", "seniorkg"].includes(n)) n = "ukg";
  return n;
}

export type Column = { header: string; width?: number; type?: "text" | "number" | "date" | "datetime"; note?: string };
export type Cell = string | number | Date | null | undefined;

function styleHeader(ws: ExcelJS.Worksheet, columns: number) {
  const head = ws.getRow(1);
  head.height = 22;
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.alignment = { vertical: "middle" };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  if (columns) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns } };
}

/**
 * Excel keeps a time without a zone and ExcelJS writes a Date's UTC fields, so
 * a moment goes in as the school's clock shows it (10:00 IST, not 04:30).
 */
export function wallClock(d: Date, timeZone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(d)
      .map((p) => [p.type, Number(p.value)]),
  );
  return new Date(Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!));
}

function cellValue(v: Cell, type: Column["type"], timeZone: string) {
  if (v == null || v === "") return null;
  if ((type === "date" || type === "datetime") && typeof v === "string") {
    // a plain date stays that calendar day in Excel
    if (type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T00:00:00Z`);
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return v;
    return type === "datetime" ? wallClock(d, timeZone) : d;
  }
  if (type === "datetime" && v instanceof Date) return wallClock(v, timeZone);
  return v;
}

/** How many rows each workbook's first sheet has, for the audit entry of its download. */
const rowCounts = new WeakMap<Buffer, number>();
export const rowsIn = (data: Buffer) => rowCounts.get(data) ?? null;

/** One sheet of a list: coloured header, filters, frozen header row, real dates. */
type ListSheet = { sheet: string; columns: Column[]; rows: Cell[][]; note?: string };

/**
 * A list as a spreadsheet: a styled header row, typed cells, a note under it;
 * `more` adds further sheets the same way. Times are shown in `timeZone` (the school's).
 */
export async function listWorkbook(opts: ListSheet & { school?: string; more?: ListSheet[]; timeZone?: string }) {
  const timeZone = opts.timeZone ?? "Asia/Kolkata";
  const wb = new ExcelJS.Workbook();
  wb.creator = opts.school ?? "School ERP";
  wb.created = new Date();
  for (const sheet of [opts, ...(opts.more ?? [])]) {
    const ws = wb.addWorksheet(sheet.sheet.slice(0, 31));
    ws.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(10, c.header.length + 4) }));
    styleHeader(ws, sheet.columns.length);
    for (const r of sheet.rows) ws.addRow(sheet.columns.map((c, i) => cellValue(r[i], c.type, timeZone)));
    sheet.columns.forEach((c, i) => {
      if (c.type === "date") ws.getColumn(i + 1).numFmt = "dd/mm/yyyy";
      if (c.type === "datetime") ws.getColumn(i + 1).numFmt = "dd/mm/yyyy hh:mm";
    });
    if (sheet.note) {
      ws.addRow([]);
      ws.addRow([sheet.note]).font = { italic: true, color: { argb: "FF64748B" } };
    }
  }
  const data = Buffer.from(await wb.xlsx.writeBuffer());
  rowCounts.set(data, opts.rows.length);
  return data;
}

/**
 * An import template: an instructions sheet, then the sheet to fill with its
 * columns (required ones marked *), a grey example row, and drop-down lists
 * where the answer is one of a few.
 */
export async function templateWorkbook(opts: {
  sheet: string;
  columns: (Column & { key: string; list?: string[] })[];
  example: Record<string, string>;
  instructions: string[];
  school: string;
}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = opts.school;
  wb.created = new Date();
  const help = wb.addWorksheet("How to fill this in");
  help.getColumn(1).width = 110;
  help.addRow([`${opts.school}: ${opts.sheet} import`]).font = { bold: true, size: 14 };
  help.addRow([]);
  for (const line of opts.instructions) help.addRow([line]).alignment = { wrapText: true, vertical: "top" };
  help.addRow([]);
  help.addRow(["Columns"]).font = { bold: true };
  for (const c of opts.columns) help.addRow([`${c.header}${c.note ? `: ${c.note}` : ""}`]);

  const ws = wb.addWorksheet(opts.sheet.slice(0, 31));
  ws.columns = opts.columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(12, c.header.length + 4) }));
  styleHeader(ws, opts.columns.length);
  const example = ws.addRow(opts.columns.map((c) => opts.example[c.key] ?? ""));
  example.eachCell((cell) => {
    cell.font = { italic: true, color: { argb: "FF94A3B8" } };
  });
  opts.columns.forEach((c, i) => {
    if (c.note) ws.getCell(1, i + 1).note = c.note;
    if (c.list?.length) {
      const formula = `"${c.list.join(",").slice(0, 250)}"`;
      for (let r = 2; r <= MAX_IMPORT_ROWS + 1; r++) ws.getCell(r, i + 1).dataValidation = { type: "list", allowBlank: true, formulae: [formula] };
    }
  });
  // the main sheet opens first
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: "visible" }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
