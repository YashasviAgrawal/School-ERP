import { z } from "zod";
import { Email, Phone, PlatformRoleKey } from "./auth";
import { ModuleKey } from "./modules";
import { Audience } from "./permissions";

/* The platform console (Module 4): schools, plans, first admins, support access, reports. */

export const SchoolStatus = z.enum(["trial", "active", "suspended", "archived"]);
export type SchoolStatus = z.infer<typeof SchoolStatus>;

export const SCHOOL_STATUS_LABEL: Record<SchoolStatus, string> = {
  trial: "Trial",
  active: "Live",
  suspended: "Suspended",
  archived: "Archived",
};

/** Which status changes the console allows, and who may make them. */
export const STATUS_MOVES: Record<SchoolStatus, SchoolStatus[]> = {
  trial: ["active", "suspended", "archived"],
  active: ["suspended", "archived"],
  suspended: ["active", "archived"],
  archived: ["suspended"],
};

export const BOARDS = ["CBSE", "ICSE", "State board", "IB", "Cambridge", "Other"] as const;
export const Board = z.enum(BOARDS);

/** Names the admin panel can't take as a school's address (<slug>.<domain>). */
export const RESERVED_SLUGS = [
  "www",
  "api",
  "app",
  "apps",
  "admin",
  "console",
  "platform",
  "mail",
  "static",
  "assets",
  "cdn",
  "status",
  "help",
  "support",
  "docs",
  "login",
  // staging runs at <slug>.staging.<domain>
  "staging",
];

export const Hex = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #4338ca.");

/** What people type in the common app: STANTHONY, VPS-JAIPUR. */
export const SchoolCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, "Use 2 to 20 capital letters, digits or dashes.");

/** The admin panel's address: <slug>.<ADMIN_BASE_DOMAIN>. */
export const SchoolSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, "Use 2 to 40 small letters, digits or dashes, not starting or ending with a dash.")
  .refine((s) => s.length >= 2, "Use at least 2 characters.")
  .refine((s) => !RESERVED_SLUGS.includes(s), "That address is kept for the platform. Pick another.");

/** A school's own domain for its admin panel, e.g. admin.thevpss.com. */
export const Hostname = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "Enter a domain like admin.yourschool.in, without https://.");

export const SchoolAddress = z.object({
  line1: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Use the 6-digit PIN code.")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});
export type SchoolAddress = z.infer<typeof SchoolAddress>;

export const SchoolBrandInput = z.object({
  color: Hex,
  /** the branded app's name, when the school buys one */
  appName: z.string().trim().max(40).optional(),
});

/** The school's first admin: a name and at least an email or a mobile number. */
export const FirstAdmin = z
  .object({
    name: z.string().trim().min(2, "Enter the admin's name.").max(120),
    email: Email.optional().or(z.literal("").transform(() => undefined)),
    phone: Phone.optional().or(z.literal("").transform(() => undefined)),
  })
  .refine((a) => a.email || a.phone, { message: "Give an email or a mobile number to sign in with.", path: ["email"] });
export type FirstAdmin = z.input<typeof FirstAdmin>;

export const CreateSchool = z.object({
  name: z.string().trim().min(3, "Enter the school's name.").max(120),
  code: SchoolCode,
  slug: SchoolSlug,
  board: Board.optional(),
  timezone: z.string().trim().max(60).default("Asia/Kolkata"),
  address: SchoolAddress.optional(),
  planId: z.uuid("Pick a plan."),
  /** features chosen by hand instead of the plan's; left out: the plan's */
  modules: z.array(ModuleKey).min(1, "Pick at least one feature.").optional(),
  status: z.enum(["trial", "active"]).default("trial"),
  brand: SchoolBrandInput,
  admin: FirstAdmin,
});
export type CreateSchool = z.input<typeof CreateSchool>;

export const UpdateSchool = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  board: Board.nullable().optional(),
  timezone: z.string().trim().max(60).optional(),
  address: SchoolAddress.nullable().optional(),
  brand: SchoolBrandInput.partial().optional(),
  customDomain: Hostname.nullable().optional(),
});
export type UpdateSchool = z.input<typeof UpdateSchool>;

export const SetSchoolStatus = z.object({
  status: SchoolStatus,
  reason: z.string().trim().min(5, "Say why, in a few words. The school's admins can see it.").max(300),
});
export type SetSchoolStatus = z.input<typeof SetSchoolStatus>;

/** Breach response: end every sign-in at one school now (the admin panel, the apps, students' sign-ins). */
export const SignOutEveryone = z.object({
  reason: z.string().trim().min(5, "Say why, in a few words. The school's admins can see it.").max(300),
});
export type SignOutEveryone = z.input<typeof SignOutEveryone>;

export const SignedOutEveryone = z.object({
  signedOutAt: z.string(),
  /** sign-ins that were still open (one per device) */
  sessions: z.number().int(),
});
export type SignedOutEveryone = z.infer<typeof SignedOutEveryone>;

export const SetSchoolPlan = z.object({
  planId: z.uuid(),
  /** features chosen by hand instead of the plan's; null or left out: the plan's */
  modules: z.array(ModuleKey).min(1, "Pick at least one feature.").nullable().optional(),
});
export type SetSchoolPlan = z.input<typeof SetSchoolPlan>;

export const PlanLimits = z.object({
  students: z.number().int().min(1).max(100_000).optional(),
  smsPerMonth: z.number().int().min(0).max(10_000_000).optional(),
});
export type PlanLimits = z.infer<typeof PlanLimits>;

export const PlanInput = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,30}$/, "Use small letters, digits or dashes."),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  modules: z.array(ModuleKey).min(1, "A plan needs at least one module."),
  limits: PlanLimits.default({}),
  active: z.boolean().default(true),
});
export type PlanInput = z.input<typeof PlanInput>;
export const UpdatePlan = PlanInput.omit({ code: true }).partial();
export type UpdatePlan = z.input<typeof UpdatePlan>;

/* ------------------------------------------------------------- views */

export const SchoolCounts = z.object({
  staff: z.number().int(),
  students: z.number().int(),
  parents: z.number().int(),
  /** people who used the admin panel or the app in the last 7 days */
  activeLast7Days: z.number().int(),
});
export type SchoolCounts = z.infer<typeof SchoolCounts>;

export const PlanBrief = z.object({ id: z.uuid(), code: z.string(), name: z.string() });

export const PlatformSchool = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string(),
  slug: z.string(),
  board: z.string().nullable(),
  timezone: z.string(),
  status: SchoolStatus,
  plan: PlanBrief.nullable(),
  /** the school's features were chosen by hand rather than taken from its plan */
  customModules: z.boolean(),
  brand: z.object({ color: z.string().nullable(), appName: z.string().nullable(), logoUrl: z.string().nullable() }),
  address: SchoolAddress.nullable(),
  /** the office phone, email and website the school keeps in its profile (Settings > School profile) */
  contact: z.object({ phone: z.string().optional(), email: z.string().optional(), website: z.string().optional() }).nullable(),
  customDomain: z.string().nullable(),
  /** https://<slug>.<ADMIN_BASE_DOMAIN> */
  adminUrl: z.string(),
  createdAt: z.string(),
  counts: SchoolCounts,
});
export type PlatformSchool = z.infer<typeof PlatformSchool>;

export const ChecklistItem = z.object({
  key: z.string(),
  label: z.string(),
  detail: z.string(),
  done: z.boolean(),
  /** filled by a module not built yet: "Module 5" */
  upcoming: z.string().nullable(),
});
export type ChecklistItem = z.infer<typeof ChecklistItem>;

export const PlatformSchoolDetail = PlatformSchool.extend({
  modules: z.array(z.string()),
  limits: PlanLimits,
  checklist: z.array(ChecklistItem),
  /** the last time the platform signed everyone at the school out */
  signedOutAt: z.string().nullable(),
});
export type PlatformSchoolDetail = z.infer<typeof PlatformSchoolDetail>;

export const SchoolAdmin = z.object({
  membershipId: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.enum(["active", "suspended"]),
  hasPassword: z.boolean(),
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
});
export type SchoolAdmin = z.infer<typeof SchoolAdmin>;

/** Finding a member of a school's staff who can't sign in: by name, email or mobile number. */
export const PersonLookup = z.object({
  q: z.string().trim().min(3, "Type at least 3 letters or digits.").max(80),
});
export type PersonLookup = z.infer<typeof PersonLookup>;

/** A member of staff found in the console, for a sign-in call. */
export const SchoolPerson = SchoolAdmin.extend({
  role: z.string(),
  /** the other schools on the platform where this person signs in (one password for all) */
  otherSchools: z.array(z.string()),
});
export type SchoolPerson = z.infer<typeof SchoolPerson>;

/** A password the console shows once, to pass on to the person. */
export const IssuedCredentials = z.object({
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** null when the person already had an account and keeps their password */
  temporaryPassword: z.string().nullable(),
  existingPerson: z.boolean(),
});
export type IssuedCredentials = z.infer<typeof IssuedCredentials>;

export const CreatedSchool = z.object({ school: PlatformSchoolDetail, admin: IssuedCredentials });
export type CreatedSchool = z.infer<typeof CreatedSchool>;

export const PlanChange = z.object({
  school: PlatformSchoolDetail,
  /** role grants the new plan switches off (kept, and back on if the plan returns) */
  switchedOff: z.array(z.object({ role: z.string(), permissions: z.array(z.string()) })),
  switchedOn: z.array(z.object({ role: z.string(), permissions: z.array(z.string()) })),
});
export type PlanChange = z.infer<typeof PlanChange>;

export const PlanView = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  modules: z.array(z.string()),
  limits: PlanLimits,
  active: z.boolean(),
  schools: z.number().int(),
});
export type PlanView = z.infer<typeof PlanView>;

export const PlatformVisitView = z.object({
  id: z.uuid(),
  at: z.string(),
  who: z.object({ id: z.uuid(), name: z.string(), role: PlatformRoleKey.nullable() }),
  reason: z.string(),
  access: z.enum(["read", "write"]),
  method: z.string().nullable(),
  path: z.string().nullable(),
});
export type PlatformVisitView = z.infer<typeof PlatformVisitView>;

export const PlatformVisitPage = z.object({ items: z.array(PlatformVisitView), nextCursor: z.string().nullable() });
export type PlatformVisitPage = z.infer<typeof PlatformVisitPage>;

/** What a looked-at path was, in words a school understands. */
export function visitPlace(path: string | null): string | null {
  if (!path) return null;
  const rest = path.split(/\/schools\/[0-9a-f-]{36}/)[1] ?? "";
  if (rest.startsWith("/admins")) return "admins";
  if (rest.startsWith("/support")) return "support view";
  if (/^\/exports\/[^/]+\/download/.test(rest)) return "export download";
  if (rest.startsWith("/exports")) return "data export";
  return null;
}

/** Repeated looks shown as one entry; every visit is still kept in the log. */
export type PlatformVisitGroup = PlatformVisitView & { count: number; firstAt: string; places: string[] };

/**
 * Folds looks by the same person, for the same reason, within 30 minutes of
 * each other into one entry: a support call opens several screens, and the
 * school should read that as one visit. Changes are never folded. Items come
 * newest first, as the API returns them.
 */
export function groupVisits(items: PlatformVisitView[], windowMs = 30 * 60_000): PlatformVisitGroup[] {
  const out: PlatformVisitGroup[] = [];
  for (const v of items) {
    const last = out.at(-1);
    const place = visitPlace(v.path);
    if (
      last &&
      v.access === "read" &&
      last.access === "read" &&
      last.who.id === v.who.id &&
      last.reason === v.reason &&
      Date.parse(last.firstAt) - Date.parse(v.at) <= windowMs
    ) {
      last.count += 1;
      last.firstAt = v.at;
      if (place && !last.places.includes(place)) last.places.push(place);
      continue;
    }
    out.push({ ...v, count: 1, firstAt: v.at, places: place ? [place] : [] });
  }
  return out;
}

export const SupportView = z.object({
  people: z.record(Audience, z.number().int()),
  roles: z.array(z.object({ id: z.uuid(), name: z.string(), color: z.string(), audience: Audience, members: z.number().int() })),
  recentChanges: z.array(z.object({ id: z.uuid(), at: z.string(), action: z.string(), subject: z.string().nullable(), actor: z.string() })),
  recentSignIns: z.array(z.object({ name: z.string(), role: z.string(), at: z.string() })),
});
export type SupportView = z.infer<typeof SupportView>;

/**
 * Fees a school has taken (whole rupees; cancelled receipts left out): at the
 * counter and paid in the app. A month is a calendar month in the school's own
 * time zone; the year is the school's current year.
 */
export const SchoolFees = z.object({
  schoolId: z.uuid(),
  thisMonth: z.number().int(),
  lastMonth: z.number().int(),
  receiptsThisMonth: z.number().int(),
  /** paid by parents in the app this month */
  onlineThisMonth: z.number().int(),
  thisYear: z.number().int(),
  /** "2026-27", the school's current year */
  yearName: z.string().nullable(),
});
export type SchoolFees = z.infer<typeof SchoolFees>;

export const FeeTotals = z.object({
  thisMonth: z.number().int(),
  lastMonth: z.number().int(),
  receiptsThisMonth: z.number().int(),
  onlineThisMonth: z.number().int(),
  thisYear: z.number().int(),
  /** schools (not archived) that took fees this year */
  schoolsTakingFees: z.number().int(),
});
export type FeeTotals = z.infer<typeof FeeTotals>;

export const PlatformOverview = z.object({
  totals: z.object({
    schools: z.number().int(),
    byStatus: z.record(SchoolStatus, z.number().int()),
    staff: z.number().int(),
    students: z.number().int(),
    parents: z.number().int(),
    activeLast7Days: z.number().int(),
    fees: FeeTotals,
  }),
  schools: z.array(PlatformSchool),
  /** schools that took fees this year (not archived), most this year first */
  fees: z.array(SchoolFees),
});
export type PlatformOverview = z.infer<typeof PlatformOverview>;

export const SchoolsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: SchoolStatus.optional(),
});

/** Why a console user is opening a school's data. Sent as the X-ERP-Reason header (URI-encoded). */
export const VisitReason = z.string().trim().min(5, "Say why you are opening this school, in a few words.").max(300);
export const VISIT_REASON_HEADER = "x-erp-reason";

/** Quick picks in the console; the person can still type their own. */
export const VISIT_REASONS = [
  "Setting up the school",
  "Support request from the school",
  "Checking a problem the school reported",
  "Account review for billing",
];

/* ------------------------------------------------------------- console team */

export const PlatformTeamMember = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: PlatformRoleKey,
  active: z.boolean(),
  authenticatorSet: z.boolean(),
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
  you: z.boolean(),
});
export type PlatformTeamMember = z.infer<typeof PlatformTeamMember>;

export const AddPlatformUser = z.object({
  name: z.string().trim().min(2).max(120),
  email: Email,
  role: PlatformRoleKey,
});
export type AddPlatformUser = z.input<typeof AddPlatformUser>;

export const UpdatePlatformUser = z.object({ role: PlatformRoleKey.optional(), active: z.boolean().optional() });

/** Shown once: a temporary password and the authenticator key to scan or type. */
export const PlatformCredentials = z.object({
  member: PlatformTeamMember,
  temporaryPassword: z.string(),
  totpSecret: z.string(),
  /** otpauth:// link for authenticator apps */
  totpUri: z.string(),
});
export type PlatformCredentials = z.infer<typeof PlatformCredentials>;

export const PLATFORM_ROLE_LABEL: Record<z.infer<typeof PlatformRoleKey>, { name: string; description: string }> = {
  super_admin: { name: "Super admin", description: "Everything, including plans, suspending schools and the console team." },
  onboarding: { name: "Onboarding", description: "Sets up schools: details, brand, plan, first admin." },
  support: { name: "Support", description: "Reads schools to help them, with a reason the school can see." },
};

/* The school's logo: uploaded straight to the file store, then confirmed. */

export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export const LogoUpload = z.object({
  contentType: z.enum(LOGO_TYPES, "Use a PNG, JPG or WebP image."),
  size: z.number().int().positive().max(LOGO_MAX_BYTES, "The logo must be 2 MB or smaller."),
  name: z.string().trim().min(1).max(200).optional(),
});
export type LogoUpload = z.infer<typeof LogoUpload>;

export const LogoConfirm = LogoUpload.extend({ key: z.string().min(10).max(300) });
export type LogoConfirm = z.infer<typeof LogoConfirm>;

/* Export one school's data: a ZIP of CSVs and its files, made by the worker. */

export const SchoolExportStatus = z.enum(["queued", "running", "ready", "failed", "expired"]);
export type SchoolExportStatus = z.infer<typeof SchoolExportStatus>;

export const SchoolExportView = z.object({
  id: z.uuid(),
  status: SchoolExportStatus,
  reason: z.string(),
  requestedBy: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  size: z.number().int().nullable(),
  error: z.string().nullable(),
});
export type SchoolExportView = z.infer<typeof SchoolExportView>;

export const SchoolExportLink = z.object({ url: z.string(), expiresAt: z.string() });
export type SchoolExportLink = z.infer<typeof SchoolExportLink>;

/** How long a finished export can be downloaded before it is deleted. */
export const EXPORT_KEEP_DAYS = 7;
