import { z } from "zod";
import { Phone } from "./auth";

/**
 * Privacy under India's DPDP Act 2023: the notice parents accept in the app,
 * the log of staff opening a child's record, and families' requests for a
 * copy of their data, a correction or deletion.
 */

/** The notice's version. Change it when what the notice says changes: parents then read and accept it again. */
export const PRIVACY_VERSION = "2026-12";

// ---------------------------------------------------------------------------
// The notice
// ---------------------------------------------------------------------------

export type NoticeSection = { heading: string; body: string };
export type NoticeLocale = "en" | "hi";

/** The school's contact for questions about data; the office when the school hasn't named anyone. */
export const PrivacyContact = z.object({
  name: z.string().trim().min(2, "Enter a name or a designation.").max(80),
  phone: Phone.optional().or(z.literal("").transform(() => undefined)),
  email: z
    .email("Enter a valid email address.")
    .max(120)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});
export type PrivacyContact = z.infer<typeof PrivacyContact>;

const NOTICE: Record<NoticeLocale, (school: string, contact: string) => NoticeSection[]> = {
  en: (school, contact) => [
    {
      heading: "Who looks after your data",
      body: `${school} uses this app to run the school and is responsible for your family's data. The company that runs the app keeps the data for the school and uses it for nothing else.`,
    },
    {
      heading: "What is kept",
      body: "Your child's name, date of birth, photo, class, attendance, homework, marks, report cards, fees and receipts, and the documents given at admission. Your name, how you are related to the child, and your phone number. The messages the school sends you.",
    },
    {
      heading: "Why",
      body: "To teach and look after your child: absence alerts, the timetable, homework, results, fee reminders and receipts, and notices from the school. Nothing is sold and there are no advertisements.",
    },
    {
      heading: "Who can see it",
      body: "Only school staff whose work needs it, by their role: a teacher sees their own classes, the accounts office sees fees. Each time a member of staff opens your child's record, it is logged.",
    },
    {
      heading: "How long it is kept",
      body: "While your child studies here. After they leave, the school keeps what the law asks of it (fee receipts and the admission and transfer register) and deletes the rest when you ask.",
    },
    {
      heading: "What you can ask for",
      body: `A copy of your child's data, a correction, or deletion, from Account, then Privacy, in this app. Asking for deletion also withdraws this consent. For questions or a complaint, contact ${contact}. You can also complain to the Data Protection Board of India.`,
    },
  ],
  hi: (school, contact) => [
    {
      heading: "आपके डेटा की ज़िम्मेदारी किसकी है",
      body: `${school} स्कूल चलाने के लिए इस ऐप का उपयोग करता है और आपके परिवार के डेटा की ज़िम्मेदारी स्कूल की है। ऐप चलाने वाली कंपनी यह डेटा स्कूल के लिए रखती है और किसी और काम में नहीं लेती।`,
    },
    {
      heading: "क्या रखा जाता है",
      body: "आपके बच्चे का नाम, जन्म तिथि, फ़ोटो, कक्षा, उपस्थिति, होमवर्क, अंक, रिपोर्ट कार्ड, फ़ीस और रसीदें, और प्रवेश के समय दिए गए दस्तावेज़। आपका नाम, बच्चे से आपका रिश्ता और आपका फ़ोन नंबर। स्कूल द्वारा आपको भेजे गए संदेश।",
    },
    {
      heading: "किसलिए",
      body: "आपके बच्चे की पढ़ाई और देखभाल के लिए: अनुपस्थिति की सूचना, समय-सारणी, होमवर्क, परिणाम, फ़ीस के रिमाइंडर और रसीदें, और स्कूल की सूचनाएँ। कुछ भी बेचा नहीं जाता और कोई विज्ञापन नहीं होते।",
    },
    {
      heading: "इसे कौन देख सकता है",
      body: "केवल स्कूल के वे कर्मचारी जिनके काम के लिए यह ज़रूरी है, उनकी भूमिका के अनुसार: शिक्षक अपनी कक्षाएँ देखते हैं, लेखा विभाग फ़ीस देखता है। जब भी कोई कर्मचारी आपके बच्चे का रिकॉर्ड खोलता है, उसका लेखा रखा जाता है।",
    },
    {
      heading: "कितने समय तक रखा जाता है",
      body: "जब तक आपका बच्चा यहाँ पढ़ता है। स्कूल छोड़ने के बाद, स्कूल वह रखता है जो क़ानून माँगता है (फ़ीस की रसीदें और प्रवेश व स्थानांतरण रजिस्टर) और आपके कहने पर बाकी हटा देता है।",
    },
    {
      heading: "आप क्या माँग सकते हैं",
      body: `इस ऐप में खाता, फिर गोपनीयता में जाकर अपने बच्चे के डेटा की प्रति, सुधार या उसे हटाने का अनुरोध। हटाने का अनुरोध करने से यह सहमति भी वापस हो जाती है। प्रश्न या शिकायत के लिए ${contact} से संपर्क करें। आप भारत के डेटा संरक्षण बोर्ड में भी शिकायत कर सकते हैं।`,
    },
  ],
};

/** How the contact reads in the notice: "Mrs. Rao, the office (98290 12345, office@school.in)". */
export function contactLine(contact: PrivacyContact | null | undefined, locale: NoticeLocale = "en") {
  if (!contact) return locale === "hi" ? "स्कूल ऑफ़िस" : "the school office";
  const ways = [contact.phone, contact.email].filter(Boolean).join(", ");
  return ways ? `${contact.name} (${ways})` : contact.name;
}

/** The notice for a school, in English or Hindi. */
export function privacyNotice(schoolName: string, contact: PrivacyContact | null | undefined, locale: NoticeLocale = "en"): NoticeSection[] {
  return NOTICE[locale](schoolName, contactLine(contact, locale));
}

/** What the app shows before a parent's first use, and on Account > Privacy. */
export const PrivacyView = z.object({
  version: z.string(),
  schoolName: z.string(),
  contact: PrivacyContact.nullable(),
  /** when this person accepted this version (null: not yet) */
  acceptedAt: z.string().nullable(),
  /** whether this person must accept before using the app (parents) */
  needed: z.boolean(),
});
export type PrivacyView = z.infer<typeof PrivacyView>;

export const AcceptPrivacy = z.object({ version: z.string().max(20) });
export type AcceptPrivacy = z.input<typeof AcceptPrivacy>;

// ---------------------------------------------------------------------------
// Who opened a child's record
// ---------------------------------------------------------------------------

export const RECORD_AREAS = {
  profile: "Profile",
  documents: "Documents",
  fees: "Fees",
  marks: "Marks",
  report_card: "Report card",
} as const;
export type RecordArea = keyof typeof RECORD_AREAS;
export const RecordArea = z.enum(Object.keys(RECORD_AREAS) as [RecordArea, ...RecordArea[]]);

/** Views of the same thing by the same person closer than this are one entry. */
export const ACCESS_COALESCE_MINUTES = 10;

export const RecordAccessView = z.object({
  id: z.uuid(),
  at: z.string(),
  area: RecordArea,
  userId: z.uuid().nullable(),
  actorName: z.string(),
  roleName: z.string(),
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() }),
  ip: z.string().nullable(),
});
export type RecordAccessView = z.infer<typeof RecordAccessView>;

export const AccessLogQuery = z.object({
  studentId: z.uuid().optional(),
  userId: z.uuid().optional(),
  area: RecordArea.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  cursor: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AccessLogQuery = z.input<typeof AccessLogQuery>;

export const AccessLogPage = z.object({ items: z.array(RecordAccessView), nextCursor: z.string().nullable() });
export type AccessLogPage = z.infer<typeof AccessLogPage>;

// ---------------------------------------------------------------------------
// Families' requests
// ---------------------------------------------------------------------------

export const DATA_REQUEST_KINDS = {
  copy: { label: "A copy of our data", short: "Copy" },
  correct: { label: "Correct something", short: "Correction" },
  erase: { label: "Delete our data", short: "Deletion" },
} as const;
export type DataRequestKind = keyof typeof DATA_REQUEST_KINDS;
export const DataRequestKind = z.enum(Object.keys(DATA_REQUEST_KINDS) as [DataRequestKind, ...DataRequestKind[]]);

export const DATA_REQUEST_STATUS = {
  open: "Waiting for the school",
  working: "Being made",
  done: "Done",
  declined: "Declined",
} as const;
export type DataRequestStatus = keyof typeof DATA_REQUEST_STATUS;
export const DataRequestStatus = z.enum(Object.keys(DATA_REQUEST_STATUS) as [DataRequestStatus, ...DataRequestStatus[]]);

/** Days a family's copy can be downloaded. */
export const DATA_COPY_KEEP_DAYS = 14;

export const NewDataRequest = z
  .object({
    studentId: z.uuid(),
    kind: DataRequestKind,
    details: z.string().trim().max(1000).optional(),
  })
  .refine((r) => r.kind !== "correct" || (r.details?.length ?? 0) >= 5, {
    message: "Say what is wrong and what it should be.",
    path: ["details"],
  });
export type NewDataRequest = z.input<typeof NewDataRequest>;

export const DataRequestView = z.object({
  id: z.uuid(),
  kind: DataRequestKind,
  status: DataRequestStatus,
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), status: z.string(), erased: z.boolean() }),
  requestedBy: z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable() }),
  details: z.string().nullable(),
  reply: z.string().nullable(),
  handledBy: z.string().nullable(),
  handledAt: z.string().nullable(),
  createdAt: z.string(),
  /** a copy that can be downloaded until this time */
  copyReady: z.boolean(),
  expiresAt: z.string().nullable(),
  error: z.string().nullable(),
});
export type DataRequestView = z.infer<typeof DataRequestView>;

export const DataRequestQuery = z.object({ status: z.enum(["open", "closed", "all"]).default("open") });
export type DataRequestQuery = z.input<typeof DataRequestQuery>;

/** The school's answer to a correction or deletion request, or a refusal. */
export const AnswerDataRequest = z.object({
  action: z.enum(["done", "decline"]),
  reply: z.string().trim().max(1000).optional(),
});
export type AnswerDataRequest = z.input<typeof AnswerDataRequest>;

/** Carrying out a deletion: the admission number is typed to confirm. */
export const EraseStudentData = z.object({
  confirm: z.string().trim().max(40),
  reply: z.string().trim().max(1000).optional(),
});
export type EraseStudentData = z.input<typeof EraseStudentData>;

/** What a deletion takes away and what it keeps, shown before the school confirms. */
export const ErasePreview = z.object({
  allowed: z.boolean(),
  /** why not, when not allowed */
  reason: z.string().nullable(),
  removes: z.array(z.string()),
  keeps: z.array(z.string()),
});
export type ErasePreview = z.infer<typeof ErasePreview>;

/** Acceptance of the notice across the school's parents. */
export const PrivacySummary = z.object({
  version: z.string(),
  contact: PrivacyContact.nullable(),
  parents: z.number().int(),
  accepted: z.number().int(),
  open: z.number().int(),
});
export type PrivacySummary = z.infer<typeof PrivacySummary>;
