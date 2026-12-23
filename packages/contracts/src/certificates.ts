import { z } from "zod";
import { IsoDate } from "./common";

/*
 * Certificates the front office issues: bonafide (the child studies here),
 * transfer (the child is leaving) and character. Each is numbered in its own
 * series for the year (BC/2026-27/0001), keeps what it said on the day, and
 * is made as a PDF by the worker. Issued certificates are never edited; a
 * wrong one is cancelled with a reason and issued again.
 */

export const CertificateKind = z.enum(["bonafide", "transfer", "character"]);
export type CertificateKind = z.infer<typeof CertificateKind>;
export const CERTIFICATE_LABEL: Record<CertificateKind, string> = {
  bonafide: "Bonafide certificate",
  transfer: "Transfer certificate",
  character: "Character certificate",
};
/** The prefix of each series: BC/2026-27/0001. */
export const CERTIFICATE_PREFIX: Record<CertificateKind, string> = { bonafide: "BC", transfer: "TC", character: "CC" };

export const CONDUCT = ["Excellent", "Very good", "Good", "Satisfactory"] as const;
export const Conduct = z.enum(CONDUCT);

/** Common purposes for a bonafide certificate; the office can type any other. */
export const BONAFIDE_PURPOSES = ["Passport application", "Bank account", "Scholarship", "Aadhaar update", "Travel concession", "Sports trial"] as const;

const text = (min: number, max: number, message: string) => z.string().trim().min(min, message).max(max, `Keep it under ${max} characters.`);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => v || null)
    .nullable()
    .optional();

/** issued for a parent's certificate request: it is resolved with this certificate, which the parent downloads in the app */
const forRequest = z.uuid().nullish();

export const IssueCertificate = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("bonafide"),
    studentId: z.uuid("Pick the student."),
    requestId: forRequest,
    purpose: text(2, 120, "Say what the certificate is for."),
  }),
  z.object({
    kind: z.literal("character"),
    studentId: z.uuid("Pick the student."),
    requestId: forRequest,
    conduct: Conduct,
    purpose: optional(120),
    remarks: optional(300),
  }),
  z.object({
    kind: z.literal("transfer"),
    studentId: z.uuid("Pick the student."),
    requestId: forRequest,
    leftOn: IsoDate,
    reason: text(2, 200, "Say why the student is leaving."),
    appliedOn: IsoDate.nullable().optional(),
    conduct: Conduct,
    /** "Yes", "No", or "Not applicable" (left mid-year) */
    promotion: z.enum(["yes", "no", "na"]).default("na"),
    remarks: optional(300),
  }),
]);
export type IssueCertificate = z.input<typeof IssueCertificate>;

export const CertificateStatus = z.enum(["queued", "ready", "failed"]);
export type CertificateStatus = z.infer<typeof CertificateStatus>;

export const CertificateView = z.object({
  id: z.uuid(),
  kind: CertificateKind,
  number: z.string(),
  studentId: z.uuid(),
  studentName: z.string(),
  admissionNo: z.string(),
  classLabel: z.string().nullable(),
  purpose: z.string().nullable(),
  /** what the certificate says, as it was on the day it was issued */
  details: z.record(z.string(), z.unknown()),
  /** the PDF: made by the worker a moment after issuing */
  status: CertificateStatus,
  error: z.string().nullable(),
  issuedAt: z.string(),
  issuedBy: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
});
export type CertificateView = z.infer<typeof CertificateView>;

export const CertificateQuery = z.object({
  studentId: z.uuid().optional(),
  kind: CertificateKind.optional(),
  q: z.string().trim().max(80).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type CertificateQuery = z.input<typeof CertificateQuery>;

/** The register as Excel: the list's filters, every page. */
export const CertificateExportQuery = CertificateQuery.omit({ cursor: true, limit: true });
export type CertificateExportQuery = z.input<typeof CertificateExportQuery>;

export const CertificatePage = z.object({ items: z.array(CertificateView), nextCursor: z.uuid().nullable() });
export type CertificatePage = z.infer<typeof CertificatePage>;

export const CancelCertificate = z.object({ reason: text(3, 200, "Say why it's being cancelled.") });
export type CancelCertificate = z.infer<typeof CancelCertificate>;

export const CertificateLink = z.object({ url: z.string(), expiresAt: z.string() });
export type CertificateLink = z.infer<typeof CertificateLink>;

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const ORDINAL_ONES = [
  "",
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Tenth",
  "Eleventh",
  "Twelfth",
  "Thirteenth",
  "Fourteenth",
  "Fifteenth",
  "Sixteenth",
  "Seventeenth",
  "Eighteenth",
  "Nineteenth",
];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function words(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` and ${words(n % 100)}` : ""}`;
  return `${words(Math.floor(n / 1000))} Thousand${n % 1000 ? `${n % 1000 < 100 ? " and" : ""} ${words(n % 1000)}` : ""}`;
}

function ordinal(n: number): string {
  if (n < 20) return ORDINAL_ONES[n]!;
  const tens = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${tens}-${ORDINAL_ONES[n % 10]}` : `${tens.slice(0, -1)}ieth`;
}

/** 2014-05-12 → "Twelfth May Two Thousand and Fourteen", as a TC writes the date of birth. */
export function dateInWords(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return `${ordinal(d)} ${MONTH_NAMES[m - 1]} ${words(y)}`;
}

/** 2014-05-12 → "12 May 2014". */
export function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}
