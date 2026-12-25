import { z } from "zod";
import { Email, Phone } from "./auth";
import { IsoDate } from "./common";

/*
 * Module 5: people. A student is admitted once and keeps one record; each
 * year they are enrolled in one section with a roll number. Parents and
 * guardians are ordinary accounts found by mobile number, so one parent with
 * three children signs in once and sees all three. Staff are the school's
 * team members (a staff role) with a profile: employee number, designation…
 */

export const Gender = z.enum(["male", "female", "other"]);
export type Gender = z.infer<typeof Gender>;
export const GENDER_LABEL: Record<Gender, string> = { male: "Boy", female: "Girl", other: "Other" };

export const StudentStatus = z.enum(["active", "left", "tc_issued"]);
export type StudentStatus = z.infer<typeof StudentStatus>;
export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = { active: "Studying", left: "Left", tc_issued: "TC issued" };

export const GuardianRelation = z.enum(["father", "mother", "guardian"]);
export type GuardianRelation = z.infer<typeof GuardianRelation>;
export const RELATION_LABEL: Record<GuardianRelation, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const CATEGORIES = ["General", "OBC", "SC", "ST", "EWS"] as const;

export const DOCUMENT_KINDS = {
  birth_certificate: "Birth certificate",
  previous_tc: "Transfer certificate (previous school)",
  aadhaar: "Aadhaar card",
  address_proof: "Address proof",
  photo_id: "Parent's photo ID",
  medical: "Medical record",
  other: "Other",
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;
export const DocumentKind = z.enum(Object.keys(DOCUMENT_KINDS) as [DocumentKind, ...DocumentKind[]]);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => v || null)
    .nullable()
    .optional();

const PersonName = z.string().trim().min(2, "Enter the full name.").max(80, "Keep the name under 80 characters.");
export const AdmissionNo = z
  .string()
  .trim()
  .min(1, "Enter the admission number.")
  .max(30, "Keep the admission number under 30 characters.")
  .regex(/^[A-Za-z0-9/._-]+$/, "Use letters, numbers and / . _ - only.")
  .transform((v) => v.toUpperCase());

/* ------------------------------------------------------------- guardians */

export const GuardianInput = z.object({
  name: PersonName,
  phone: Phone,
  relation: GuardianRelation,
  /** the first person the school calls; the first guardian added is primary */
  primary: z.boolean().optional(),
});
export type GuardianInput = z.input<typeof GuardianInput>;

export const UpdateGuardian = z.object({ relation: GuardianRelation.optional(), primary: z.literal(true).optional() });
export type UpdateGuardian = z.infer<typeof UpdateGuardian>;

export const GuardianView = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  relation: GuardianRelation,
  primary: z.boolean(),
  /** the full number, or masked (98•••••345) without "See parents' phone numbers" */
  phone: z.string().nullable(),
  phoneMasked: z.boolean(),
  /** has signed in to the app at least once */
  signedIn: z.boolean(),
  /** their other children in this school */
  otherChildren: z.array(z.object({ studentId: z.uuid(), name: z.string(), classLabel: z.string().nullable() })),
});
export type GuardianView = z.infer<typeof GuardianView>;

/** Who already uses a mobile number, for "Link as a sibling of …?" at admission. */
export const GuardianLookup = z.object({
  phone: z.string(),
  exists: z.boolean(),
  /** only when they are already a parent in this school */
  name: z.string().nullable(),
  children: z.array(
    z.object({ studentId: z.uuid(), name: z.string(), classLabel: z.string().nullable(), relation: GuardianRelation, address: z.string().nullable() }),
  ),
});
export type GuardianLookup = z.infer<typeof GuardianLookup>;

/* -------------------------------------------------------------- students */

const StudentProfileFields = {
  name: PersonName,
  gender: Gender.nullable().optional(),
  dateOfBirth: IsoDate.nullable().optional(),
  admissionDate: IsoDate.nullable().optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable().optional(),
  category: optionalText(20),
  religion: optionalText(30),
  motherTongue: optionalText(30),
  address: optionalText(300),
  previousSchool: optionalText(120),
};

export const AdmitStudent = z.object({
  /** left blank, the next number is given (e.g. 2026/0042) */
  admissionNo: z.union([AdmissionNo, z.literal("").transform(() => undefined)]).optional(),
  ...StudentProfileFields,
  /** the section in the current year */
  sectionId: z.uuid("Pick the class and section."),
  /** left blank, the next roll number in the section */
  rollNo: z.number().int().min(1).max(999).nullable().optional(),
  guardians: z.array(GuardianInput).min(1, "Add at least one parent or guardian.").max(4, "Add up to four guardians."),
});
export type AdmitStudent = z.input<typeof AdmitStudent>;

export const UpdateStudent = z.object({ admissionNo: AdmissionNo.optional(), ...StudentProfileFields, name: PersonName.optional() });
export type UpdateStudent = z.input<typeof UpdateStudent>;

export const MoveStudent = z.object({ sectionId: z.uuid("Pick the section."), rollNo: z.number().int().min(1).max(999).nullable().optional() });
export type MoveStudent = z.infer<typeof MoveStudent>;

export const SetStudentStatus = z.discriminatedUnion("status", [
  z.object({ status: z.literal("left"), leftOn: IsoDate, reason: z.string().trim().min(2, "Say why the student left.").max(200) }),
  z.object({ status: z.literal("active") }),
]);
export type SetStudentStatus = z.infer<typeof SetStudentStatus>;

export const StudentQuery = z.object({
  q: z.string().trim().max(80).optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  status: z.enum(["active", "left", "tc_issued", "all"]).default("active"),
  sessionId: z.uuid().optional(),
  /** admitted on or after this day ("new this month") */
  admittedFrom: IsoDate.optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type StudentQuery = z.input<typeof StudentQuery>;

/** The list as Excel: the same filters, or only the students picked (ids, comma-separated). */
export const StudentExportQuery = StudentQuery.omit({ cursor: true, limit: true }).extend({
  ids: z
    .string()
    .max(40_000)
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean) : undefined))
    .pipe(z.array(z.uuid("Pick students from the list.")).max(1000, "Pick up to 1,000 students.").optional()),
});
export type StudentExportQuery = z.input<typeof StudentExportQuery>;

export const StudentListItem = z.object({
  id: z.uuid(),
  admissionNo: z.string(),
  name: z.string(),
  gender: Gender.nullable(),
  dateOfBirth: IsoDate.nullable(),
  status: StudentStatus,
  classId: z.uuid().nullable(),
  sectionId: z.uuid().nullable(),
  /** "6 A" */
  classLabel: z.string().nullable(),
  rollNo: z.number().int().nullable(),
  photoUrl: z.string().nullable(),
  guardian: z.object({ name: z.string(), relation: GuardianRelation, phone: z.string().nullable() }).nullable(),
});
export type StudentListItem = z.infer<typeof StudentListItem>;

export const StudentPage = z.object({ items: z.array(StudentListItem), total: z.number().int(), nextCursor: z.string().nullable() });
export type StudentPage = z.infer<typeof StudentPage>;

export const StudentDocumentView = z.object({
  id: z.uuid(),
  kind: z.string(),
  label: z.string().nullable(),
  fileName: z.string().nullable(),
  contentType: z.string(),
  size: z.number().int(),
  createdAt: z.string(),
});
export type StudentDocumentView = z.infer<typeof StudentDocumentView>;

export const EnrolmentView = z.object({
  sessionId: z.uuid(),
  year: z.string(),
  classId: z.uuid(),
  sectionId: z.uuid(),
  classLabel: z.string(),
  rollNo: z.number().int().nullable(),
  status: z.enum(["studying", "promoted", "detained", "left"]),
});
export type EnrolmentView = z.infer<typeof EnrolmentView>;

export const StudentDetail = StudentListItem.extend({
  admissionDate: IsoDate.nullable(),
  bloodGroup: z.string().nullable(),
  category: z.string().nullable(),
  religion: z.string().nullable(),
  motherTongue: z.string().nullable(),
  address: z.string().nullable(),
  previousSchool: z.string().nullable(),
  leftOn: IsoDate.nullable(),
  leftReason: z.string().nullable(),
  /** a student who has left: the last day their parents can see past records in the app (null: they can't, or the student is studying) */
  parentsSeeUntil: IsoDate.nullable().default(null),
  /** every year, newest first */
  enrolments: z.array(EnrolmentView),
  /** admitted ahead into next year (set up before the year-end), with no class this year */
  joining: z.object({ year: z.string(), classLabel: z.string() }).nullable(),
  guardians: z.array(GuardianView),
  documents: z.array(StudentDocumentView),
  /** the student's own app sign-in, if the school uses them */
  hasLogin: z.boolean(),
  /** the student's own app sign-in: none yet, on, or switched off (by the office, or when they left) */
  appSignIn: z.enum(["none", "on", "off"]),
  createdAt: z.string(),
});
export type StudentDetail = z.infer<typeof StudentDetail>;

/**
 * A student's own app sign-in, given or with a new password: what they type
 * in the app (the school's code, their admission number, the password).
 * The password is shown once; giving a new one signs them out everywhere.
 */
export const StudentAppSignIn = z.object({ schoolCode: z.string(), admissionNo: z.string(), password: z.string() });
export type StudentAppSignIn = z.infer<typeof StudentAppSignIn>;

/** A file uploaded with a ticket, now attached to something. */
export const AttachFile = z.object({
  key: z.string().min(1).max(300),
  contentType: z.string().min(3).max(120),
  size: z.number().int().positive(),
  name: z.string().trim().min(1).max(200).optional(),
});
export type AttachFile = z.infer<typeof AttachFile>;

export const AddDocument = AttachFile.extend({ kind: DocumentKind, label: optionalText(80) });
export type AddDocument = z.input<typeof AddDocument>;

/* ----------------------------------------------------------------- staff */

const StaffProfileFields = {
  employeeNo: z
    .union([
      z
        .string()
        .trim()
        .max(30)
        .regex(/^[A-Za-z0-9/._-]+$/, "Use letters, numbers and / . _ - only.")
        .transform((v) => v.toUpperCase()),
      z.literal("").transform(() => null),
    ])
    .nullable()
    .optional(),
  designation: optionalText(60),
  department: optionalText(60),
  joinedOn: IsoDate.nullable().optional(),
  gender: Gender.nullable().optional(),
  dateOfBirth: IsoDate.nullable().optional(),
  qualification: optionalText(120),
  address: optionalText(300),
};

export const StaffProfileInput = z.object(StaffProfileFields);
export type StaffProfileInput = z.input<typeof StaffProfileInput>;

/**
 * A member of staff's own profile, from the app: the design lets them change
 * their photo and contact details, and everything else goes through the office.
 * The mobile number and email are their sign-in (at every school they use), so
 * the office changes those; the address is theirs to keep up to date.
 */
export const MyProfileInput = z.object({ address: optionalText(300) });
export type MyProfileInput = z.input<typeof MyProfileInput>;

export const STAFF_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const STAFF_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const MyPhotoUpload = z.object({
  contentType: z.enum(STAFF_PHOTO_TYPES, "Use a JPG, PNG or WebP photo."),
  size: z.number().int().positive().max(STAFF_PHOTO_MAX_BYTES, "The photo must be 5 MB or smaller."),
  name: z.string().trim().min(1).max(200).optional(),
});
export type MyPhotoUpload = z.infer<typeof MyPhotoUpload>;
export const MyPhotoConfirm = MyPhotoUpload.extend({ key: z.string().min(10).max(300) });
export type MyPhotoConfirm = z.infer<typeof MyPhotoConfirm>;

/** A new member of staff: their account, role and profile together. */
export const AddStaff = z
  .object({
    name: PersonName,
    phone: z.union([Phone, z.literal("").transform(() => undefined)]).optional(),
    email: z.union([Email, z.literal("").transform(() => undefined)]).optional(),
    roleId: z.uuid("Pick a role."),
    ...StaffProfileFields,
  })
  .refine((v) => v.phone || v.email, { message: "Add a mobile number or an email to sign in with.", path: ["phone"] });
export type AddStaff = z.input<typeof AddStaff>;

export const StaffQuery = z.object({
  q: z.string().trim().max(80).optional(),
  roleId: z.uuid().optional(),
  status: z.enum(["active", "suspended", "all"]).default("active"),
});
export type StaffQuery = z.input<typeof StaffQuery>;

export const StaffListItem = z.object({
  membershipId: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  role: z.object({ id: z.uuid(), name: z.string(), color: z.string(), key: z.string().nullable() }),
  status: z.enum(["active", "suspended"]),
  employeeNo: z.string().nullable(),
  designation: z.string().nullable(),
  department: z.string().nullable(),
  photoUrl: z.string().nullable(),
  /** "Class teacher of 6 A" */
  classTeacherOf: z.array(z.string()),
  /** subject-teacher assignments this year (one per subject per section) */
  subjects: z.number().int(),
  /** the subjects they teach this year, each once, in class order */
  teaches: z.array(z.string()),
  lastSignInAt: z.string().nullable(),
});
export type StaffListItem = z.infer<typeof StaffListItem>;

export const StaffDetail = StaffListItem.extend({
  joinedOn: IsoDate.nullable(),
  gender: Gender.nullable(),
  dateOfBirth: IsoDate.nullable(),
  qualification: z.string().nullable(),
  address: z.string().nullable(),
  /** what they teach this year */
  classes: z.array(
    z.object({
      sectionId: z.uuid(),
      label: z.string(),
      kind: z.enum(["class_teacher", "subject_teacher"]),
      subjectId: z.uuid().nullable(),
      subject: z.string().nullable(),
    }),
  ),
});
export type StaffDetail = z.infer<typeof StaffDetail>;

/** A staff role as the staff screens show it: how many people have it, and whether the caller may give it. */
export const StaffRoleOption = z.object({
  id: z.uuid(),
  name: z.string(),
  color: z.string(),
  key: z.string().nullable(),
  description: z.string().nullable(),
  /** active staff with this role */
  count: z.number().int(),
  /** false when the role can do things the caller can't (only someone who manages roles may give it) */
  mayGive: z.boolean(),
});
export type StaffRoleOption = z.infer<typeof StaffRoleOption>;

export const AddStaffResult = z.object({
  staff: StaffDetail,
  existingPerson: z.boolean(),
  /** a new person with only an email gets a temporary password, shown once; with a mobile number they sign in by SMS code */
  temporaryPassword: z.string().nullable(),
});
export type AddStaffResult = z.infer<typeof AddStaffResult>;

/** 98•••••345: enough to recognise a number without giving it away. */
export function maskPhone(phone: string) {
  const local = phone.replace(/^\+91/, "");
  return local.length < 6 ? "•••" : `${local.slice(0, 2)}${"•".repeat(local.length - 5)}${local.slice(-3)}`;
}

/** A parent's child in the app (a student sees themselves): who, and their class this year. */
export const MyChild = z.object({
  id: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  /** "6 A" this year; null when not in a class this year */
  classLabel: z.string().nullable(),
  rollNo: z.number().int().nullable(),
  photoUrl: z.string().nullable(),
  /** how this parent is related ("Father"); null for the student themselves */
  relation: z.string().nullable(),
  /** admitted into next year ahead of its start: the class they join, and the year */
  joining: z.object({ year: z.string(), classLabel: z.string() }).nullable(),
  /** left the school: the leaving day and the last day the family can see past records (read-only, nothing new) */
  left: z.object({ on: IsoDate, until: IsoDate }).nullable().default(null),
  /** the years the child was in a class here, newest first, for the read-only year picker */
  years: z.array(z.lazy(() => ChildYear)).default([]),
});
export type MyChild = z.infer<typeof MyChild>;

export const ChildYear = z.object({
  id: z.uuid(),
  name: z.string(),
  /** the child's class that year ("5 A") */
  classLabel: z.string().nullable(),
  current: z.boolean(),
});
export type ChildYear = z.infer<typeof ChildYear>;

/** A family screen of past records: one child (their first when not given) and one year (this year, or a leaver's last year, when not given). */
export const FamilyYearQuery = z.object({ studentId: z.uuid().optional(), year: z.uuid().optional() });
export type FamilyYearQuery = z.infer<typeof FamilyYearQuery>;

/* ------------------------------------------------------------------ leavers */

/** How long parents of a child who has left keep read-only access to past records: none, a month, three, six or a year. */
export const LEAVER_DAYS = [0, 30, 90, 180, 365] as const;
export const LeaverDays = z.union([z.literal(0), z.literal(30), z.literal(90), z.literal(180), z.literal(365)], {
  error: "Pick how long parents keep access.",
});
export type LeaverDays = z.infer<typeof LeaverDays>;

export const LeaverSettings = z.object({
  days: LeaverDays,
  /** students who left and whose parents can still see past records today */
  inWindow: z.number().int().default(0),
});
export type LeaverSettings = z.infer<typeof LeaverSettings>;
export const UpdateLeaverSettings = z.object({ days: LeaverDays });

/** "3 months" */
export function leaverDaysLabel(days: number) {
  if (days === 0) return "no time";
  if (days === 30) return "1 month";
  if (days === 365) return "1 year";
  if (days % 30 === 0) return `${days / 30} months`;
  return `${days} days`;
}
