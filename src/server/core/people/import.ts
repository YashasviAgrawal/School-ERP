import ExcelJS from "exceljs";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { audit } from "@/server/core/audit";
import { users } from "@/server/core/identity/schema";
import { normalizeMobile } from "@/server/core/identity/crypto";
import { roles } from "@/server/core/rbac/schema";
import { classes, enrollments, sections } from "@/server/core/academics/schema";
import { getSession } from "@/server/core/academics/sessions";
import type { AcademicActor } from "@/server/core/academics/common";
import { todayISO } from "@/lib/dates";
import { currentClassLabels, fullName } from "./guardians";
import { admitStudent, BLOOD_GROUPS, suggestAdmissionNo } from "./students";
import { addStaff, suggestEmployeeNo } from "./staff";
import { guardianLinks, staff, students } from "./schema";

/* ========================================================================
 * Excel import (doc "Bulk import"): download template → fill → upload →
 * preview with every problem marked → fix in place → import. The preview
 * round-trips through the browser as plain rows, so nothing is half-saved.
 * ===================================================================== */

export const MAX_IMPORT_ROWS = 2000;

export type RawRow = { line: number; values: Record<string, string> };
export type Issue = { field?: string; message: string };
export type CheckedRow<T> = { line: number; values: Record<string, string>; parsed: T | null; errors: Issue[]; warnings: Issue[]; notes: string[] };

/* ------------------------------------------------------------ reading files */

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

/** A small RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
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

/** Read the first sheet of an .xlsx (or a .csv) into a header row and data rows. */
export async function readSheet(data: Buffer, fileName: string): Promise<{ headers: string[]; rows: { line: number; cells: string[] }[] }> {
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
    const ws = wb.worksheets.find((w) => w.state !== "hidden" && w.name.toLowerCase() !== "instructions") ?? wb.worksheets[0];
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
  return { headers: head.cells, rows };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Map the file's header row to our fields, accepting the names schools actually use. */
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

export function toRawRows(sheet: { rows: { line: number; cells: string[] }[] }, index: Record<string, number>): RawRow[] {
  return sheet.rows.map((r) => ({ line: r.line, values: Object.fromEntries(Object.entries(index).map(([f, i]) => [f, (r.cells[i] ?? "").trim()])) }));
}

/* ------------------------------------------------------------- value parsing */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Dates the way Indian offices type them: 21/08/2015, 21-8-15, 21.08.2015, 21 Aug 2015, 2015-08-21, or an Excel serial. */
export function parseDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  const year = (y: string) => {
    if (y.length === 4) return Number(y);
    const n = Number(y);
    const cur = new Date().getFullYear() % 100;
    return n <= cur ? 2000 + n : 1900 + n;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2}|\d{4})$/.exec(s);
  if (m) return valid(year(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s\-/.]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{2}|\d{4})$/i.exec(s);
  if (m && MONTHS.includes(m[2].toLowerCase())) return valid(year(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((Number(s) - 25569) * 86400000));
    return d.getUTCFullYear() > 1950 ? d.toISOString().slice(0, 10) : null;
  }
  return null;
}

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

/** "Class VI", "6th", "Std. 6", "6" → "6"; "Nur" → "nursery"; "K.G. 1"/"LKG" → "lkg". */
export function classKey(s: string) {
  let n = s.toLowerCase().replace(/\b(class|std|standard|grade)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
  n = n.replace(/^(\d+)(st|nd|rd|th)$/, "$1");
  if (ROMAN[n]) n = String(ROMAN[n]);
  if (["nur", "nursary", "prenursery", "pn"].includes(n)) n = "nursery";
  if (["kg1", "lowerkg", "jrkg", "juniorkg"].includes(n)) n = "lkg";
  if (["kg2", "upperkg", "srkg", "seniorkg"].includes(n)) n = "ukg";
  return n;
}

/* ===================================================================== students */

export const STUDENT_FIELDS: Record<string, string[]> = {
  admissionNo: ["admno", "admissionnumber", "admnumber", "admissionno", "srno", "scholarno", "enrollmentno", "enrolmentno", "regno", "registrationno"],
  firstName: ["fname", "studentfirstname", "firstname"],
  lastName: ["lname", "surname", "studentlastname", "lastname"],
  fullName: ["name", "studentname", "nameofstudent", "fullname", "studentsname"],
  gender: ["sex", "boygirl", "gender"],
  dateOfBirth: ["dob", "birthdate", "dateofbirth", "birthday"],
  className: ["class", "std", "standard", "grade", "classname"],
  section: ["sec", "div", "division", "section"],
  classSection: ["classsection", "classsec", "classdiv", "classanddivision"],
  rollNumber: ["rollno", "roll", "rollnumber"],
  bloodGroup: ["blood", "bloodgroup"],
  fatherName: ["father", "fathersname", "fathername"],
  fatherMobile: ["fathersmobile", "fatherphone", "fathercontact", "fathermobileno", "fatherphoneno", "fathermobile", "fatherscontactno"],
  motherName: ["mother", "mothersname", "mothername"],
  motherMobile: ["mothersmobile", "motherphone", "mothercontact", "mothermobileno", "motherphoneno", "mothermobile"],
  guardianName: ["guardian", "guardiansname", "parentname", "guardianname"],
  guardianMobile: ["guardianmobile", "guardianphone", "parentmobile", "parentphone", "mobile", "mobileno", "phone", "phoneno", "contactno", "contact", "whatsapp", "whatsappno"],
  address: ["addressline", "residentialaddress", "address"],
  city: ["town", "city"],
  state: ["state"],
  pincode: ["pin", "pincode", "postalcode", "zip"],
  admissionDate: ["dateofadmission", "doa", "admissiondate"],
};

/**
 * The grey example rows we ship in the templates. Offices often forget to delete them, and
 * importing one would admit a pretend child and send a login SMS to a made-up number — so the
 * checker refuses them (and those numbers) outright.
 */
export const STUDENT_EXAMPLE = { firstName: "Aarav", lastName: "Sharma", fatherMobile: "9876543210", motherMobile: "9876543211" } as const;
export const STAFF_EXAMPLE = { name: "Meena Verma", mobile: "9812345678" } as const;
const EXAMPLE_MOBILES = new Set<string>([STUDENT_EXAMPLE.fatherMobile, STUDENT_EXAMPLE.motherMobile, STAFF_EXAMPLE.mobile]);
const EXAMPLE_ROW = "This is the grey example row from the template — delete it from your file";
const exampleNumber = (mobile: string) => `${mobile.slice(0, 5)} ${mobile.slice(5)} is the template’s example number — enter the real one`;

export const STUDENT_TEMPLATE_COLUMNS: { key: string; header: string; width: number; note?: string }[] = [
  { key: "admissionNo", header: "Admission No", width: 14, note: "Leave blank to number them automatically" },
  { key: "firstName", header: "First Name*", width: 16 },
  { key: "lastName", header: "Last Name", width: 14 },
  { key: "gender", header: "Gender", width: 9, note: "Male / Female" },
  { key: "dateOfBirth", header: "Date of Birth", width: 13, note: "DD/MM/YYYY" },
  { key: "className", header: "Class*", width: 9 },
  { key: "section", header: "Section*", width: 9 },
  { key: "rollNumber", header: "Roll No", width: 8 },
  { key: "fatherName", header: "Father Name", width: 18 },
  { key: "fatherMobile", header: "Father Mobile", width: 14 },
  { key: "motherName", header: "Mother Name", width: 18 },
  { key: "motherMobile", header: "Mother Mobile", width: 14 },
  { key: "guardianName", header: "Guardian Name", width: 16, note: "Only if not father/mother" },
  { key: "guardianMobile", header: "Guardian Mobile", width: 14 },
  { key: "bloodGroup", header: "Blood Group", width: 10 },
  { key: "address", header: "Address", width: 28 },
  { key: "city", header: "City", width: 12 },
  { key: "state", header: "State", width: 12 },
  { key: "pincode", header: "PIN Code", width: 9 },
  { key: "admissionDate", header: "Admission Date", width: 13, note: "DD/MM/YYYY · blank = today" },
];

type ParsedStudent = {
  admissionNo: string | null;
  firstName: string;
  lastName: string | null;
  gender: "male" | "female" | "other" | null;
  dateOfBirth: string | null;
  bloodGroup: (typeof BLOOD_GROUPS)[number] | null;
  sectionId: string | null;
  sectionLabel: string | null;
  rollNumber: number | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  admissionDate: string | null;
  guardians: { relation: "father" | "mother" | "guardian"; name: string; mobile: string }[];
};
export type StudentCheck = CheckedRow<ParsedStudent>;

type SectionIndex = { byKey: Map<string, { id: string; label: string }>; byClass: Map<string, { id: string; label: string }[]>; classNames: string[] };

async function sectionIndex(tx: Tx, schoolId: string, sessionId: string): Promise<SectionIndex> {
  const rows = await tx
    .select({ id: sections.id, name: sections.name, className: classes.name, short: classes.shortName })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const byKey = new Map<string, { id: string; label: string }>();
  const byClass = new Map<string, { id: string; label: string }[]>();
  const classNames: string[] = [];
  for (const r of rows) {
    const s = { id: r.id, label: `${r.short}-${r.name}` };
    for (const k of new Set([classKey(r.className), classKey(r.short)])) {
      byKey.set(`${k}|${r.name.toLowerCase()}`, s);
      byClass.set(k, [...(byClass.get(k) ?? []), s]);
    }
    if (!classNames.includes(r.className)) classNames.push(r.className);
  }
  return { byKey, byClass, classNames };
}

function resolveSection(idx: SectionIndex, className: string, section: string, combined: string): { found?: { id: string; label: string }; error?: string; blank?: boolean } {
  let cls = className.trim();
  let sec = section.trim();
  if (!cls && combined.trim()) {
    const whole = classKey(combined);
    if (idx.byClass.has(whole)) cls = combined;
    else {
      const m = /^(.*?)[\s\-/]*([A-Za-z])$/.exec(combined.trim());
      if (m) {
        cls = m[1];
        sec = m[2];
      } else cls = combined;
    }
  }
  if (!cls && !sec) return { blank: true };
  if (!cls) return { error: "Class is missing" };
  // "6A" typed in the class column
  if (!sec && !idx.byClass.has(classKey(cls))) {
    const m = /^(.*?)[\s\-/]*([A-Za-z])$/.exec(cls);
    if (m && idx.byClass.has(classKey(m[1]))) {
      cls = m[1];
      sec = m[2];
    }
  }
  const list = idx.byClass.get(classKey(cls));
  if (!list) return { error: `No class “${cls}” this year` };
  if (!sec) return list.length === 1 ? { found: list[0] } : { error: `Which section of ${cls}? (${list.map((l) => l.label).join(", ")})` };
  const found = idx.byKey.get(`${classKey(cls)}|${sec.toLowerCase()}`);
  return found ? { found } : { error: `No section ${sec.toUpperCase()} in ${cls} (has ${list.map((l) => l.label).join(", ")})` };
}

function splitName(full: string) {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

/** Check every row against the school's data; nothing is written. */
export async function checkStudentRows(tx: Tx, schoolId: string, sessionId: string, rows: RawRow[]): Promise<StudentCheck[]> {
  if (rows.length > MAX_IMPORT_ROWS) throw Errors.validation(`Import up to ${MAX_IMPORT_ROWS} rows at a time.`);
  const idx = await sectionIndex(tx, schoolId, sessionId);

  const admNos = rows.map((r) => (r.values.admissionNo ?? "").trim()).filter(Boolean);
  const existingAdm = admNos.length
    ? new Map((await tx.select({ no: students.admissionNo, firstName: students.firstName, lastName: students.lastName }).from(students).where(and(eq(students.schoolId, schoolId), inArray(students.admissionNo, admNos)))).map((s) => [s.no, fullName(s)]))
    : new Map<string, string>();

  // Siblings already at the school: parents' mobiles that are already linked here.
  const allMobiles = new Set<string>();
  for (const r of rows) for (const f of ["fatherMobile", "motherMobile", "guardianMobile"]) {
    const m = normalizeMobile(r.values[f] ?? "");
    if (m) allMobiles.add(m);
  }
  const existingKids = new Map<string, string[]>();
  if (allMobiles.size) {
    const kids = await tx
      .select({ mobile: users.mobile, studentId: students.id, firstName: students.firstName, lastName: students.lastName })
      .from(guardianLinks)
      .innerJoin(users, eq(users.id, guardianLinks.userId))
      .innerJoin(students, eq(students.id, guardianLinks.studentId))
      .where(and(eq(guardianLinks.schoolId, schoolId), isNull(guardianLinks.closedAt), inArray(users.mobile, [...allMobiles]), isNull(students.deletedAt)));
    const labels = await currentClassLabels(tx, schoolId, kids.map((k) => k.studentId));
    for (const k of kids) {
      const label = labels.get(k.studentId)?.label;
      existingKids.set(k.mobile!, [...(existingKids.get(k.mobile!) ?? []), `${fullName(k)}${label ? ` (${label})` : ""}`]);
    }
  }

  // Roll numbers already taken in this session's sections.
  const takenRolls = new Map<string, Map<number, string>>();
  const sectionIds = [...new Set([...idx.byKey.values()].map((x) => x.id))];
  if (sectionIds.length) {
    const held = await tx
      .select({ sectionId: enrollments.sectionId, roll: enrollments.rollNumber, firstName: students.firstName, lastName: students.lastName })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(inArray(enrollments.sectionId, sectionIds), eq(enrollments.status, "active")));
    for (const h of held) {
      if (h.roll == null) continue;
      const m = takenRolls.get(h.sectionId) ?? new Map<number, string>();
      m.set(h.roll, fullName(h));
      takenRolls.set(h.sectionId, m);
    }
  }

  const seenAdm = new Map<string, number>();
  const mobileLines = new Map<string, number[]>();
  const rollsBySection = new Map<string, Map<number, number>>();
  const out: StudentCheck[] = rows.map((row) => {
    const v = (k: string) => (row.values[k] ?? "").trim();
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const notes: string[] = [];

    let firstName = v("firstName");
    let lastName: string | null = v("lastName") || null;
    if (!firstName && v("fullName")) ({ firstName, lastName } = splitName(v("fullName")));
    if (!firstName) errors.push({ field: "firstName", message: "Name is missing" });
    const isExample =
      firstName.toLowerCase() === STUDENT_EXAMPLE.firstName.toLowerCase() &&
      (lastName ?? "").toLowerCase() === STUDENT_EXAMPLE.lastName.toLowerCase() &&
      normalizeMobile(v("fatherMobile")) === STUDENT_EXAMPLE.fatherMobile;
    if (isExample) errors.push({ field: "firstName", message: EXAMPLE_ROW });

    const admissionNo = v("admissionNo") || null;
    if (admissionNo) {
      if (existingAdm.has(admissionNo)) errors.push({ field: "admissionNo", message: `${admissionNo} already belongs to ${existingAdm.get(admissionNo)}` });
      const first = seenAdm.get(admissionNo);
      if (first) errors.push({ field: "admissionNo", message: `Same admission no. as row ${first}` });
      else seenAdm.set(admissionNo, row.line);
    }

    const gender = parseGender(v("gender"));
    if (gender === undefined) errors.push({ field: "gender", message: `“${v("gender")}” — use Male or Female` });

    const dob = v("dateOfBirth") ? parseDate(v("dateOfBirth")) : null;
    if (v("dateOfBirth") && !dob) errors.push({ field: "dateOfBirth", message: `“${v("dateOfBirth")}” is not a date — use DD/MM/YYYY` });
    else if (dob) {
      const age = Number(todayISO().slice(0, 4)) - Number(dob.slice(0, 4));
      if (dob >= todayISO() || age < 1 || age > 30) errors.push({ field: "dateOfBirth", message: "Check the date of birth — the age looks wrong" });
    }
    const admissionDate = v("admissionDate") ? parseDate(v("admissionDate")) : null;
    if (v("admissionDate") && !admissionDate) errors.push({ field: "admissionDate", message: `“${v("admissionDate")}” is not a date` });

    const blood = parseBloodGroup(v("bloodGroup"));
    if (blood === undefined) warnings.push({ field: "bloodGroup", message: `Blood group “${v("bloodGroup")}” not recognised — it will be left blank` });

    const sec = resolveSection(idx, v("className"), v("section"), v("classSection"));
    if (sec.error) errors.push({ field: sec.error.startsWith("Which section") || sec.error.startsWith("No section") ? "section" : "className", message: sec.error });
    if (sec.blank) warnings.push({ field: "className", message: "No class given — the student will be added without a class" });

    let rollNumber: number | null = null;
    if (v("rollNumber")) {
      rollNumber = Number(v("rollNumber"));
      if (!Number.isInteger(rollNumber) || rollNumber < 1 || rollNumber > 999) {
        errors.push({ field: "rollNumber", message: `“${v("rollNumber")}” is not a roll number` });
        rollNumber = null;
      } else if (sec.found) {
        const m = rollsBySection.get(sec.found.id) ?? new Map<number, number>();
        const holder = takenRolls.get(sec.found.id)?.get(rollNumber);
        if (holder) {
          warnings.push({ field: "rollNumber", message: `Roll no. ${rollNumber} is already ${holder}'s in ${sec.found.label} — this student will be numbered after the others` });
          rollNumber = null;
        } else if (m.has(rollNumber)) warnings.push({ field: "rollNumber", message: `Roll no. ${rollNumber} also on row ${m.get(rollNumber)} — it will be numbered after the others` });
        else m.set(rollNumber, row.line);
        rollsBySection.set(sec.found.id, m);
      }
    }

    const pincode = v("pincode").replace(/\s/g, "");
    if (pincode && !/^\d{6}$/.test(pincode)) warnings.push({ field: "pincode", message: "PIN code should have 6 digits — it will be left blank" });

    const guardians: ParsedStudent["guardians"] = [];
    const mobilesHere = new Set<string>();
    for (const [rel, nameKey, mobileKey] of [
      ["father", "fatherName", "fatherMobile"],
      ["mother", "motherName", "motherMobile"],
      ["guardian", "guardianName", "guardianMobile"],
    ] as const) {
      const name = v(nameKey);
      const raw = v(mobileKey);
      if (!raw) continue;
      const mobile = normalizeMobile(raw);
      if (!mobile) {
        errors.push({ field: mobileKey, message: `“${raw}” is not a valid 10-digit mobile number` });
        continue;
      }
      if (EXAMPLE_MOBILES.has(mobile)) {
        if (!isExample) errors.push({ field: mobileKey, message: exampleNumber(mobile) });
        continue;
      }
      if (mobilesHere.has(mobile)) {
        errors.push({ field: mobileKey, message: "Same mobile number as the other parent — keep it once" });
        continue;
      }
      mobilesHere.add(mobile);
      const fallback = rel === "guardian" ? "Guardian" : `${firstName}'s ${rel}`;
      guardians.push({ relation: rel, name: name.length >= 2 ? name : fallback, mobile });
      if (!name) warnings.push({ field: nameKey, message: `No ${rel === "guardian" ? "guardian" : rel + "'s"} name — they can add it in the app` });
      mobileLines.set(mobile, [...(mobileLines.get(mobile) ?? []), row.line]);
      const kids = existingKids.get(mobile);
      if (kids?.length) notes.push(`Sibling of ${kids.join(", ")} — same ${rel === "guardian" ? "guardian" : rel} login`);
    }
    if (!guardians.length && !isExample) warnings.push({ field: "fatherMobile", message: "No parent mobile — parents won't be able to sign in until one is added" });

    const parsed: ParsedStudent | null = errors.length
      ? null
      : {
          admissionNo,
          firstName,
          lastName,
          gender: gender ?? null,
          dateOfBirth: dob,
          bloodGroup: blood ?? null,
          sectionId: sec.found?.id ?? null,
          sectionLabel: sec.found?.label ?? null,
          rollNumber,
          addressLine: v("address") || null,
          city: v("city") || null,
          state: v("state") || null,
          pincode: /^\d{6}$/.test(pincode) ? pincode : null,
          admissionDate,
          guardians,
        };
    return { line: row.line, values: row.values, parsed, errors, warnings, notes };
  });

  // Brothers and sisters in the same file share one parent login.
  const siblingLines = new Map<number, Set<number>>();
  for (const lines of mobileLines.values()) {
    if (lines.length < 2) continue;
    for (const l of lines) {
      const set = siblingLines.get(l) ?? new Set<number>();
      for (const o of lines) if (o !== l) set.add(o);
      siblingLines.set(l, set);
    }
  }
  for (const r of out) {
    const others = siblingLines.get(r.line);
    if (others?.size) r.notes.push(`Sibling of row${others.size > 1 ? "s" : ""} ${[...others].sort((a, b) => a - b).join(", ")} in this file — one parent login`);
  }
  return out;
}

export function summarize<T>(rows: CheckedRow<T>[]) {
  return {
    total: rows.length,
    ready: rows.filter((r) => !r.errors.length).length,
    withErrors: rows.filter((r) => r.errors.length).length,
    withWarnings: rows.filter((r) => !r.errors.length && r.warnings.length).length,
    siblings: rows.filter((r) => r.notes.some((n) => n.startsWith("Sibling"))).length,
  };
}

/**
 * Import the rows that passed every check, in one transaction: profiles,
 * class placement, parent accounts (one per mobile — siblings share it).
 */
export async function commitStudentRows(tx: Tx, actor: AcademicActor, sessionId: string, rows: RawRow[], opts: { notifyParents: boolean; skipErrors: boolean }) {
  const session = await getSession(tx, actor.schoolId, sessionId);
  if (!session) throw Errors.notFound("Academic session");
  if (session.status === "closed") throw Errors.sessionClosed();
  const checked = await checkStudentRows(tx, actor.schoolId, sessionId, rows);
  const bad = checked.filter((r) => r.errors.length);
  if (bad.length && !opts.skipErrors) throw Errors.validation(`${bad.length} row${bad.length === 1 ? " has" : "s have"} problems. Fix them or choose to skip them.`);
  const good = checked.filter((r) => r.parsed);
  if (!good.length) throw Errors.validation("There are no rows ready to import.");

  // Rows with a roll number first, so automatic numbers follow the given ones.
  good.sort((a, b) => (a.parsed!.rollNumber == null ? 1 : 0) - (b.parsed!.rollNumber == null ? 1 : 0) || (a.parsed!.rollNumber ?? 0) - (b.parsed!.rollNumber ?? 0));
  let parentsCreated = 0;
  const accounts = new Set<string>();
  const placed = new Set<string>();
  let next = await suggestAdmissionNo(tx, actor.schoolId);
  const m = /^(.*?)(\d+)$/.exec(next);
  const taken = new Set(good.map((r) => r.parsed!.admissionNo).filter(Boolean));
  const nextAdmissionNo = () => {
    if (!m) return null;
    while (taken.has(next)) next = `${m[1]}${String(Number(/(\d+)$/.exec(next)![1]) + 1).padStart(m[2].length, "0")}`;
    const out = next;
    taken.add(out);
    return out;
  };
  const rollsUsed = new Map<string, Set<number>>();
  for (const r of good) {
    const p = r.parsed!;
    let roll = p.rollNumber;
    if (roll != null && p.sectionId) {
      const used = rollsUsed.get(p.sectionId) ?? new Set<number>();
      if (used.has(roll)) roll = null;
      else used.add(roll);
      rollsUsed.set(p.sectionId, used);
    }
    const res = await admitStudent(
      tx,
      actor,
      {
        admissionNo: p.admissionNo ?? nextAdmissionNo(),
        firstName: p.firstName,
        lastName: p.lastName,
        gender: p.gender,
        dateOfBirth: p.dateOfBirth,
        bloodGroup: p.bloodGroup,
        addressLine: p.addressLine,
        city: p.city,
        state: p.state,
        pincode: p.pincode,
        admissionDate: p.admissionDate,
        sectionId: p.sectionId,
        rollNumber: roll,
        guardians: p.guardians,
      },
      { silent: true, notifyParents: opts.notifyParents },
    );
    parentsCreated += res.parentsCreated;
    for (const g of p.guardians) accounts.add(g.mobile);
    if (p.sectionId) placed.add(p.sectionId);
  }
  const summary = { imported: good.length, skipped: bad.length, parentsCreated, parentLogins: accounts.size, sections: placed.size };
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "student.imported",
    entity: "student",
    summary: `Imported ${summary.imported} student${summary.imported === 1 ? "" : "s"} from Excel into ${session.name} · ${summary.parentLogins} parent login${summary.parentLogins === 1 ? "" : "s"} (${parentsCreated} new)${bad.length ? ` · ${bad.length} row${bad.length === 1 ? "" : "s"} skipped` : ""}`,
    after: summary,
    ip: actor.ip,
  });
  return summary;
}

/* ======================================================================== staff */

export const STAFF_FIELDS: Record<string, string[]> = {
  name: ["fullname", "staffname", "teachername", "employeename", "name"],
  mobile: ["mobileno", "phone", "phoneno", "contactno", "contact", "whatsapp", "mobile"],
  email: ["emailid", "mail", "email"],
  employeeNo: ["empno", "employeeid", "empid", "staffid", "employeecode", "empcode", "employeeno", "employeenumber"],
  designation: ["post", "position", "designation"],
  department: ["dept", "department"],
  qualifications: ["qualification", "education", "qualifications"],
  joiningDate: ["doj", "dateofjoining", "joiningdate"],
  gender: ["sex", "gender"],
  role: ["roles", "accessrole", "role"],
};

export const STAFF_TEMPLATE_COLUMNS: { key: string; header: string; width: number; note?: string }[] = [
  { key: "name", header: "Full Name*", width: 22 },
  { key: "mobile", header: "Mobile*", width: 13, note: "They sign in with this number" },
  { key: "email", header: "Email", width: 24 },
  { key: "employeeNo", header: "Employee No", width: 12, note: "Blank = automatic" },
  { key: "designation", header: "Designation", width: 16, note: "Blank = Teacher" },
  { key: "department", header: "Department", width: 14 },
  { key: "qualifications", header: "Qualifications", width: 18 },
  { key: "joiningDate", header: "Joining Date", width: 12, note: "DD/MM/YYYY" },
  { key: "gender", header: "Gender", width: 9 },
  { key: "role", header: "Role", width: 16, note: "Blank = Teacher" },
];

type ParsedStaff = { name: string; mobile: string; email: string | null; employeeNo: string | null; designation: string; department: string | null; qualifications: string | null; joiningDate: string | null; gender: "male" | "female" | "other" | null; roleId: string | null };
export type StaffCheck = CheckedRow<ParsedStaff>;

export async function checkStaffRows(tx: Tx, schoolId: string, rows: RawRow[]): Promise<StaffCheck[]> {
  if (rows.length > MAX_IMPORT_ROWS) throw Errors.validation(`Import up to ${MAX_IMPORT_ROWS} rows at a time.`);
  const roleRows = await tx.select({ id: roles.id, name: roles.name, systemKey: roles.systemKey }).from(roles).where(eq(roles.schoolId, schoolId));
  const roleByName = new Map(roleRows.map((r) => [norm(r.name), r]));
  const teacherRole = roleRows.find((r) => r.systemKey === "teacher") ?? null;
  const mobiles = rows.map((r) => normalizeMobile(r.values.mobile ?? "")).filter((m): m is string => !!m);
  const onStaff = mobiles.length
    ? new Map(
        (
          await tx
            .select({ mobile: users.mobile, name: users.name, status: staff.status })
            .from(staff)
            .innerJoin(users, eq(users.id, staff.userId))
            .where(and(eq(staff.schoolId, schoolId), isNull(staff.deletedAt), inArray(users.mobile, mobiles)))
        ).map((r) => [r.mobile!, r]),
      )
    : new Map<string, { name: string; status: string }>();
  const empNos = rows.map((r) => (r.values.employeeNo ?? "").trim()).filter(Boolean);
  const takenEmp = empNos.length ? new Set((await tx.select({ no: staff.employeeNo }).from(staff).where(and(eq(staff.schoolId, schoolId), inArray(staff.employeeNo, empNos)))).map((r) => r.no)) : new Set<string>();

  const seenMobile = new Map<string, number>();
  const seenEmp = new Map<string, number>();
  return rows.map((row) => {
    const v = (k: string) => (row.values[k] ?? "").trim();
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const notes: string[] = [];
    const name = v("name");
    if (name.length < 2) errors.push({ field: "name", message: "Name is missing" });
    const mobile = normalizeMobile(v("mobile"));
    if (!v("mobile")) errors.push({ field: "mobile", message: "Mobile number is missing — it is their login" });
    else if (!mobile) errors.push({ field: "mobile", message: `“${v("mobile")}” is not a valid 10-digit mobile number` });
    else if (mobile === STAFF_EXAMPLE.mobile && name.toLowerCase() === STAFF_EXAMPLE.name.toLowerCase()) errors.push({ field: "name", message: EXAMPLE_ROW });
    else if (EXAMPLE_MOBILES.has(mobile)) errors.push({ field: "mobile", message: exampleNumber(mobile) });
    else {
      const here = onStaff.get(mobile);
      if (here) errors.push({ field: "mobile", message: `${here.name} is already on your staff list${here.status === "inactive" ? " (deactivated)" : ""}` });
      const first = seenMobile.get(mobile);
      if (first) errors.push({ field: "mobile", message: `Same mobile as row ${first}` });
      else seenMobile.set(mobile, row.line);
    }
    const email = v("email").toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push({ field: "email", message: `“${v("email")}” is not an email address` });
    const employeeNo = v("employeeNo") || null;
    if (employeeNo) {
      if (takenEmp.has(employeeNo)) errors.push({ field: "employeeNo", message: `${employeeNo} is already used` });
      const first = seenEmp.get(employeeNo);
      if (first) errors.push({ field: "employeeNo", message: `Same employee no. as row ${first}` });
      else seenEmp.set(employeeNo, row.line);
    }
    const gender = parseGender(v("gender"));
    if (gender === undefined) errors.push({ field: "gender", message: `“${v("gender")}” — use Male or Female` });
    const joiningDate = v("joiningDate") ? parseDate(v("joiningDate")) : null;
    if (v("joiningDate") && !joiningDate) errors.push({ field: "joiningDate", message: `“${v("joiningDate")}” is not a date` });
    let roleId: string | null = teacherRole?.id ?? null;
    if (v("role")) {
      const r = roleByName.get(norm(v("role")));
      if (!r) errors.push({ field: "role", message: `No role called “${v("role")}” (${roleRows.map((x) => x.name).join(", ")})` });
      else roleId = r.id;
    } else notes.push(`Role: ${teacherRole?.name ?? "none"}`);
    const parsed: ParsedStaff | null = errors.length
      ? null
      : {
          name,
          mobile: mobile!,
          email: email || null,
          employeeNo,
          designation: v("designation") || "Teacher",
          department: v("department") || null,
          qualifications: v("qualifications") || null,
          joiningDate,
          gender: gender ?? null,
          roleId,
        };
    return { line: row.line, values: row.values, parsed, errors, warnings, notes };
  });
}

export async function commitStaffRows(tx: Tx, actor: AcademicActor, rows: RawRow[], opts: { notify: boolean; skipErrors: boolean }) {
  const checked = await checkStaffRows(tx, actor.schoolId, rows);
  const bad = checked.filter((r) => r.errors.length);
  if (bad.length && !opts.skipErrors) throw Errors.validation(`${bad.length} row${bad.length === 1 ? " has" : "s have"} problems. Fix them or choose to skip them.`);
  const good = checked.filter((r) => r.parsed);
  if (!good.length) throw Errors.validation("There are no rows ready to import.");
  let next = await suggestEmployeeNo(tx, actor.schoolId);
  const taken = new Set(good.map((r) => r.parsed!.employeeNo).filter(Boolean));
  const nextEmp = () => {
    const m = /^(.*?)(\d+)$/.exec(next)!;
    while (taken.has(next)) next = `${m[1]}${String(Number(/(\d+)$/.exec(next)![1]) + 1).padStart(m[2].length, "0")}`;
    taken.add(next);
    return next;
  };
  let reused = 0;
  for (const r of good) {
    const p = r.parsed!;
    const res = await addStaff(
      tx,
      actor,
      { ...p, employeeNo: p.employeeNo ?? nextEmp(), roleIds: p.roleId ? [p.roleId] : [] },
      { notify: opts.notify, silent: true },
    );
    if (res.reusedAccount) reused++;
  }
  const summary = { imported: good.length, skipped: bad.length, existingAccounts: reused };
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "staff.imported",
    entity: "staff",
    summary: `Imported ${good.length} staff member${good.length === 1 ? "" : "s"} from Excel${bad.length ? ` · ${bad.length} skipped` : ""}`,
    after: summary,
    ip: actor.ip,
  });
  return summary;
}

/* ================================================================== templates */

const BRAND = "FF4F46E5";

function styleHeader(ws: ExcelJS.Worksheet, columns: { header: string; width: number; note?: string }[]) {
  ws.columns = columns.map((c) => ({ header: c.header, width: c.width }));
  const head = ws.getRow(1);
  head.height = 22;
  head.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.alignment = { vertical: "middle" };
    const note = columns[i - 1]?.note;
    if (note) cell.note = note;
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

function listValidation(ws: ExcelJS.Worksheet, col: number, values: string[], rows = 500) {
  if (!values.length) return;
  const formula = `"${values.join(",").slice(0, 250)}"`;
  for (let r = 2; r <= rows + 1; r++) ws.getCell(r, col).dataValidation = { type: "list", allowBlank: true, formulae: [formula], showErrorMessage: false };
}

function instructions(wb: ExcelJS.Workbook, lines: string[]) {
  const ws = wb.addWorksheet("Instructions");
  ws.getColumn(1).width = 100;
  ws.addRow(["How to fill this sheet"]).font = { bold: true, size: 14 };
  for (const l of lines) ws.addRow([l]).alignment = { wrapText: true };
}

export async function studentTemplate(tx: Tx, schoolId: string, sessionId: string) {
  const idx = await sectionIndex(tx, schoolId, sessionId);
  const session = await getSession(tx, schoolId, sessionId);
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  const ws = wb.addWorksheet("Students");
  styleHeader(ws, STUDENT_TEMPLATE_COLUMNS);
  const sampleClass = idx.classNames[Math.min(5, idx.classNames.length - 1)] ?? "Class 6";
  ws.addRow(["", STUDENT_EXAMPLE.firstName, STUDENT_EXAMPLE.lastName, "Male", "21/08/2014", sampleClass, "A", "", "Rajesh Sharma", STUDENT_EXAMPLE.fatherMobile, "Sunita Sharma", STUDENT_EXAMPLE.motherMobile, "", "", "B+", "12, MG Road", "Lucknow", "Uttar Pradesh", "226001", ""]).font = {
    italic: true,
    color: { argb: "FF94A3B8" },
  };
  const col = (k: string) => STUDENT_TEMPLATE_COLUMNS.findIndex((c) => c.key === k) + 1;
  listValidation(ws, col("gender"), ["Male", "Female", "Other"]);
  listValidation(ws, col("className"), idx.classNames);
  listValidation(ws, col("section"), [...new Set([...idx.byKey.keys()].map((k) => k.split("|")[1].toUpperCase()))].sort());
  listValidation(ws, col("bloodGroup"), [...BLOOD_GROUPS]);
  instructions(wb, [
    `Fill one row per student for ${session?.name ?? "this session"}. Delete the grey example row first.`,
    "Required: First Name, Class and Section. Everything else can be added later.",
    "Class can be written as 6, VI, Class 6 or 6th. Section is a letter (A, B…). You may also write 6-A in the Class column.",
    "Dates: DD/MM/YYYY (21/08/2014). Mobile numbers: 10 digits; +91 or a leading 0 is fine.",
    "Parents sign in to the app with their mobile number. Brothers and sisters with the same parent mobile share one login automatically.",
    "Admission No: leave blank and the school's next numbers are used.",
    "You'll see every row checked before anything is saved, and can fix mistakes on screen.",
  ]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function staffTemplate(tx: Tx, schoolId: string) {
  const roleRows = await tx.select({ name: roles.name }).from(roles).where(eq(roles.schoolId, schoolId)).orderBy(asc(roles.name));
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  const ws = wb.addWorksheet("Staff");
  styleHeader(ws, STAFF_TEMPLATE_COLUMNS);
  ws.addRow([STAFF_EXAMPLE.name, STAFF_EXAMPLE.mobile, "meena@example.com", "", "TGT", "Science", "M.Sc., B.Ed.", "01/07/2019", "Female", "Teacher"]).font = { italic: true, color: { argb: "FF94A3B8" } };
  const col = (k: string) => STAFF_TEMPLATE_COLUMNS.findIndex((c) => c.key === k) + 1;
  listValidation(ws, col("gender"), ["Male", "Female", "Other"]);
  listValidation(ws, col("role"), roleRows.map((r) => r.name));
  instructions(wb, [
    "One row per staff member. Delete the grey example row first.",
    "Required: Full Name and Mobile. Staff sign in to the Teacher app with this mobile number (OTP).",
    "Role decides what they can do; leave blank for Teacher. You can change roles later in Roles & permissions.",
    "Someone who already uses VPS at another school keeps one login for both.",
  ]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ===================================================================== export */

export async function studentsWorkbook(
  rows: { admissionNo: string; name: string; gender: string | null; dateOfBirth: string | null; classLabel: string | null; rollNumber: number | null; status: string; guardians: { relation: string; name: string; mobile: string | null }[] }[],
  title: string,
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VPS School ERP";
  const ws = wb.addWorksheet("Students");
  const cols = [
    { header: "Admission No", width: 14 },
    { header: "Name", width: 24 },
    { header: "Class", width: 8 },
    { header: "Roll No", width: 8 },
    { header: "Gender", width: 9 },
    { header: "Date of Birth", width: 13 },
    { header: "Status", width: 9 },
    { header: "Father", width: 20 },
    { header: "Father Mobile", width: 13 },
    { header: "Mother", width: 20 },
    { header: "Mother Mobile", width: 13 },
    { header: "Guardian", width: 20 },
    { header: "Guardian Mobile", width: 13 },
  ];
  styleHeader(ws, cols);
  for (const r of rows) {
    const g = (rel: string) => r.guardians.find((x) => x.relation === rel);
    ws.addRow([
      r.admissionNo,
      r.name,
      r.classLabel ?? "",
      r.rollNumber ?? "",
      r.gender ? r.gender[0].toUpperCase() + r.gender.slice(1) : "",
      r.dateOfBirth ? r.dateOfBirth.split("-").reverse().join("/") : "",
      r.status[0].toUpperCase() + r.status.slice(1),
      g("father")?.name ?? "",
      g("father")?.mobile ?? "",
      g("mother")?.name ?? "",
      g("mother")?.mobile ?? "",
      g("guardian")?.name ?? "",
      g("guardian")?.mobile ?? "",
    ]);
  }
  ws.autoFilter = { from: "A1", to: { row: 1, column: cols.length } };
  wb.title = title;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
