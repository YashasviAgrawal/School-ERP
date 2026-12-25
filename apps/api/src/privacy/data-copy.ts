import { createWriteStream } from "node:fs";
import type { Readable } from "node:stream";
import {
  GENDER_LABEL,
  ATTENDANCE_LABEL,
  type AttendanceStatus,
  CERTIFICATE_LABEL,
  type CertificateKind,
  DOCUMENT_KINDS,
  PAYMENT_MODE_LABEL,
  type PaymentMode,
  RELATION_LABEL,
  type GuardianRelation,
  sectionLabel,
} from "@erp/contracts";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { isoDay } from "../common/school-ctx";
import { csvLine } from "../console/export.service";
import type { Tx } from "../db/db.module";

const ENROLMENT_LABEL: Record<string, string> = { studying: "Studying", promoted: "Promoted", detained: "Kept in the same class", left: "Left" };

/** A file to put in the copy: where it is in the store, and its name in the ZIP. */
export type CopyFile = { key: string; name: string };

/** A CSV file's lines, header first. */
type Sheet = { name: string; rows: unknown[][] };

/**
 * Everything the school holds about one child and the parent who asked,
 * read in one school transaction: readable CSV sheets and the files to add.
 * Marks are only those of published results; staff-only notes (call notes,
 * who marked what) are the school's own working records and stay out.
 */
export async function gatherCopy(tx: Tx, schoolId: string, studentId: string, requesterId: string) {
  const s = await tx.student.findFirstOrThrow({
    where: { schoolId, id: studentId },
    include: {
      photo: true,
      guardians: { include: { user: { select: { name: true, phone: true, email: true } } }, orderBy: { createdAt: "asc" } },
      enrolments: { include: { session: true, section: { include: { class: true } } }, orderBy: { createdAt: "asc" } },
      documents: { include: { file: true }, orderBy: { createdAt: "asc" } },
      certificates: { include: { file: true }, orderBy: { issuedAt: "asc" } },
      reportCards: { include: { file: true, exam: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      receipts: { include: { file: true }, orderBy: [{ paidOn: "asc" }, { number: "asc" }] },
    },
  });
  const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, code: true } });

  const sheets: Sheet[] = [];
  sheets.push({
    name: "child.csv",
    rows: [
      ["Field", "Value"],
      ["Name", s.name],
      ["Admission number", s.admissionNo],
      ["Date of birth", isoDay(s.dateOfBirth)],
      ["Gender", s.gender ? GENDER_LABEL[s.gender] : null],
      ["Admitted on", isoDay(s.admissionDate)],
      ["Blood group", s.bloodGroup],
      ["Category", s.category],
      ["Religion", s.religion],
      ["Mother tongue", s.motherTongue],
      ["Address", s.address],
      ["Previous school", s.previousSchool],
      ["Status", s.status === "active" ? "Studying" : s.status === "tc_issued" ? "Transfer certificate issued" : "Left"],
      ["Left on", isoDay(s.leftOn)],
      ["Reason for leaving", s.leftReason],
    ],
  });
  sheets.push({
    name: "family.csv",
    rows: [
      ["Name", "Relation", "Mobile", "Email", "School calls first"],
      ...s.guardians.map((g) => [g.user.name, RELATION_LABEL[g.relation as GuardianRelation], g.user.phone, g.user.email, g.primary ? "Yes" : "No"]),
    ],
  });
  sheets.push({
    name: "classes.csv",
    rows: [
      ["Year", "Class", "Roll number", "Status"],
      ...s.enrolments.map((e) => [e.session.name, sectionLabel(e.section.class.name, e.section.name), e.rollNo, ENROLMENT_LABEL[e.status] ?? e.status]),
    ],
  });

  const attendance = await tx.attendanceRecord.findMany({
    where: { schoolId, studentId },
    orderBy: { date: "asc" },
    select: { date: true, status: true, note: true },
  });
  sheets.push({
    name: "attendance.csv",
    rows: [["Date", "Status", "Note"], ...attendance.map((a) => [isoDay(a.date), ATTENDANCE_LABEL[a.status as AttendanceStatus], a.note])],
  });

  // marks of published results only: what the family could already see
  const released = await tx.examRelease.findMany({ where: { schoolId }, select: { examId: true, classId: true } });
  const out = new Set(released.map((r) => `${r.examId}:${r.classId}`));
  const marks = await tx.mark.findMany({
    where: { schoolId, studentId },
    include: {
      sheet: {
        include: {
          paper: { include: { exam: { select: { name: true } }, subject: { select: { name: true } } } },
          test: { include: { subject: { select: { name: true } } } },
        },
      },
    },
  });
  // an exam paper's or a class test's mark, once families could see it
  const shown = marks.flatMap((m) => {
    const p = m.sheet.paper;
    const t = m.sheet.test;
    if (p && out.has(`${p.examId}:${p.classId}`)) return [{ m, exam: p.exam.name, subject: p.subject.name, date: p.date, max: p.maxMarks }];
    if (t && m.sheet.status === "published") return [{ m, exam: `${t.name} (class test)`, subject: t.subject.name, date: t.date, max: t.maxMarks }];
    return [];
  });
  sheets.push({
    name: "marks.csv",
    rows: [
      ["Exam", "Subject", "Date", "Marks", "Out of"],
      ...shown
        .sort((a, b) => a.date.getTime() - b.date.getTime())
        .map(({ m, exam, subject, date, max }) => [
          exam,
          subject,
          isoDay(date),
          m.flag === "absent" ? "Absent" : m.flag === "exempt" ? "Exempt" : m.value,
          max,
        ]),
    ],
  });
  sheets.push({
    name: "fee-receipts.csv",
    rows: [
      ["Receipt", "Paid on", "Amount (Rs)", "Paid by", "Reference", "Status"],
      ...s.receipts.map((r) => [
        r.number,
        isoDay(r.paidOn),
        r.amount,
        PAYMENT_MODE_LABEL[r.mode as PaymentMode],
        r.reference,
        r.status === "cancelled" ? "Cancelled" : "Paid",
      ]),
    ],
  });
  sheets.push({
    name: "certificates.csv",
    rows: [
      ["Number", "Certificate", "Issued on", "Status"],
      ...s.certificates.map((c) => [c.number, CERTIFICATE_LABEL[c.kind as CertificateKind], isoDay(c.issuedAt), c.cancelledAt ? "Cancelled" : "Issued"]),
    ],
  });
  sheets.push({
    name: "documents.csv",
    rows: [
      ["Document", "Label", "File"],
      ...s.documents.map((d) => [
        DOCUMENT_KINDS[d.kind as keyof typeof DOCUMENT_KINDS] ?? d.kind,
        d.label,
        d.file.deletedAt ? "" : `files/${safeName(d.file.name ?? d.kind)}`,
      ]),
    ],
  });

  const [messages, consents] = await Promise.all([
    tx.notification.findMany({
      where: { schoolId, userId: requesterId },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, category: true, title: true, body: true },
    }),
    tx.privacyConsent.findMany({ where: { schoolId, user: { guardianOf: { some: { schoolId, studentId } } } }, include: { user: { select: { name: true } } } }),
  ]);
  sheets.push({
    name: "messages-to-you.csv",
    rows: [["Sent", "About", "Title", "Message"], ...messages.map((m) => [m.createdAt.toISOString(), m.category, m.title, m.body])],
  });
  sheets.push({
    name: "privacy-notice-accepted.csv",
    rows: [["Parent", "Notice version", "Accepted"], ...consents.map((c) => [c.user.name, c.version, c.acceptedAt.toISOString()])],
  });

  const files: CopyFile[] = [];
  const used = new Set<string>();
  const add = (key: string | undefined, name: string) => {
    if (!key) return;
    let n = `files/${safeName(name)}`;
    for (let i = 2; used.has(n); i++) n = `files/${i}-${safeName(name)}`;
    used.add(n);
    files.push({ key, name: n });
  };
  if (s.photo && !s.photo.deletedAt) add(s.photo.key, `photo${ext(s.photo.key)}`);
  for (const d of s.documents) if (!d.file.deletedAt) add(d.file.key, d.file.name ?? `${d.kind}${ext(d.file.key)}`);
  for (const r of s.reportCards) if (r.file && !r.file.deletedAt && r.status === "ready") add(r.file.key, `Report card - ${r.exam.name}.pdf`);
  for (const r of s.receipts) if (r.file && !r.file.deletedAt) add(r.file.key, `Receipt ${r.number.replace(/\//g, "-")}.pdf`);
  for (const c of s.certificates)
    if (c.file && !c.file.deletedAt) add(c.file.key, `${CERTIFICATE_LABEL[c.kind as CertificateKind]} ${c.number.replace(/\//g, "-")}.pdf`);

  const readme = [
    `${school.name}: the data the school holds about ${s.name} (admission number ${s.admissionNo})`,
    `Made on ${new Date().toISOString().slice(0, 10)} at the family's request, under India's Digital Personal Data Protection Act 2023.`,
    "",
    "child.csv                      the child's details",
    "family.csv                     parents and guardians, with their numbers",
    "classes.csv                    classes and roll numbers by year",
    "attendance.csv                 every day marked",
    "marks.csv                      marks of results the school has published",
    "fee-receipts.csv               payments and receipts",
    "certificates.csv               certificates issued",
    "documents.csv                  documents given at admission",
    "messages-to-you.csv            the messages the school's app sent you",
    "privacy-notice-accepted.csv    when the privacy notice was accepted",
    "files/                         the photo, documents, report cards, receipts and certificates",
    "",
    "The CSV files open in Excel or Google Sheets. To correct anything, use Account, then Privacy, in the app.",
  ].join("\r\n");

  return { student: { name: s.name, admissionNo: s.admissionNo }, school, sheets, files, readme };
}

/** Write the copy as a ZIP at zipPath; files are read from the store one at a time. */
export async function writeCopyZip(zipPath: string, copy: Awaited<ReturnType<typeof gatherCopy>>, read: (key: string) => Promise<Readable>) {
  const out = createWriteStream(zipPath);
  const done = new Promise<void>((resolve, reject) => {
    out.on("error", reject);
    out.on("finish", resolve);
  });
  const zip = new Zip((err, chunk, final) => {
    if (err) {
      out.destroy(err);
      return;
    }
    out.write(chunk);
    if (final) out.end();
  });
  const enc = new TextEncoder();
  const text = (name: string, body: string) => {
    const f = new ZipDeflate(name, { level: 6 });
    zip.add(f);
    f.push(enc.encode(body), true);
  };
  text("README.txt", copy.readme);
  for (const sheet of copy.sheets) text(sheet.name, `\uFEFF${sheet.rows.map(csvLine).join("")}`);
  for (const f of copy.files) {
    const entry = new ZipPassThrough(f.name);
    zip.add(entry);
    try {
      for await (const chunk of await read(f.key)) entry.push(chunk instanceof Uint8Array ? chunk : enc.encode(String(chunk)));
    } catch {
      // a file missing from the store is left out rather than failing the whole copy
    }
    entry.push(new Uint8Array(0), true);
  }
  zip.end();
  await done;
}

function safeName(name: string) {
  const printable = [...name].filter((ch) => ch.charCodeAt(0) >= 32).join("");
  return (
    printable
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "file"
  );
}

function ext(key: string) {
  const m = /\.[a-z0-9]{1,5}$/i.exec(key);
  return m ? m[0].toLowerCase() : "";
}
