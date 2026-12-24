import { z } from "zod";
import { IsoDateTime } from "./common";
import { FileRef } from "./files";
import { AttachFile } from "./people";

/*
 * Module 6: one way to tell people things. Every message lands in the app's
 * inbox (a notifications row, so nothing is lost when a push fails); the
 * worker then pushes it to the person's phones, and sends an SMS or WhatsApp
 * message where the school's settings say so.
 */

// ---------------------------------------------------------------------------
// Notifications: the inbox, phones and what each person mutes
// ---------------------------------------------------------------------------

/** What a message is about. People can mute a category's pushes; urgent ones always come through. */
export const NOTIFY_CATEGORIES = {
  notice: { label: "Notices", hint: "Circulars, events and holidays from the school" },
  homework: { label: "Homework", hint: "Homework and what was taught in class" },
  attendance: { label: "Attendance", hint: "When your child is marked absent" },
  fees: { label: "Fees", hint: "Dues, reminders and receipts" },
  exams: { label: "Exams and results", hint: "Date sheets, marks and report cards" },
  requests: { label: "Requests", hint: "Leave, meetings, certificates and other requests, and their answers" },
} as const;
export type NotifyCategory = keyof typeof NOTIFY_CATEGORIES;
export const NotifyCategory = z.enum(Object.keys(NOTIFY_CATEGORIES) as [NotifyCategory, ...NotifyCategory[]]);

export const NotificationView = z.object({
  id: z.uuid(),
  category: z.string(),
  title: z.string(),
  body: z.string(),
  urgent: z.boolean(),
  /** what it opens in the app, e.g. { noticeId } */
  data: z.record(z.string(), z.string()),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationView = z.infer<typeof NotificationView>;

export const NotificationPage = z.object({ items: z.array(NotificationView), nextCursor: z.string().nullable(), unread: z.number().int() });
export type NotificationPage = z.infer<typeof NotificationPage>;

export const NotificationQuery = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unread: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const PushPlatform = z.enum(["ios", "android", "web"]);
export const AppLocale = z.enum(["en", "hi"]);
export type AppLocale = z.infer<typeof AppLocale>;

/** The app registers its push token after sign-in (and again when it changes). */
export const RegisterDevice = z.object({
  token: z
    .string()
    .trim()
    .max(200)
    .regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, "This isn't a push token from the app."),
  platform: PushPlatform,
  locale: AppLocale.default("en"),
  /** a branded app's school code: pushes from other schools don't go to it */
  brand: z.string().trim().max(40).optional(),
});
export type RegisterDevice = z.input<typeof RegisterDevice>;

export const NotifyPrefs = z.object({ muted: z.array(NotifyCategory).max(10) });
export type NotifyPrefs = z.infer<typeof NotifyPrefs>;

export const NotifyPrefsView = NotifyPrefs.extend({
  /** the categories this person can get in this school (a parent doesn't get staff matters) */
  categories: z.array(z.object({ key: NotifyCategory, label: z.string(), hint: z.string() })),
  devices: z.number().int(),
});
export type NotifyPrefsView = z.infer<typeof NotifyPrefsView>;

// ---------------------------------------------------------------------------
// The school's channels: when a message also goes by SMS or WhatsApp
// ---------------------------------------------------------------------------

export const CHANNEL_RULES = ["never", "no_app", "always"] as const;
export const ChannelRule = z.enum(CHANNEL_RULES);
export type ChannelRule = z.infer<typeof ChannelRule>;
export const CHANNEL_RULE_LABEL: Record<ChannelRule, string> = {
  never: "Never",
  no_app: "Only people without the app",
  always: "Everyone",
};

/** The kinds of message a school sets channels for. */
export const NOTIFY_KINDS = {
  notice: { label: "Notices", hint: "Everyday notices: events, holidays, circulars" },
  urgent: { label: "Urgent notices", hint: "Notices marked urgent: closures, emergencies" },
  attendance: { label: "Absence alerts", hint: "The same day a child is marked absent" },
  fees: { label: "Fee reminders", hint: "Before a due date and while a fee is overdue" },
  receipt: { label: "Fee receipts", hint: "When the school receives a payment" },
} as const;
export type NotifyKind = keyof typeof NOTIFY_KINDS;

const Channels = z.object({ sms: ChannelRule, whatsapp: ChannelRule });
type Channels = z.infer<typeof Channels>;
const NEVER: Channels = { sms: "never", whatsapp: "never" };
export const DEFAULT_NOTIFY_SETTINGS = {
  notice: NEVER,
  urgent: { sms: "no_app", whatsapp: "never" },
  attendance: { sms: "no_app", whatsapp: "never" },
  fees: { sms: "no_app", whatsapp: "never" },
  receipt: NEVER,
} as const satisfies Record<NotifyKind, Channels>;
/** Kinds added later are optional, so settings saved before them still read. */
export const NotifySettings = z.object({
  notice: Channels,
  urgent: Channels,
  attendance: Channels,
  fees: Channels.default(DEFAULT_NOTIFY_SETTINGS.fees),
  receipt: Channels.default(DEFAULT_NOTIFY_SETTINGS.receipt),
});
export type NotifySettings = z.infer<typeof NotifySettings>;

/** The school's settings with what the platform can send and this month's SMS use. */
export const NotifySettingsView = z.object({
  settings: NotifySettings,
  /** SMS and WhatsApp work only once the platform has a provider for them */
  available: z.object({ sms: z.boolean(), whatsapp: z.boolean() }),
  smsThisMonth: z.number().int(),
  /** the plan's monthly SMS allowance (null: no limit) */
  smsLimit: z.number().int().nullable(),
  /** people in the school with the app on at least one phone, of everyone */
  withApp: z.number().int(),
  people: z.number().int(),
});
export type NotifySettingsView = z.infer<typeof NotifySettingsView>;

// ---------------------------------------------------------------------------
// Notices
// ---------------------------------------------------------------------------

export const NOTICE_TAGS = {
  general: "General",
  event: "Event",
  holiday: "Holiday",
  exam: "Exam",
  fees: "Fees",
  meeting: "Meeting",
} as const;
export type NoticeTag = keyof typeof NOTICE_TAGS;
export const NoticeTag = z.enum(Object.keys(NOTICE_TAGS) as [NoticeTag, ...NoticeTag[]]);

export const NoticeStatus = z.enum(["draft", "scheduled", "sent", "cancelled"]);
export type NoticeStatus = z.infer<typeof NoticeStatus>;
export const NOTICE_STATUS_LABEL: Record<NoticeStatus, string> = { draft: "Draft", scheduled: "Scheduled", sent: "Sent", cancelled: "Cancelled" };

export const NoticeTo = z.enum(["parents", "students", "staff"]);
export type NoticeTo = z.infer<typeof NoticeTo>;
export const NOTICE_TO_LABEL: Record<NoticeTo, string> = { parents: "Parents", students: "Students", staff: "Staff" };

/**
 * Who a notice goes to. Parents and students: of the classes and sections
 * picked, or the whole school when none are. Staff: everyone on the staff, or
 * the roles picked.
 */
export const NoticeAudience = z.object({
  to: z.array(NoticeTo).min(1, "Pick who the notice is for.").max(3),
  classIds: z.array(z.uuid()).max(100).default([]),
  sectionIds: z.array(z.uuid()).max(300).default([]),
  roleIds: z.array(z.uuid()).max(50).default([]),
  /** chosen students (the school's senders only): their parents, and the students themselves with "students"; in place of classes and sections */
  studentIds: z.array(z.uuid()).max(200, "Pick up to 200 students.").default([]),
});
export type NoticeAudience = z.output<typeof NoticeAudience>;
export type NoticeAudienceInput = z.input<typeof NoticeAudience>;

/** Finding students to send a notice to, by name or admission number (the school's senders). */
export const NoticeStudentQuery = z.object({ q: z.string().trim().min(1, "Type a name or admission number.").max(80) });
export type NoticeStudentQuery = z.infer<typeof NoticeStudentQuery>;
export const NoticeStudent = z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), classLabel: z.string() });
export type NoticeStudent = z.infer<typeof NoticeStudent>;
export const NoticeStudentList = z.object({ items: z.array(NoticeStudent) });
export type NoticeStudentList = z.infer<typeof NoticeStudentList>;

/** An attachment kept from before ({ fileId }) or just uploaded with a ticket. */
export const NoticeAttachmentInput = z.union([z.object({ fileId: z.uuid() }), AttachFile]);

const text = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .min(min, message)
    .max(max, `Keep it under ${max.toLocaleString("en-IN")} characters.`);

export const NoticeInput = z.object({
  title: text(3, 150, "Give the notice a title."),
  body: text(1, 5000, "Write the notice."),
  tag: NoticeTag.default("general"),
  urgent: z.boolean().default(false),
  needsAck: z.boolean().default(false),
  audience: NoticeAudience,
  attachments: z.array(NoticeAttachmentInput).max(5, "Attach up to 5 files.").default([]),
});
export type NoticeInput = z.input<typeof NoticeInput>;

/** Send now, or at a time (scheduled) when sendAt is in the future. */
export const SendNotice = z.object({ sendAt: IsoDateTime.optional() });
export type SendNotice = z.infer<typeof SendNotice>;

export const NoticeQuery = z.object({
  status: z.enum(["all", ...NoticeStatus.options]).default("all"),
  q: z.string().trim().max(100).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

/** Notices as Excel: the list's filters, every page, with how many read and acknowledged. */
export const NoticeExportQuery = NoticeQuery.omit({ cursor: true, limit: true });

export const NoticeCounts = z.object({ total: z.number().int(), read: z.number().int(), acknowledged: z.number().int() });
export type NoticeCounts = z.infer<typeof NoticeCounts>;

export const NoticeListItem = z.object({
  id: z.uuid(),
  title: z.string(),
  excerpt: z.string(),
  tag: NoticeTag,
  urgent: z.boolean(),
  needsAck: z.boolean(),
  status: NoticeStatus,
  audienceLabel: z.string(),
  sendAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  counts: NoticeCounts,
  attachments: z.number().int(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NoticeListItem = z.infer<typeof NoticeListItem>;

export const NoticePage = z.object({
  items: z.array(NoticeListItem),
  nextCursor: z.string().nullable(),
  /** how many of the school's notices (that this person may see) are in each state */
  statusCounts: z.record(NoticeStatus, z.number().int()),
});
export type NoticePage = z.infer<typeof NoticePage>;

export const NoticeGroupStats = z.object({
  key: z.string(),
  label: z.string(),
  total: z.number().int(),
  read: z.number().int(),
  acknowledged: z.number().int(),
});
export type NoticeGroupStats = z.infer<typeof NoticeGroupStats>;

export const NoticeDetail = NoticeListItem.extend({
  body: z.string(),
  audience: NoticeAudience,
  files: z.array(FileRef),
  /** read and acknowledged by parents, students and staff */
  byGroup: z.array(NoticeGroupStats),
  /** and per section, for parents and students */
  bySection: z.array(NoticeGroupStats),
  /** how the message went out: pushes, texts and WhatsApp messages; noApp: people with no phone signed in to get the push */
  deliveries: z.object({ push: z.number().int(), sms: z.number().int(), whatsapp: z.number().int(), failed: z.number().int(), noApp: z.number().int() }),
  /** this person may still change it (a draft or a scheduled notice they may send) */
  canEdit: z.boolean(),
  /** the chosen students, when it went to chosen students: names and classes, as the picker shows them */
  students: z.array(z.object({ id: z.uuid(), name: z.string(), classLabel: z.string().nullable() })),
});
export type NoticeDetail = z.infer<typeof NoticeDetail>;

export const ReceiptQuery = z.object({
  filter: z.enum(["all", "unread", "read", "unacknowledged", "acknowledged"]).default("all"),
  group: z.enum(["parent", "student", "staff"]).optional(),
  sectionId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ReceiptView = z.object({
  id: z.uuid(),
  name: z.string(),
  as: z.enum(["parent", "student", "staff"]),
  /** whose notice it is, for parents and students ("Aarav Gupta, 6 A") */
  about: z.string().nullable(),
  /** a mobile number the office can call, when the viewer may see contacts */
  phone: z.string().nullable(),
  hasApp: z.boolean(),
  readAt: z.string().nullable(),
  acknowledgedAt: z.string().nullable(),
});
export type ReceiptView = z.infer<typeof ReceiptView>;
export const ReceiptPage = z.object({ items: z.array(ReceiptView), nextCursor: z.string().nullable() });
export type ReceiptPage = z.infer<typeof ReceiptPage>;

/** Who would get a notice, before sending it. */
export const AudiencePreview = z.object({
  label: z.string(),
  total: z.number().int(),
  parents: z.number().int(),
  students: z.number().int(),
  staff: z.number().int(),
  /** of those, people without the app on any phone (they see it by SMS or WhatsApp, if the school sends one) */
  withoutApp: z.number().int(),
});
export type AudiencePreview = z.infer<typeof AudiencePreview>;

/** What the sender may pick: whole school or only their own sections. */
export const NoticeOptions = z.object({
  scope: z.enum(["school", "own"]),
  to: z.array(NoticeTo),
  classes: z.array(z.object({ id: z.uuid(), name: z.string(), sections: z.array(z.object({ id: z.uuid(), name: z.string(), label: z.string() })) })),
  roles: z.array(z.object({ id: z.uuid(), name: z.string(), color: z.string() })),
});
export type NoticeOptions = z.infer<typeof NoticeOptions>;

// ---------------------------------------------------------------------------
// The app's side: my notices
// ---------------------------------------------------------------------------

export const MyNoticeItem = z.object({
  id: z.uuid(),
  title: z.string(),
  excerpt: z.string(),
  tag: NoticeTag,
  urgent: z.boolean(),
  needsAck: z.boolean(),
  about: z.string().nullable(),
  from: z.string().nullable(),
  sentAt: z.string(),
  readAt: z.string().nullable(),
  acknowledgedAt: z.string().nullable(),
  attachments: z.number().int(),
});
export type MyNoticeItem = z.infer<typeof MyNoticeItem>;
export const MyNoticePage = z.object({ items: z.array(MyNoticeItem), nextCursor: z.string().nullable(), unread: z.number().int() });
export type MyNoticePage = z.infer<typeof MyNoticePage>;

export const MyNoticeDetail = MyNoticeItem.extend({ body: z.string(), files: z.array(FileRef) });
export type MyNoticeDetail = z.infer<typeof MyNoticeDetail>;

/** The first line or so of a notice, for lists. */
export function excerpt(body: string, max = 140): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** "Parents of 6 A and 6 B", "Everyone", "Staff (Teachers)": the audience in words. */
export function audienceLabel(a: NoticeAudience, names: { sections: string[]; classes: string[]; roles: string[]; students?: string[] }): string {
  const where = [...names.classes, ...names.sections];
  const joinList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const short = (xs: string[]) => joinList(xs.length > 4 ? [...xs.slice(0, 3), `${xs.length - 3} more`] : xs);
  const families = a.to.filter((t) => t !== "staff");
  const students = names.students ?? [];
  const parts: string[] = [];
  if (families.length && students.length) {
    // "Parents of Aarav Gupta and Diya Shekhawat", "Aarav Gupta and Diya Shekhawat, and their parents"
    const who = short(students);
    parts.push(families.length === 2 ? `${who}, and their parents` : families[0] === "parents" ? `Parents of ${who}` : `${who} (students)`);
  } else if (families.length) {
    const who = families.length === 2 ? "Parents and students" : NOTICE_TO_LABEL[families[0]!];
    parts.push(where.length ? `${who} of ${short(where)}` : `${who} of the whole school`);
  }
  if (a.to.includes("staff")) parts.push(names.roles.length ? `Staff (${joinList(names.roles)})` : "All staff");
  if (a.to.length === 3 && !where.length && !students.length && !names.roles.length) return "Everyone in the school";
  return parts.join("; ");
}
