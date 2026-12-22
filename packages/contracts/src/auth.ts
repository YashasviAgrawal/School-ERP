import { z } from "zod";
import { Audience, GrantScope } from "./permissions";

/**
 * Phone numbers are stored as +<country><number>. Indian numbers can be typed
 * the way people write them: 98290 12345, 098290-12345, +91 98290 12345.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  const digits = raw.replace(/[\s\-().]/g, "");
  if (/^\+\d{8,15}$/.test(digits)) {
    if (digits.startsWith("+91") && !/^\+91[6-9]\d{9}$/.test(digits)) return null;
    return digits;
  }
  if (!/^\d+$/.test(digits)) return null;
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null;
}

export const Phone = z
  .string()
  .trim()
  .min(1, "Enter a mobile number.")
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number." });
      return z.NEVER;
    }
    return p;
  });

export const Email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

/** "+919829012345" → "98290 12345"; other countries as stored. */
export function formatPhone(phone: string | null | undefined) {
  if (!phone) return "";
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `${m[1]} ${m[2]}` : phone;
}

/** A password people can remember but that isn't trivial. */
export const NewPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128, "Use at most 128 characters.")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and at least one number.");

/** Where the person is signing in: the admin panel takes staff only; the app takes everyone. */
export const Surface = z.enum(["admin", "app"]);
export type Surface = z.infer<typeof Surface>;
/** "web" keeps the refresh token in an httpOnly cookie; "app" gets it in the body for SecureStore. */
export const ClientKind = z.enum(["web", "app"]);
export type ClientKind = z.infer<typeof ClientKind>;

const SignInCommon = {
  surface: Surface.default("app"),
  client: ClientKind.default("web"),
  /** optional: limit the choice to one school (its code or slug), e.g. the branded app or a school's own admin address */
  school: z.string().trim().toLowerCase().max(40).optional(),
  device: z.string().trim().max(120).optional(),
  /** the app's first screen (Parent, or Teacher and office staff): someone who is both at one school lands in the one they chose */
  as: z.enum(["parent", "staff"]).optional(),
};

/** Staff (email or phone), teachers and parents who set a password. */
export const PasswordSignIn = z.object({
  identifier: z.string().trim().min(3, "Enter your email or mobile number.").max(200),
  password: z.string().min(1, "Enter your password.").max(128),
  ...SignInCommon,
});
export type PasswordSignIn = z.infer<typeof PasswordSignIn>;

export const OtpRequest = z.object({ phone: Phone, surface: Surface.default("app") });
export type OtpRequest = z.input<typeof OtpRequest>;
export const OtpSent = z.object({ sent: z.literal(true), resendIn: z.number().int(), expiresIn: z.number().int() });
export type OtpSent = z.infer<typeof OtpSent>;

export const OtpSignIn = z.object({
  phone: Phone,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code."),
  ...SignInCommon,
});
export type OtpSignIn = z.input<typeof OtpSignIn>;

/** Students: the school's code, their admission number and password. */
export const StudentSignIn = z.object({
  school: z.string().trim().toLowerCase().min(2, "Enter your school code.").max(40),
  admissionNo: z.string().trim().min(1, "Enter your admission number.").max(40),
  password: z.string().min(1, "Enter your password.").max(128),
  client: ClientKind.default("app"),
  device: z.string().trim().max(120).optional(),
});
export type StudentSignIn = z.input<typeof StudentSignIn>;

/** The code from the second step; `trust` keeps this browser from being asked again for 30 days. */
export const VerifySignInCode = z.object({
  stepToken: z.string().min(10),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code."),
  trust: z.boolean().default(false),
  client: ClientKind.default("web"),
  device: SignInCommon.device,
});
export type VerifySignInCode = z.input<typeof VerifySignInCode>;
export const ResendSignInCode = z.object({ stepToken: z.string().min(10) });
export type ResendSignInCode = z.input<typeof ResendSignInCode>;

export const SelectMembership = z.object({ selectionToken: z.string().min(10), membershipId: z.uuid(), client: ClientKind.default("web"), device: SignInCommon.device });
export type SelectMembership = z.input<typeof SelectMembership>;

/** The app sends its refresh token in the body; the web sends the cookie. */
export const RefreshRequest = z.object({ refreshToken: z.string().min(10).optional() });

export const SchoolBrief = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string(),
  slug: z.string(),
  color: z.string().nullable(),
  logoUrl: z.string().nullable(),
});
export type SchoolBrief = z.infer<typeof SchoolBrief>;

export const RoleBrief = z.object({ id: z.uuid(), key: z.string().nullable(), name: z.string(), audience: Audience, color: z.string() });
export type RoleBrief = z.infer<typeof RoleBrief>;

export const MembershipChoice = z.object({ membershipId: z.uuid(), school: SchoolBrief, role: RoleBrief });
export type MembershipChoice = z.infer<typeof MembershipChoice>;

/** A signed-in person's schools and roles, to switch between without signing in again. */
export const MembershipOption = MembershipChoice.extend({ current: z.boolean() });
export type MembershipOption = z.infer<typeof MembershipOption>;

export const MembershipsQuery = z.object({ surface: Surface.default("app") });

export const SwitchMembership = z.object({
  membershipId: z.uuid(),
  surface: Surface.default("app"),
  client: ClientKind.default("web"),
  device: z.string().trim().max(120).optional(),
});
export type SwitchMembership = z.input<typeof SwitchMembership>;

export const Me = z.object({
  user: z.object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    hasPassword: z.boolean(),
    /** signed in with a temporary password: ask for their own before anything else */
    mustChangePassword: z.boolean(),
  }),
  school: SchoolBrief,
  membershipId: z.uuid(),
  role: RoleBrief,
  /** effective permissions: the role's grants that the school's plan includes */
  permissions: z.record(z.string(), GrantScope),
  /** the school plan's modules */
  modules: z.array(z.string()),
  /** other schools or roles this person can switch to */
  otherMemberships: z.number().int(),
  /** the same person's other side at this school (a teacher who is also a parent here, or the other way round): Home offers it in one tap */
  alsoHere: z.object({ membershipId: z.uuid(), role: RoleBrief }).nullable(),
  /** a parent who hasn't accepted the current privacy notice: the app shows it before anything else */
  privacyNeeded: z.boolean(),
  /** the admin panel signs staff out after this many minutes without use (the school's choice in Team access) */
  idleMinutes: z.number().int(),
});
export type Me = z.infer<typeof Me>;

export const SessionTokens = z.object({
  accessToken: z.string(),
  /** ISO time the access token stops working (15 minutes) */
  expiresAt: z.string(),
  /** only for client "app"; the web gets an httpOnly cookie instead */
  refreshToken: z.string().optional(),
});
export type SessionTokens = z.infer<typeof SessionTokens>;

/**
 * The admin panel's second step, when one of the person's schools asks for
 * it: a 6-digit code by SMS to their mobile (only its last digits are shown).
 */
export const SignInCodeStep = z.object({
  status: z.literal("code"),
  stepToken: z.string(),
  expiresAt: z.string(),
  phoneEnding: z.string(),
  resendIn: z.number().int(),
  expiresIn: z.number().int(),
});
export type SignInCodeStep = z.infer<typeof SignInCodeStep>;

export const SignInResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("signed_in"), tokens: SessionTokens, me: Me }),
  z.object({ status: z.literal("choose"), selectionToken: z.string(), expiresAt: z.string(), choices: z.array(MembershipChoice) }),
  SignInCodeStep,
]);
export type SignInResult = z.infer<typeof SignInResult>;

export const RefreshResult = z.object({ tokens: SessionTokens, me: Me });
export type RefreshResult = z.infer<typeof RefreshResult>;

/** `code`: a code sent by SMS to the person's own mobile, in place of a forgotten current password. */
export const ChangePassword = z.object({
  current: z.string().max(128).optional(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code.")
    .optional(),
  next: NewPassword,
});
export type ChangePassword = z.input<typeof ChangePassword>;

export const DeviceSession = z.object({
  id: z.uuid(),
  device: z.string().nullable(),
  ip: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  current: z.boolean(),
});
export type DeviceSession = z.infer<typeof DeviceSession>;

/* ---------------------------------------------------------------- platform */

export const PlatformRoleKey = z.enum(["super_admin", "onboarding", "support"]);
export type PlatformRoleKey = z.infer<typeof PlatformRoleKey>;

export const PlatformSignIn = z.object({
  email: Email,
  password: z.string().min(1, "Enter your password.").max(128),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app."),
});
export type PlatformSignIn = z.input<typeof PlatformSignIn>;

export const PlatformMe = z.object({ id: z.uuid(), name: z.string(), email: z.string(), role: PlatformRoleKey, mustChangePassword: z.boolean() });

export const PlatformChangePassword = z.object({ current: z.string().min(1, "Enter your current password.").max(128), next: NewPassword });
export type PlatformChangePassword = z.input<typeof PlatformChangePassword>;
export type PlatformMe = z.infer<typeof PlatformMe>;

export const PlatformSignInResult = z.object({ tokens: SessionTokens, me: PlatformMe });
export type PlatformSignInResult = z.infer<typeof PlatformSignInResult>;
