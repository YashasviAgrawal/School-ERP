import { z } from "zod";
import { Phone } from "./auth";
import { GuardianRelation, StudentStatus } from "./people";

/*
 * Students > Parents: every parent and guardian of the school's students, one
 * row per person (one mobile number across all their children), with how
 * they use the app here. The design's edge case "Parent changes mobile
 * number": the school updates it, the new number is confirmed with a code,
 * and the old sign-ins end.
 */

/**
 * using: signed in to the app here at least once; never: access open, not
 * signed in yet; closed: no child of theirs studies here now.
 */
export const ParentApp = z.enum(["using", "never", "closed"]);
export type ParentApp = z.infer<typeof ParentApp>;

export const PARENT_APP_LABEL: Record<ParentApp, string> = {
  using: "Uses the app",
  never: "Not signed in yet",
  closed: "Access closed",
};

export const ParentQuery = z.object({
  /** a name, a child's name or admission number, or 4+ digits of the mobile */
  q: z.string().trim().max(80).optional(),
  app: z.enum(["all", "using", "never", "closed"]).default("all"),
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ParentQuery = z.input<typeof ParentQuery>;
/** The list as Excel: the same filters, every page. */
export const ParentExportQuery = ParentQuery.omit({ cursor: true, limit: true });
export type ParentExportQuery = z.input<typeof ParentExportQuery>;

export const ParentChild = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  /** "6 A" this year; null when not enrolled */
  classLabel: z.string().nullable(),
  status: StudentStatus,
  relation: GuardianRelation,
  primary: z.boolean(),
});
export type ParentChild = z.infer<typeof ParentChild>;

export const ParentListItem = z.object({
  userId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  app: ParentApp,
  /** their last sign-in to the app here */
  lastSeenAt: z.string().nullable(),
  children: z.array(ParentChild),
});
export type ParentListItem = z.infer<typeof ParentListItem>;

export const ParentCounts = z.object({ all: z.number().int(), using: z.number().int(), never: z.number().int(), closed: z.number().int() });
export type ParentCounts = z.infer<typeof ParentCounts>;

export const ParentPage = z.object({
  items: z.array(ParentListItem),
  total: z.number().int(),
  nextCursor: z.string().nullable(),
  /** for the search as typed, whatever the app filter */
  counts: ParentCounts,
});
export type ParentPage = z.infer<typeof ParentPage>;

export const ParentDetail = ParentListItem.extend({
  email: z.string().nullable(),
  /** phones signed in to the app here now */
  devices: z.number().int(),
  /** they also use another school: their number is theirs to change there, not this school's */
  otherSchools: z.boolean(),
});
export type ParentDetail = z.infer<typeof ParentDetail>;

/** The new number: a code goes to it first. */
export const ParentNumberCode = z.object({ phone: Phone });
export type ParentNumberCode = z.input<typeof ParentNumberCode>;

export const ChangeParentNumber = z.object({
  phone: Phone,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code."),
});
export type ChangeParentNumber = z.input<typeof ChangeParentNumber>;
