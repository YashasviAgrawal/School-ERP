import { z } from "zod";
import { Email, Phone } from "./auth";
import { Audience, GrantScope, PermissionKey } from "./permissions";

const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour.");

export const RoleInput = z.object({
  name: z.string().trim().min(2, "Give the role a name (at least 2 letters).").max(40, "Keep the name under 40 characters."),
  description: z.string().trim().max(200, "Keep the description under 200 characters.").nullish(),
  color: Color,
});
export type RoleInput = z.infer<typeof RoleInput>;

/** A new role, optionally starting from another role's permissions. */
export const CreateRole = RoleInput.extend({ copyFrom: z.uuid().nullish() });
export type CreateRole = z.infer<typeof CreateRole>;

export const UpdateRole = RoleInput.partial();
export type UpdateRole = z.infer<typeof UpdateRole>;

/** The whole set of a role's permissions: permission → "all" or "assigned". */
export const RoleGrants = z.object({ grants: z.partialRecord(PermissionKey, GrantScope) });
export type RoleGrants = z.infer<typeof RoleGrants>;

export const MemberBrief = z.object({ membershipId: z.uuid(), userId: z.uuid(), name: z.string() });

export const RoleSummary = z.object({
  id: z.uuid(),
  key: z.string().nullable(),
  name: z.string(),
  description: z.string().nullable(),
  color: z.string(),
  audience: Audience,
  editable: z.boolean(),
  /** permissions in effect (inside the school's plan) */
  permissionCount: z.number().int(),
  memberCount: z.number().int(),
  members: z.array(MemberBrief),
});
export type RoleSummary = z.infer<typeof RoleSummary>;

export const RoleDetail = RoleSummary.extend({
  /** every grant the role holds, inside the plan or not */
  grants: z.record(z.string(), GrantScope),
  /** the school plan's modules, so the editor can grey out the rest */
  modules: z.array(z.string()),
});
export type RoleDetail = z.infer<typeof RoleDetail>;

export const MemberStatus = z.enum(["active", "suspended"]);

export const TeamMember = z.object({
  membershipId: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.object({ id: z.uuid(), name: z.string(), color: z.string(), key: z.string().nullable() }),
  status: MemberStatus,
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
  /** devices signed in now */
  devices: z.number().int(),
  isYou: z.boolean(),
});
export type TeamMember = z.infer<typeof TeamMember>;

export const TeamQuery = z.object({
  audience: Audience.default("staff"),
  q: z.string().trim().max(80).optional(),
  roleId: z.uuid().optional(),
});
export type TeamQuery = z.input<typeof TeamQuery>;

/**
 * Give someone a staff role. If the email or number already belongs to a
 * person (another school, or a parent here), that person is added as they
 * are: their name and password are theirs, not this school's to change.
 */
export const AddMember = z
  .object({
    name: z.string().trim().min(2, "Enter the person's name.").max(80),
    email: z.union([Email, z.literal("").transform(() => undefined)]).optional(),
    phone: z.union([Phone, z.literal("").transform(() => undefined)]).optional(),
    roleId: z.uuid("Pick a role."),
    /** a first password for a new person; they can change it after signing in */
    password: z
      .string()
      .min(8, "Use at least 8 characters.")
      .max(128)
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and at least one number.")
      .optional()
      .or(z.literal("").transform(() => undefined)),
  })
  .refine((v) => v.email || v.phone, { message: "Enter an email or a mobile number.", path: ["email"] });
export type AddMember = z.input<typeof AddMember>;

export const UpdateMember = z.object({ roleId: z.uuid().optional(), status: MemberStatus.optional() });
export type UpdateMember = z.infer<typeof UpdateMember>;

export const AddMemberResult = z.object({ member: TeamMember, existingPerson: z.boolean(), passwordSet: z.boolean() });
export type AddMemberResult = z.infer<typeof AddMemberResult>;

/**
 * A new temporary password the school set for one of its staff, shown once.
 * Only for someone who belongs to this school alone: a person who also works
 * at, or has children in, another school keeps their password theirs (they
 * sign in with an SMS code and change it in Account).
 */
export const MemberPassword = z.object({ login: z.string(), password: z.string() });
export type MemberPassword = z.infer<typeof MemberPassword>;

export const AuditQuery = z.object({
  q: z.string().trim().max(80).optional(),
  entity: z.string().trim().max(40).optional(),
  action: z.string().trim().max(60).optional(),
  actorId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditQuery = z.input<typeof AuditQuery>;

export const AuditEntryView = z.object({
  id: z.uuid(),
  at: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  /** who or what the entry is about (a person's or role's name at the time) */
  subject: z.string().nullable(),
  actor: z.object({ id: z.string().nullable(), type: z.string(), name: z.string() }),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  ip: z.string().nullable(),
});
export type AuditEntryView = z.infer<typeof AuditEntryView>;

export const AuditPage = z.object({ items: z.array(AuditEntryView), nextCursor: z.string().nullable() });
export type AuditPage = z.infer<typeof AuditPage>;

/** What each audit action means, in words for the log viewer. */
export const AUDIT_ACTIONS: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "auth.password_changed": "Changed their password",
  "auth.password_set": "Set a password",
  "auth.password_reset": "Reset someone's password (platform team)",
  "auth.sign_out_everyone": "Signed everyone at the school out (platform team)",
  "role.create": "Created a role",
  "role.update": "Renamed or changed a role",
  "role.permissions": "Changed a role's permissions",
  "role.delete": "Deleted a role",
  "member.add": "Gave someone access",
  "member.role": "Changed someone's role",
  "member.status": "Changed someone's access",
  "member.sign_out": "Signed someone out on every device",
  "member.password": "Set a new password for someone",
  "team.sign_in_code": "Changed the sign-in code setting",
  "team.idle": "Changed how long staff stay signed in without use",
  "session.create": "Created an academic year",
  "session.prepare": "Set up next year",
  "session.rollover_decide": "Made year-end decisions",
  "session.rollover": "Closed the year",
  "class.quick_setup": "Set up classes in one go",
  "class.create": "Added a class",
  "class.update": "Edited a class",
  "class.reorder": "Reordered the classes",
  "class.delete": "Deleted a class",
  "class.subjects": "Changed a class's subjects",
  "section.create": "Added a section",
  "section.update": "Edited a section",
  "section.delete": "Deleted a section",
  "subject.create": "Added a subject",
  "subject.update": "Edited a subject",
  "subject.delete": "Deleted a subject",
  "assignment.class_teacher": "Chose a class teacher",
  "assignment.subject_teacher": "Chose a subject teacher",
  "student.admit": "Admitted a student",
  "student.update": "Edited a student's details",
  "student.move": "Moved a student to another section",
  "student.status": "Marked a student as left or admitted them again",
  "student.photo": "Changed a student's photo",
  "student.sign_in_given": "Gave a student an app sign-in",
  "student.sign_in_password": "Set a new password for a student's app sign-in",
  "student.sign_in_off": "Switched off a student's app sign-in",
  "student.document_add": "Added a student's document",
  "student.document_remove": "Removed a student's document",
  "student.import": "Imported students from Excel",
  "guardian.add": "Added a parent",
  "guardian.update": "Changed a parent's details",
  "guardian.remove": "Removed a parent",
  "guardian.phone": "Changed a parent's mobile number",
  "guardian.sign_out": "Signed a parent out of the app",
  "guardian.leavers": "Changed how long parents keep access after a child leaves",
  "guardian.link": "Linked a child to a parent's account (code sent to the parent)",
  "diary.settings": "Changed when families hear about the diary",
  "staff.add": "Added a member of staff",
  "staff.update": "Edited a staff profile",
  "staff.photo": "Changed a staff photo",
  "profile.update": "Changed their own profile",
  "profile.photo": "Changed their own photo",
  "staff.import": "Imported staff from Excel",
  "certificate.issue": "Issued a certificate",
  "certificate.cancel": "Cancelled a certificate",
  "notice.create": "Wrote a notice",
  "notice.update": "Edited a notice",
  "notice.send": "Sent a notice",
  "notice.schedule": "Scheduled a notice",
  "notice.cancel": "Cancelled a scheduled notice",
  "notice.delete": "Deleted a draft notice",
  "school.notify": "Changed how messages are sent",
  "school.profile": "Changed the school profile",
  "school.logo": "Changed the school's logo",
  "school.create": "Set up the school",
  "school.update": "Changed the school's details",
  "school.status": "Changed the school's status",
  "school.plan": "Changed the school's plan",
  "bells.create": "Set up a wing's bell timings",
  "bells.update": "Changed a wing's bell timings",
  "bells.delete": "Removed a wing",
  "timetable.set": "Set a period in the timetable",
  "timetable.clear": "Cleared a period in the timetable",
  "timetable.copy": "Copied a day of the timetable",
  "holiday.create": "Added a holiday",
  "holiday.update": "Changed a holiday",
  "holiday.delete": "Removed a holiday",
  "attendance.correct": "Corrected a past register",
  "attendance.period_correct": "Took or corrected a period's roll afterwards",
  "timetable.cover.away": "Marked a teacher away and gave out cover",
  "timetable.cover.update": "Changed the cover for an absent teacher",
  "timetable.cover.remove": "Called off the cover for a teacher",
  "calendar.event.create": "Added an event to the calendar",
  "calendar.event.update": "Changed a calendar event",
  "calendar.event.remove": "Removed or called off a calendar event",
  "syllabus.create": "Wrote a class's syllabus",
  "syllabus.update": "Changed a class's syllabus",
  "syllabus.adopt": "Took a syllabus from a template",
  "syllabus.delete": "Removed a class's syllabus",
  "lesson.delete": "Removed a lesson from the daily log",
  "homework.create": "Set homework",
  "homework.delete": "Removed homework",
  "exam.create": "Added an exam",
  "exam.update": "Renamed an exam or changed its weight",
  "exam.delete": "Removed an exam",
  "exam.datesheet": "Made or changed a class's date sheet",
  "exam.datesheet_send": "Sent a date sheet to families",
  "marks.return": "Sent a mark sheet back",
  "marks.change": "Changed a mark after the results went out",
  "results.publish": "Published a class's results",
  "tests.create": "Set a class test",
  "tests.update": "Changed a class test",
  "tests.remove": "Removed a class test",
  "tests.publish": "Sent a class test's marks to families",
  "tests.settings": "Changed how class test marks go out",
  "grading.update": "Changed the grading scale",
  "fees.head_create": "Added a fee head",
  "fees.head_update": "Changed a fee head",
  "fees.head_archive": "Archived a fee head",
  "fees.head_restore": "Brought back a fee head",
  "fees.head_delete": "Deleted a fee head",
  "fees.concession_create": "Added a concession",
  "fees.concession_update": "Changed a concession",
  "fees.concession_archive": "Archived a concession",
  "fees.concession_delete": "Deleted a concession",
  "fees.plan_save": "Saved a class's fee plan",
  "fees.plan_publish": "Published a class's fee plan",
  "fees.plan_unpublish": "Took a fee plan back to draft",
  "fees.plan_copy": "Copied a fee plan to other classes",
  "fees.plan_delete": "Deleted a class's fee plan",
  "fees.settings": "Changed the late fine, receipts or reminders",
  "fees.gateway": "Changed online fee payment",
  "fees.receipt": "Took a fee payment",
  "fees.receipt_cancel": "Cancelled a fee receipt",
  "fees.refund": "Refunded money paid ahead",
  "fees.carry": "Carried money paid ahead into next year",
  "fees.credit_cancel": "Undid a refund or carry-over",
  "fees.fine_waive": "Let a late fine go",
  "fees.student_heads": "Changed a student's added fees",
  "fees.student_concessions": "Changed a student's concessions",
  "fees.follow_up": "Noted a call about fees",
  "fees.remind": "Sent fee reminders",
  "privacy.contact": "Changed the privacy contact",
  "privacy.request": "Recorded a family's request about their data",
  "privacy.answer": "Answered a family's request about their data",
  "privacy.decline": "Declined a family's request about their data",
  "privacy.copy": "Made a copy of a child's data for the family",
  "privacy.erase": "Deleted a child's details",
  "requests.settings": "Changed what parents can ask for, or the reminder",
  "school.export": "Exported all of the school's data (platform team)",
  "data.export": "Downloaded a list to Excel",
};

/** How long the admin panel waits, without use, before signing staff out (design document: "auto-logout when idle"). */
export const IDLE_MINUTES = [15, 30, 60, 120, 240] as const;
export type IdleMinutes = (typeof IDLE_MINUTES)[number];

/** "30 minutes", "1 hour", "4 hours". */
export const idleLabel = (n: number) => (n < 60 ? `${n} minutes` : n === 60 ? "1 hour" : `${n / 60} hours`);

export const SignInSettings = z.object({
  idleMinutes: z
    .number()
    .int()
    .refine((n): n is IdleMinutes => (IDLE_MINUTES as readonly number[]).includes(n), "Choose 15, 30, 60, 120 or 240 minutes."),
  /** the admin panel asks for a code by SMS after the password */
  signInCode: z.boolean(),
});
export type SignInSettings = z.infer<typeof SignInSettings>;

/** Change one setting or both. */
export const UpdateSignInSettings = SignInSettings.partial().refine((s) => s.idleMinutes !== undefined || s.signInCode !== undefined, "Nothing to change.");
export type UpdateSignInSettings = z.infer<typeof UpdateSignInSettings>;

/** The settings, and the staff on the panel with no mobile number: they can't get the code, so they sign in with the password alone. */
export const SignInSettingsView = SignInSettings.extend({
  withoutMobile: z.object({ count: z.number().int(), names: z.array(z.string()) }),
});
export type SignInSettingsView = z.infer<typeof SignInSettingsView>;
