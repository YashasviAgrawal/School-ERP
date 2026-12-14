import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { todayISO } from "@/lib/dates";

/**
 * Excel export of any admin list (doc, admin panel: "Bulk actions and Excel import and export
 * on every list"): one sheet, a coloured header that stays put while scrolling, filters on
 * every column, and dates as real Excel dates so they sort.
 */
export type Column = {
  header: string;
  width?: number;
  /** "date" and "datetime" cells are Excel dates */ type?: "text" | "number" | "date" | "datetime";
};
export type Cell = string | number | Date | null | undefined;

const BRAND = "FF4F46E5";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function cellValue(v: Cell, type: Column["type"]) {
  if (v == null || v === "") return null;
  if ((type === "date" || type === "datetime") && typeof v === "string") {
    // a plain date stays that calendar day in Excel
    const d = type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : new Date(v);
    return Number.isNaN(d.getTime()) ? v : d;
  }
  return v;
}

export async function listWorkbook(opts: { sheet: string; columns: Column[]; rows: Cell[][]; timeZone?: string; note?: string }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  wb.created = new Date();
  const ws = wb.addWorksheet(opts.sheet.slice(0, 31));
  ws.columns = opts.columns.map((c) => ({
    header: c.header,
    width: c.width ?? Math.max(10, c.header.length + 4),
  }));
  const head = ws.getRow(1);
  head.height = 22;
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.alignment = { vertical: "middle" };
  });
  // times are shown in the school's own time zone
  const offsetMs = opts.timeZone ? tzOffsetMs(opts.timeZone) : 0;
  for (const r of opts.rows) {
    ws.addRow(
      opts.columns.map((c, i) => {
        const v = cellValue(r[i], c.type);
        return c.type === "datetime" && v instanceof Date ? new Date(v.getTime() + offsetMs) : v;
      }),
    );
  }
  opts.columns.forEach((c, i) => {
    if (c.type === "date") ws.getColumn(i + 1).numFmt = "dd/mm/yyyy";
    if (c.type === "datetime") ws.getColumn(i + 1).numFmt = "dd/mm/yyyy hh:mm";
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  if (opts.columns.length)
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: opts.columns.length },
    };
  if (opts.note) {
    ws.addRow([]);
    ws.addRow([opts.note]).font = { italic: true, color: { argb: "FF64748B" } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** The zone's offset from UTC now (Indian schools have no daylight saving). */
function tzOffsetMs(timeZone: string) {
  const now = new Date();
  const local = new Date(now.toLocaleString("en-US", { timeZone }));
  const utc = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
  return local.getTime() - utc.getTime();
}

/** e.g. STANTHONY-staff-2026-12-09.xlsx */
export function exportName(school: { code: string; timeZone: string }, what: string) {
  return `${school.code}-${what}-${todayISO(school.timeZone)}.xlsx`;
}

export function xlsxResponse(buf: Buffer, filename: string) {
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export function forbidden(message: string) {
  return NextResponse.json({ error: { code: "FORBIDDEN", message } }, { status: 403 });
}

/** `?ids=a,b,c` from a bulk selection; empty means "everything the filters show". */
export function pickedIds(p: URLSearchParams) {
  return new Set((p.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)));
}
