import {
  AdmissionNo,
  BLOOD_GROUPS,
  CATEGORIES,
  type Gender,
  type ImportIssue,
  type ImportRow,
  type ImportSummary,
  formatPhone,
  normalizePhone,
  sectionLabel,
} from "@erp/contracts";
import type { Tx } from "../db/db.module";
import type { Admission } from "./students.service";
import type { NewStaff } from "./staff.service";
import { type Column, type RawRow, classKey, norm, parseBloodGroup, parseDate, parseGender } from "./excel";
import { currentClassLabels } from "./guardians";

/*
 * What an import row must be. Every row is checked against the school as it
 * is now (sections of this year, admission and employee numbers, roll
 * numbers, parents already here) and against the other rows of the file.
 * The same checks run again at import, so a preview that has gone stale
 * can't slip anything past them.
 */

export type ImportField = Column & { key: string; required?: boolean; list?: string[] };
type Checked<T> = ImportRow & { parsed: T | null };

/**
 * The grey example rows shipped in the templates. Offices often forget to
 * delete them, and importing one would admit a pretend child with a made-up
 * parent number, so those rows and numbers are refused.
 */
export const STUDENT_EXAMPLE = { name: "Aarav Sharma", fatherMobile: "98765 43210", motherMobile: "98765 43211" } as const;
export const STAFF_EXAMPLE = { name: "Meena Verma", mobile: "98123 45678" } as const;
const EXAMPLE_PHONES = new Set([STUDENT_EXAMPLE.fatherMobile, STUDENT_EXAMPLE.motherMobile, STAFF_EXAMPLE.mobile].map((p) => normalizePhone(p)!));
const EXAMPLE_ROW = "This is the grey example row from the template. Delete it from your file.";
const exampleNumber = (phone: string) => `${formatPhone(phone)} is the template's example number. Enter the real one.`;

const issue = (field: string | null, message: string): ImportIssue => ({ field, message });
const tooLong = (label: string, max: number) => `${label} is longer than ${max} characters.`;

export function summarize(rows: ImportRow[]): ImportSummary {
  return {
    total: rows.length,
    ready: rows.filter((r) => !r.errors.length).length,
    withErrors: rows.filter((r) => r.errors.length).length,
    withWarnings: rows.filter((r) => !r.errors.length && r.warnings.length).length,
    siblings: rows.filter((r) => r.notes.some((n) => n.startsWith("Sibling"))).length,
  };
}

/* ================================================================ students */

export const STUDENT_FIELDS: ImportField[] = [
  { key: "admissionNo", header: "Admission No", width: 14, note: "Leave blank to number them automatically (e.g. 2026/0042)." },
  { key: "name", header: "Student Name*", width: 22, required: true },
  { key: "gender", header: "Gender", width: 9, note: "Boy or Girl (Male / Female also work).", list: ["Boy", "Girl", "Other"] },
  { key: "dateOfBirth", header: "Date of Birth", width: 13, note: "DD/MM/YYYY" },
  { key: "className", header: "Class*", width: 10, required: true, note: "As in Classes: 6, Class 6, VI, Nursery, LKG… (6A also works)." },
  { key: "section", header: "Section", width: 9, note: "A, B… Blank is fine when the class has one section." },
  { key: "rollNo", header: "Roll No", width: 8, note: "Blank: numbered after the others." },
  { key: "fatherName", header: "Father Name", width: 20 },
  { key: "fatherMobile", header: "Father Mobile", width: 14, note: "10 digits. Parents sign in to the app with this number." },
  { key: "motherName", header: "Mother Name", width: 20 },
  { key: "motherMobile", header: "Mother Mobile", width: 14 },
  { key: "guardianName", header: "Guardian Name", width: 18, note: "Only when it isn't the father or mother." },
  { key: "guardianMobile", header: "Guardian Mobile", width: 14 },
  { key: "bloodGroup", header: "Blood Group", width: 11, list: [...BLOOD_GROUPS] },
  { key: "category", header: "Category", width: 11, list: [...CATEGORIES] },
  { key: "religion", header: "Religion", width: 12 },
  { key: "motherTongue", header: "Mother Tongue", width: 13 },
  { key: "address", header: "Address", width: 30 },
  { key: "city", header: "City", width: 12 },
  { key: "state", header: "State", width: 12 },
  { key: "pincode", header: "PIN Code", width: 9 },
  { key: "admissionDate", header: "Admission Date", width: 14, note: "DD/MM/YYYY. Blank: today." },
  { key: "previousSchool", header: "Previous School", width: 22 },
];

/** Columns a school's own file may have instead of ours: kept and shown as they came. */
const STUDENT_EXTRA: Record<string, { after: string; field: ImportField }> = {
  firstName: { after: "name", field: { key: "firstName", header: "First Name", width: 14 } },
  lastName: { after: "firstName", field: { key: "lastName", header: "Last Name", width: 14 } },
  classSection: { after: "section", field: { key: "classSection", header: "Class & Section", width: 12 } },
};
/** A needed column that another one stands in for. */
const STANDS_IN: Record<string, string> = { name: "firstName", className: "classSection" };

/**
 * The columns to show for a file: ours that it has, the needed ones (so a
 * missing value can be typed in), and its own stand-ins where they belong.
 */
export function columnsFor(kind: "students" | "staff", present: string[]): ImportField[] {
  const fields = kind === "students" ? STUDENT_FIELDS : STAFF_FIELDS;
  const out: ImportField[] = [];
  const has = new Set(present);
  const add = (key: string) => {
    for (const x of Object.values(STUDENT_EXTRA))
      if (x.after === key && has.has(x.field.key) && kind === "students") {
        out.push(x.field);
        add(x.field.key);
      }
  };
  for (const f of fields) {
    if (has.has(f.key) || (f.required && !has.has(STANDS_IN[f.key] ?? ""))) out.push(f);
    add(f.key);
  }
  return out;
}

/** Other names schools give the same columns (compared without spaces, case or punctuation). */
export const STUDENT_ALIASES: Record<string, string[]> = {
  admissionNo: ["admno", "admissionnumber", "admnumber", "admissionno", "srno", "scholarno", "enrollmentno", "enrolmentno", "regno", "registrationno"],
  name: ["name", "studentname", "nameofstudent", "fullname", "studentsname", "nameofthestudent"],
  firstName: ["fname", "studentfirstname", "firstname"],
  lastName: ["lname", "surname", "studentlastname", "lastname"],
  gender: ["sex", "boygirl", "gender"],
  dateOfBirth: ["dob", "birthdate", "dateofbirth", "birthday"],
  className: ["class", "std", "standard", "grade", "classname"],
  section: ["sec", "div", "division", "section"],
  classSection: ["classsection", "classsec", "classdiv", "classanddivision", "classandsection"],
  rollNo: ["rollno", "roll", "rollnumber"],
  fatherName: ["father", "fathersname", "fathername"],
  fatherMobile: ["fathersmobile", "fatherphone", "fathercontact", "fathermobileno", "fatherphoneno", "fathermobile", "fatherscontactno"],
  motherName: ["mother", "mothersname", "mothername"],
  motherMobile: ["mothersmobile", "motherphone", "mothercontact", "mothermobileno", "motherphoneno", "mothermobile"],
  guardianName: ["guardian", "guardiansname", "parentname", "guardianname"],
  guardianMobile: [
    "guardianmobile",
    "guardianphone",
    "parentmobile",
    "parentphone",
    "mobile",
    "mobileno",
    "phone",
    "phoneno",
    "contactno",
    "contact",
    "whatsapp",
    "whatsappno",
  ],
  bloodGroup: ["blood", "bloodgroup"],
  category: ["caste", "castecategory", "category", "socialcategory"],
  religion: ["religion"],
  motherTongue: ["mothertongue", "language", "homelanguage"],
  address: ["addressline", "residentialaddress", "address", "permanentaddress"],
  city: ["town", "city", "village"],
  state: ["state"],
  pincode: ["pin", "pincode", "postalcode", "zip"],
  admissionDate: ["dateofadmission", "doa", "admissiondate", "admittedon"],
  previousSchool: ["previousschool", "lastschool", "schoolattendedlast", "previousschoolname"],
};

export const STUDENT_TEMPLATE_EXAMPLE: Record<string, string> = {
  name: STUDENT_EXAMPLE.name,
  gender: "Boy",
  dateOfBirth: "14/08/2015",
  className: "6",
  section: "A",
  rollNo: "",
  fatherName: "Rajesh Sharma",
  fatherMobile: STUDENT_EXAMPLE.fatherMobile,
  motherName: "Pooja Sharma",
  motherMobile: STUDENT_EXAMPLE.motherMobile,
  bloodGroup: "B+",
  category: "General",
  address: "12, Shastri Nagar",
  city: "Jaipur",
  state: "Rajasthan",
  pincode: "302016",
};

export type StudentRow = Admission & { sectionLabel: string };

type SectionRef = { id: string; label: string; capacity: number | null };
type SectionIndex = { byKey: Map<string, SectionRef>; byClass: Map<string, SectionRef[]>; classNames: string[] };

async function sectionIndex(tx: Tx, schoolId: string, sessionId: string): Promise<SectionIndex> {
  const rows = await tx.section.findMany({
    where: { schoolId, class: { sessionId } },
    include: { class: { select: { name: true, position: true } } },
    orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
  });
  const byKey = new Map<string, SectionRef>();
  const byClass = new Map<string, SectionRef[]>();
  const classNames: string[] = [];
  for (const r of rows) {
    const s = { id: r.id, label: sectionLabel(r.class.name, r.name), capacity: r.capacity };
    const k = classKey(r.class.name);
    byKey.set(`${k}|${r.name.toLowerCase()}`, s);
    byClass.set(k, [...(byClass.get(k) ?? []), s]);
    if (!classNames.includes(r.class.name)) classNames.push(r.class.name);
  }
  return { byKey, byClass, classNames };
}

function resolveSection(idx: SectionIndex, className: string, section: string, combined: string): { found?: SectionRef; error?: ImportIssue } {
  let cls = className.trim();
  let sec = section.trim();
  if (!cls && combined.trim()) {
    if (idx.byClass.has(classKey(combined))) cls = combined;
    else {
      const m = /^(.*?)[\s\-/]*([A-Za-z])$/.exec(combined.trim());
      if (m) [cls, sec] = [m[1]!, m[2]!];
      else cls = combined;
    }
  }
  if (!cls) return { error: issue("className", "Class is missing.") };
  // "6A" or "6-A" typed in the class column
  if (!sec && !idx.byClass.has(classKey(cls))) {
    const m = /^(.*?)[\s\-/]*([A-Za-z])$/.exec(cls);
    if (m && idx.byClass.has(classKey(m[1]!))) [cls, sec] = [m[1]!, m[2]!];
  }
  const list = idx.byClass.get(classKey(cls));
  if (!list) {
    const known = idx.classNames.length ? ` Classes this year: ${idx.classNames.join(", ")}.` : " Set up this year's classes first.";
    return { error: issue("className", `There's no class "${cls}" this year.${known}`) };
  }
  if (!sec) return list.length === 1 ? { found: list[0] } : { error: issue("section", `Which section of ${cls}? (${list.map((l) => l.label).join(", ")})`) };
  const found = idx.byKey.get(`${classKey(cls)}|${sec.toLowerCase()}`);
  return found ? { found } : { error: issue("section", `There's no section ${sec.toUpperCase()} in ${cls}. It has ${list.map((l) => l.label).join(", ")}.`) };
}

const RELATIONS = [
  ["father", "fatherName", "fatherMobile"],
  ["mother", "motherName", "motherMobile"],
  ["guardian", "guardianName", "guardianMobile"],
] as const;

/** Check every student row against the school; nothing is written. */
export async function checkStudentRows(tx: Tx, schoolId: string, year: { id: string }, today: string, rows: RawRow[]): Promise<Checked<StudentRow>[]> {
  const idx = await sectionIndex(tx, schoolId, year.id);
  const v = (row: RawRow, k: string) => (row.values[k] ?? "").trim();

  const admNos = rows.map((r) => AdmissionNo.safeParse(v(r, "admissionNo"))).flatMap((p) => (p.success ? [p.data] : []));
  const existingAdm = new Map(
    (admNos.length ? await tx.student.findMany({ where: { schoolId, admissionNo: { in: admNos } }, select: { admissionNo: true, name: true } }) : []).map(
      (s) => [s.admissionNo, s.name],
    ),
  );

  // children already here, by a parent's number: brothers and sisters share one sign-in
  const phones = new Set<string>();
  for (const r of rows) for (const [, , key] of RELATIONS) phones.add(normalizePhone(v(r, key)) ?? "");
  phones.delete("");
  const people = phones.size ? await tx.user.findMany({ where: { phone: { in: [...phones] } }, select: { id: true, phone: true, active: true } }) : [];
  const inactive = new Set(people.filter((p) => !p.active).map((p) => p.phone!));
  const links = people.length
    ? await tx.studentGuardian.findMany({
        where: { schoolId, userId: { in: people.map((p) => p.id) } },
        include: { student: { select: { id: true, name: true } }, user: { select: { phone: true } } },
      })
    : [];
  const labels = await currentClassLabels(
    tx,
    schoolId,
    links.map((l) => l.studentId),
  );
  const childrenOf = new Map<string, string[]>();
  for (const l of links) {
    const label = labels.get(l.studentId);
    childrenOf.set(l.user.phone!, [...(childrenOf.get(l.user.phone!) ?? []), `${l.student.name}${label ? ` (${label})` : ""}`]);
  }

  // the same child admitted already (an office re-uploading its file)
  const dobs = [...new Set(rows.map((r) => parseDate(v(r, "dateOfBirth"))).filter((d): d is string => Boolean(d)))];
  const sameBirthday = dobs.length
    ? await tx.student.findMany({
        where: { schoolId, dateOfBirth: { in: dobs.map((d) => new Date(`${d}T00:00:00Z`)) } },
        select: { name: true, admissionNo: true, dateOfBirth: true },
      })
    : [];
  const admitted = new Map(sameBirthday.map((s) => [`${norm(s.name)}|${s.dateOfBirth!.toISOString().slice(0, 10)}`, s]));

  // roll numbers and places already taken in this year's sections
  const sectionIds = [...new Set([...idx.byKey.values()].map((x) => x.id))];
  const enrolled = sectionIds.length
    ? await tx.enrolment.findMany({
        where: { schoolId, sessionId: year.id, sectionId: { in: sectionIds } },
        select: { sectionId: true, rollNo: true, status: true, student: { select: { name: true } } },
      })
    : [];
  const takenRolls = new Map<string, Map<number, string>>();
  const studying = new Map<string, number>();
  for (const e of enrolled) {
    if (e.rollNo != null) takenRolls.set(e.sectionId, (takenRolls.get(e.sectionId) ?? new Map()).set(e.rollNo, e.student.name));
    if (e.status === "studying") studying.set(e.sectionId, (studying.get(e.sectionId) ?? 0) + 1);
  }

  const yearOf = (d: string) => Number(d.slice(0, 4));
  const seenAdm = new Map<string, number>();
  const seenChild = new Map<string, number>();
  const phoneLines = new Map<string, number[]>();
  const rollLines = new Map<string, Map<number, number>>();
  const out = rows.map((row): Checked<StudentRow> => {
    const errors: ImportIssue[] = [];
    const warnings: ImportIssue[] = [];
    const notes: string[] = [];

    let name = v(row, "name").replace(/\s+/g, " ");
    if (!name) name = [v(row, "firstName"), v(row, "lastName")].filter(Boolean).join(" ").replace(/\s+/g, " ");
    if (!name) errors.push(issue("name", "Student name is missing."));
    else if (name.length < 2) errors.push(issue("name", "Enter the full name."));
    else if (name.length > 80) errors.push(issue("name", tooLong("The name", 80)));
    const isExample = norm(name) === norm(STUDENT_EXAMPLE.name) && normalizePhone(v(row, "fatherMobile")) === normalizePhone(STUDENT_EXAMPLE.fatherMobile);
    if (isExample) errors.push(issue("name", EXAMPLE_ROW));

    let admissionNo: string | undefined;
    if (v(row, "admissionNo")) {
      const p = AdmissionNo.safeParse(v(row, "admissionNo"));
      if (!p.success) errors.push(issue("admissionNo", p.error.issues[0]!.message));
      else {
        admissionNo = p.data;
        const holder = existingAdm.get(admissionNo);
        if (holder) errors.push(issue("admissionNo", `${admissionNo} is already ${holder}'s admission number.`));
        const first = seenAdm.get(admissionNo);
        if (first) errors.push(issue("admissionNo", `Same admission number as row ${first}.`));
        else seenAdm.set(admissionNo, row.line);
      }
    }

    const gender = parseGender(v(row, "gender"));
    if (gender === undefined) errors.push(issue("gender", `"${v(row, "gender")}": use Boy or Girl.`));

    const dateOfBirth = parseDate(v(row, "dateOfBirth"));
    if (v(row, "dateOfBirth") && !dateOfBirth) errors.push(issue("dateOfBirth", `"${v(row, "dateOfBirth")}" isn't a date. Use DD/MM/YYYY.`));
    else if (dateOfBirth && (dateOfBirth >= today || yearOf(today) - yearOf(dateOfBirth) < 2 || yearOf(today) - yearOf(dateOfBirth) > 25))
      errors.push(issue("dateOfBirth", "Check the date of birth: the age looks wrong."));
    const admissionDate = parseDate(v(row, "admissionDate"));
    if (v(row, "admissionDate") && !admissionDate) errors.push(issue("admissionDate", `"${v(row, "admissionDate")}" isn't a date. Use DD/MM/YYYY.`));
    else if (admissionDate && admissionDate > today) errors.push(issue("admissionDate", "The admission date is in the future."));

    if (name && dateOfBirth) {
      const key = `${norm(name)}|${dateOfBirth}`;
      const already = admitted.get(key);
      if (already)
        errors.push(
          issue("name", `${already.name}, born on the same day, is already admitted (${already.admissionNo}). Remove this row if it's the same child.`),
        );
      const first = seenChild.get(key);
      if (first) errors.push(issue("name", `Same student as row ${first}.`));
      else seenChild.set(key, row.line);
    }

    const bloodGroup = parseBloodGroup(v(row, "bloodGroup"));
    if (bloodGroup === undefined) warnings.push(issue("bloodGroup", `Blood group "${v(row, "bloodGroup")}" isn't one we know. It will be left blank.`));
    const rawCategory = v(row, "category");
    const category = rawCategory ? (CATEGORIES.find((c) => norm(c) === norm(rawCategory)) ?? rawCategory) : null;
    if (category && category.length > 20) errors.push(issue("category", tooLong("Category", 20)));
    for (const [key, label, max] of [
      ["religion", "Religion", 30],
      ["motherTongue", "Mother tongue", 30],
      ["previousSchool", "Previous school", 120],
    ] as const)
      if (v(row, key).length > max) errors.push(issue(key, tooLong(label, max)));

    const pincode = v(row, "pincode").replace(/\s/g, "");
    if (pincode && !/^\d{6}$/.test(pincode)) warnings.push(issue("pincode", "A PIN code has 6 digits. It will be left out of the address."));
    const address = [v(row, "address"), v(row, "city"), [v(row, "state"), /^\d{6}$/.test(pincode) ? pincode : ""].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", ");
    if (address.length > 300) errors.push(issue("address", tooLong("The address", 300)));

    const sec = resolveSection(idx, v(row, "className"), v(row, "section"), v(row, "classSection"));
    if (sec.error) errors.push(sec.error);

    let rollNo: number | null = null;
    if (v(row, "rollNo")) {
      const n = Number(v(row, "rollNo"));
      if (!Number.isInteger(n) || n < 1 || n > 999) errors.push(issue("rollNo", `"${v(row, "rollNo")}" isn't a roll number.`));
      else if (sec.found) {
        const holder = takenRolls.get(sec.found.id)?.get(n);
        const inFile = rollLines.get(sec.found.id) ?? new Map<number, number>();
        if (holder) warnings.push(issue("rollNo", `Roll number ${n} in ${sec.found.label} is ${holder}'s. This student will be numbered after the others.`));
        else if (inFile.has(n)) warnings.push(issue("rollNo", `Roll number ${n} is also on row ${inFile.get(n)}. This one will be numbered after the others.`));
        else {
          rollNo = n;
          rollLines.set(sec.found.id, inFile.set(n, row.line));
        }
      }
    }

    const guardians: Admission["guardians"] = [];
    const here = new Set<string>();
    for (const [relation, nameKey, phoneKey] of RELATIONS) {
      const raw = v(row, phoneKey);
      if (!raw) {
        if (v(row, nameKey)) warnings.push(issue(phoneKey, `No mobile number for ${v(row, nameKey)}, so they won't be added as a guardian.`));
        continue;
      }
      const phone = normalizePhone(raw);
      if (!phone) {
        errors.push(issue(phoneKey, `"${raw}" isn't a 10-digit mobile number.`));
        continue;
      }
      if (EXAMPLE_PHONES.has(phone)) {
        if (!isExample) errors.push(issue(phoneKey, exampleNumber(phone)));
        continue;
      }
      if (inactive.has(phone)) {
        errors.push(issue(phoneKey, `The account for ${formatPhone(phone)} is switched off. Ask support to switch it on.`));
        continue;
      }
      if (here.has(phone)) {
        errors.push(issue(phoneKey, "Same mobile number as the other parent. Keep it once."));
        continue;
      }
      here.add(phone);
      const given = v(row, nameKey).replace(/\s+/g, " ");
      if (given.length > 80) errors.push(issue(nameKey, tooLong("The name", 80)));
      const fallback = relation === "guardian" ? `${name || "Student"}'s guardian` : `${name || "Student"}'s ${relation}`;
      if (given.length < 2) warnings.push(issue(nameKey, `No ${relation}'s name. They'll show as "${fallback.slice(0, 80)}" until it's added.`));
      guardians.push({ name: given.length >= 2 ? given : fallback.slice(0, 80), phone, relation });
      phoneLines.set(phone, [...(phoneLines.get(phone) ?? []), row.line]);
      const kids = childrenOf.get(phone);
      if (kids?.length) notes.push(`Sibling of ${kids.join(", ")}: same ${relation} sign-in.`);
    }
    if (!guardians.length && !isExample && !errors.some((e) => e.field?.endsWith("Mobile")))
      errors.push(issue("fatherMobile", "Add at least one parent's mobile number. Parents sign in to the app with it."));

    const parsed: StudentRow | null =
      errors.length || !sec.found
        ? null
        : {
            admissionNo,
            name,
            gender: (gender ?? null) as Gender | null,
            dateOfBirth,
            admissionDate,
            bloodGroup: bloodGroup ?? null,
            category,
            religion: v(row, "religion") || null,
            motherTongue: v(row, "motherTongue") || null,
            address: address || null,
            previousSchool: v(row, "previousSchool") || null,
            sectionId: sec.found.id,
            sectionLabel: sec.found.label,
            rollNo,
            guardians,
          };
    return { line: row.line, values: row.values, errors, warnings, notes, parsed };
  });

  // places left in each section, in file order
  const coming = new Map<string, number>();
  for (const r of out) {
    if (!r.parsed) continue;
    const s = [...idx.byKey.values()].find((x) => x.id === r.parsed!.sectionId)!;
    const n = (coming.get(s.id) ?? 0) + 1;
    coming.set(s.id, n);
    if (s.capacity && (studying.get(s.id) ?? 0) + n > s.capacity) {
      r.errors.push(issue("section", `${s.label} is full (${s.capacity} students). Raise its capacity in Classes, or pick another section.`));
      r.parsed = null;
    }
  }

  // brothers and sisters in the same file share one parent sign-in
  const others = new Map<number, Set<number>>();
  for (const lines of phoneLines.values()) {
    if (lines.length < 2) continue;
    for (const l of lines) others.set(l, new Set([...(others.get(l) ?? []), ...lines.filter((o) => o !== l)]));
  }
  for (const r of out) {
    const o = others.get(r.line);
    if (o?.size) r.notes.push(`Sibling of row${o.size > 1 ? "s" : ""} ${[...o].sort((a, b) => a - b).join(", ")} in this file: one parent sign-in.`);
  }
  return out;
}

/* =================================================================== staff */

export const STAFF_FIELDS: ImportField[] = [
  { key: "name", header: "Full Name*", width: 22, required: true },
  { key: "mobile", header: "Mobile*", width: 14, required: true, note: "10 digits. They sign in to the app with this number." },
  { key: "email", header: "Email", width: 26, note: "For signing in to the admin panel." },
  { key: "role", header: "Role", width: 16, note: "A staff role from Roles. Blank: Teacher." },
  { key: "employeeNo", header: "Employee No", width: 12 },
  { key: "designation", header: "Designation", width: 18, note: "e.g. PGT Mathematics, Lab assistant" },
  { key: "department", header: "Department", width: 14 },
  { key: "joinedOn", header: "Joining Date", width: 13, note: "DD/MM/YYYY" },
  { key: "gender", header: "Gender", width: 9, list: ["Male", "Female", "Other"] },
  { key: "dateOfBirth", header: "Date of Birth", width: 13, note: "DD/MM/YYYY" },
  { key: "qualification", header: "Qualification", width: 18 },
  { key: "address", header: "Address", width: 30 },
];

export const STAFF_ALIASES: Record<string, string[]> = {
  name: ["fullname", "staffname", "teachername", "employeename", "name"],
  mobile: ["mobileno", "phone", "phoneno", "contactno", "contact", "whatsapp", "mobile", "mobilenumber"],
  email: ["emailid", "mail", "email", "emailaddress"],
  role: ["roles", "accessrole", "role"],
  employeeNo: ["empno", "employeeid", "empid", "staffid", "employeecode", "empcode", "employeeno", "employeenumber"],
  designation: ["post", "position", "designation"],
  department: ["dept", "department"],
  joinedOn: ["doj", "dateofjoining", "joiningdate", "joinedon"],
  gender: ["sex", "gender"],
  dateOfBirth: ["dob", "birthdate", "dateofbirth"],
  qualification: ["qualification", "education", "qualifications"],
  address: ["address", "residentialaddress"],
};

export const STAFF_TEMPLATE_EXAMPLE: Record<string, string> = {
  name: STAFF_EXAMPLE.name,
  mobile: STAFF_EXAMPLE.mobile,
  email: "meena.verma@example.com",
  role: "Teacher",
  designation: "TGT English",
  department: "Languages",
  joinedOn: "01/04/2021",
  gender: "Female",
  qualification: "M.A., B.Ed.",
};

export type StaffRow = NewStaff & { roleName: string };
export type GivableRole = { id: string; name: string; key: string | null; mayGive: boolean };

/** Check every staff row against the school; nothing is written. */
export async function checkStaffRows(tx: Tx, schoolId: string, roles: GivableRole[], today: string, rows: RawRow[]): Promise<Checked<StaffRow>[]> {
  const v = (row: RawRow, k: string) => (row.values[k] ?? "").trim();
  const byName = new Map(roles.map((r) => [norm(r.name), r]));
  const teacher = roles.find((r) => r.key === "teacher") ?? null;

  const phones = rows.map((r) => normalizePhone(v(r, "mobile"))).filter((p): p is string => Boolean(p));
  const emails = rows.map((r) => v(r, "email").toLowerCase()).filter(Boolean);
  const people =
    phones.length || emails.length
      ? await tx.user.findMany({
          where: { OR: [{ phone: { in: phones } }, { email: { in: emails } }] },
          select: { id: true, name: true, phone: true, email: true, active: true },
        })
      : [];
  const byPhone = new Map(people.filter((p) => p.phone).map((p) => [p.phone!, p]));
  const byEmail = new Map(people.filter((p) => p.email).map((p) => [p.email!, p]));
  const onStaff = new Map(
    (people.length
      ? await tx.membership.findMany({
          where: { schoolId, userId: { in: people.map((p) => p.id) }, role: { audience: "staff" } },
          select: { userId: true, status: true, role: { select: { name: true } } },
        })
      : []
    ).map((m) => [m.userId, m]),
  );
  const empNos = rows.map((r) => v(r, "employeeNo").toUpperCase()).filter(Boolean);
  const takenEmp = new Map(
    (empNos.length
      ? await tx.staffProfile.findMany({
          where: { schoolId, employeeNo: { in: empNos } },
          select: { employeeNo: true, membership: { select: { user: { select: { name: true } } } } },
        })
      : []
    ).map((p) => [p.employeeNo!, p.membership.user.name]),
  );

  const seenPhone = new Map<string, number>();
  const seenEmail = new Map<string, number>();
  const seenEmp = new Map<string, number>();
  return rows.map((row): Checked<StaffRow> => {
    const errors: ImportIssue[] = [];
    const warnings: ImportIssue[] = [];
    const notes: string[] = [];

    const name = v(row, "name").replace(/\s+/g, " ");
    if (!name) errors.push(issue("name", "Name is missing."));
    else if (name.length < 2) errors.push(issue("name", "Enter the full name."));
    else if (name.length > 80) errors.push(issue("name", tooLong("The name", 80)));

    const phone = normalizePhone(v(row, "mobile"));
    if (!v(row, "mobile")) errors.push(issue("mobile", "Mobile number is missing. They sign in with it."));
    else if (!phone) errors.push(issue("mobile", `"${v(row, "mobile")}" isn't a 10-digit mobile number.`));
    else if (phone === normalizePhone(STAFF_EXAMPLE.mobile) && norm(name) === norm(STAFF_EXAMPLE.name)) errors.push(issue("name", EXAMPLE_ROW));
    else if (EXAMPLE_PHONES.has(phone)) errors.push(issue("mobile", exampleNumber(phone)));
    else {
      const first = seenPhone.get(phone);
      if (first) errors.push(issue("mobile", `Same mobile number as row ${first}.`));
      else seenPhone.set(phone, row.line);
    }

    const email = v(row, "email").toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(issue("email", `"${v(row, "email")}" isn't an email address.`));
    else if (email) {
      const first = seenEmail.get(email);
      if (first) errors.push(issue("email", `Same email as row ${first}.`));
      else seenEmail.set(email, row.line);
    }

    const person = phone ? byPhone.get(phone) : undefined;
    const emailPerson = email ? byEmail.get(email) : undefined;
    if (person && emailPerson && person.id !== emailPerson.id) errors.push(issue("email", "This email and this mobile number belong to two different people."));
    const existing = person ?? emailPerson;
    if (existing) {
      const m = onStaff.get(existing.id);
      if (m) errors.push(issue("mobile", `${existing.name} is already on the staff as ${m.role.name}${m.status === "suspended" ? " (switched off)" : ""}.`));
      else if (!existing.active) errors.push(issue("mobile", `${existing.name}'s account is switched off. Ask support to switch it on.`));
      else notes.push(`${existing.name} already has an account. They keep their name and sign-in.`);
    }

    let employeeNo: string | null = null;
    if (v(row, "employeeNo")) {
      employeeNo = v(row, "employeeNo").toUpperCase();
      if (employeeNo.length > 30 || !/^[A-Z0-9/._-]+$/.test(employeeNo)) errors.push(issue("employeeNo", "Use letters, numbers and / . _ - only."));
      else {
        const holder = takenEmp.get(employeeNo);
        if (holder) errors.push(issue("employeeNo", `Employee number ${employeeNo} is ${holder}'s.`));
        const first = seenEmp.get(employeeNo);
        if (first) errors.push(issue("employeeNo", `Same employee number as row ${first}.`));
        else seenEmp.set(employeeNo, row.line);
      }
    }

    const gender = parseGender(v(row, "gender"));
    if (gender === undefined) errors.push(issue("gender", `"${v(row, "gender")}": use Male or Female.`));
    const joinedOn = parseDate(v(row, "joinedOn"));
    if (v(row, "joinedOn") && !joinedOn) errors.push(issue("joinedOn", `"${v(row, "joinedOn")}" isn't a date. Use DD/MM/YYYY.`));
    const dateOfBirth = parseDate(v(row, "dateOfBirth"));
    if (v(row, "dateOfBirth") && !dateOfBirth) errors.push(issue("dateOfBirth", `"${v(row, "dateOfBirth")}" isn't a date. Use DD/MM/YYYY.`));
    else if (dateOfBirth && (dateOfBirth >= today || Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4)) < 16))
      errors.push(issue("dateOfBirth", "Check the date of birth: the age looks wrong."));
    for (const [key, label, max] of [
      ["designation", "Designation", 60],
      ["department", "Department", 60],
      ["qualification", "Qualification", 120],
      ["address", "The address", 300],
    ] as const)
      if (v(row, key).length > max) errors.push(issue(key, tooLong(label, max)));

    let role = teacher;
    if (v(row, "role")) {
      const r = byName.get(norm(v(row, "role")));
      if (!r) errors.push(issue("role", `There's no staff role "${v(row, "role")}". Roles: ${roles.map((x) => x.name).join(", ")}.`));
      role = r ?? null;
    } else if (!teacher) errors.push(issue("role", "Pick a role: this school has no Teacher role."));
    if (role && !role.mayGive) errors.push(issue("role", `You can't give the ${role.name} role: it can do things you can't. Ask someone who manages roles.`));
    if (role && !v(row, "role")) notes.push(`Role: ${role.name}.`);

    const parsed: StaffRow | null =
      errors.length || !role || !phone
        ? null
        : {
            name,
            phone,
            email: email || undefined,
            roleId: role.id,
            roleName: role.name,
            employeeNo,
            designation: v(row, "designation") || null,
            department: v(row, "department") || null,
            joinedOn,
            gender: gender ?? null,
            dateOfBirth,
            qualification: v(row, "qualification") || null,
            address: v(row, "address") || null,
          };
    return { line: row.line, values: row.values, errors, warnings, notes, parsed };
  });
}
