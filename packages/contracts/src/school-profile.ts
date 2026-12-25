import { z } from "zod";
import { Board, Hex, SchoolAddress, SchoolStatus } from "./platform";

/**
 * The school profile (Settings > School profile): what the school keeps up to
 * date itself (contact, address, board, logo, colour), shown on certificates,
 * report cards, receipts and the app. Its name, code, panel address, plan and
 * time zone stay with the platform team.
 */

const blank = z.literal("").transform(() => undefined);

/** The office's number: a mobile, or a landline with its STD code ("0141 2345678"). */
export const OfficePhone = z
  .string()
  .trim()
  .max(20)
  .refine((v) => /^\+?[\d\s()-]+$/.test(v) && /^\d{8,13}$/.test(v.replace(/\D/g, "")), "Enter a phone number, with the STD code for a landline.");

export const Website = z
  .string()
  .trim()
  .max(120)
  .regex(/^(https?:\/\/)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(\/\S*)?$/i, "Enter a web address like www.yourschool.in.");

export const SchoolContact = z.object({
  phone: OfficePhone.optional().or(blank),
  email: z.email("Enter a valid email address.").max(120).optional().or(blank),
  website: Website.optional().or(blank),
});
export type SchoolContact = z.infer<typeof SchoolContact>;

export const SchoolProfile = z.object({
  name: z.string(),
  code: z.string(),
  /** https://<slug>.<ADMIN_BASE_DOMAIN>, or the school's own domain */
  adminUrl: z.string(),
  board: z.string().nullable(),
  timezone: z.string(),
  status: SchoolStatus,
  plan: z.string().nullable(),
  address: SchoolAddress.nullable(),
  contact: SchoolContact.nullable(),
  color: z.string().nullable(),
  logoUrl: z.string().nullable(),
  /** the school's own app, when it has one */
  appName: z.string().nullable(),
  currentYear: z.object({ id: z.uuid(), name: z.string(), startsOn: z.string(), endsOn: z.string() }).nullable(),
});
export type SchoolProfile = z.infer<typeof SchoolProfile>;

export const UpdateSchoolProfile = z.object({
  board: Board.nullable().optional(),
  address: SchoolAddress.nullable().optional(),
  contact: SchoolContact.nullable().optional(),
  color: Hex.optional(),
});
export type UpdateSchoolProfile = z.input<typeof UpdateSchoolProfile>;

/** The fields named in the audit log when the profile changes. */
export const PROFILE_FIELDS = {
  board: "board",
  address: "address",
  phone: "office phone",
  email: "email",
  website: "website",
  color: "colour",
} as const;
export type ProfileField = keyof typeof PROFILE_FIELDS;

/** The letterhead's contact line, under the address: "Phone 0141 2345678 · office@school.in · www.school.in". */
export function letterheadContact(c: SchoolContact | null | undefined): string | null {
  if (!c) return null;
  const parts = [c.phone && `Phone ${c.phone}`, c.email, c.website?.replace(/^https?:\/\//i, "")].filter(Boolean);
  return parts.length ? parts.join("  ·  ") : null;
}

/** What schools.contact holds, read back safely (an old or hand-edited row can't break a page or a PDF). */
export function readSchoolContact(json: unknown): SchoolContact | null {
  const parsed = SchoolContact.safeParse(json ?? undefined);
  if (!parsed.success) return null;
  const c = parsed.data;
  return c.phone || c.email || c.website ? c : null;
}
