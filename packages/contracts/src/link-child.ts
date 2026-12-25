import { z } from "zod";
import { GuardianRelation } from "./people";

/*
 * "Link a child": a parent whose number the school doesn't have (the other
 * parent's is on record) adds themselves, with a code sent by SMS to the
 * number the school does have. From the design's edge cases: "A self-service
 * 'Link a child' with OTP to the number on record can come later."
 */

/** Finding the school: by its name or the code it gives families ("STANTHONY"). */
export const LinkSchoolsQuery = z.object({
  q: z.string().trim().min(3, "Type at least 3 letters of the school's name.").max(80),
});
export type LinkSchoolsQuery = z.infer<typeof LinkSchoolsQuery>;

export const LinkSchool = z.object({ code: z.string(), name: z.string(), city: z.string().nullable() });
export type LinkSchool = z.infer<typeof LinkSchool>;

/** Which child: the school's code, the admission number and date of birth (both on the fee receipt or ID card). */
export const StartLink = z.object({
  school: z.string().trim().min(1, "Pick the school.").max(40),
  admissionNo: z.string().trim().min(1, "Enter the admission number.").max(40),
  dateOfBirth: z.iso.date("Enter the date of birth."),
  relation: GuardianRelation,
});
export type StartLink = z.input<typeof StartLink>;

/** A code is on its way to the parent on record. */
export const LinkStarted = z.object({
  id: z.uuid(),
  school: z.string(),
  /** the number on record, masked: "98•••••021" */
  sentTo: z.string(),
  expiresIn: z.number().int(),
  resendIn: z.number().int(),
});
export type LinkStarted = z.infer<typeof LinkStarted>;

export const ConfirmLink = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code."),
});
export type ConfirmLink = z.infer<typeof ConfirmLink>;

/** Linked: the child, their school, and the sign-in to switch to there. */
export const LinkedChild = z.object({
  school: z.object({ code: z.string(), name: z.string() }),
  student: z.object({ name: z.string(), classLabel: z.string().nullable() }),
  /** the family sign-in at that school, for "Open <school>" (null: it is the school already open) */
  membershipId: z.uuid().nullable(),
  /** the other parents told */
  told: z.number().int(),
});
export type LinkedChild = z.infer<typeof LinkedChild>;

/** How long a code works, and the wait before asking for another. */
export const LINK_CODE_MINUTES = 10;
export const LINK_RESEND_SECONDS = 60;
