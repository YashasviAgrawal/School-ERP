import { z } from "zod";
import { CertificateKind } from "./certificates";
import { IsoDate, IsoDateTime } from "./common";
import { BLOOD_GROUPS, Gender } from "./people";

/*
 * Parent requests. A parent picks the child and what they need: leave, a
 * meeting with the teacher, an answer to a question, a certificate, or a
 * correction to the child's profile. Leave, meetings and questions go to the
 * class teacher; certificates and corrections to the office (and to the
 * office when a section has no class teacher). The request moves from
 * Submitted to In review, then Approved, Rejected or Resolved, with a thread
 * of comments; the parent hears of every change. Approved leave turns the
 * child's absences on those days into Leave and starts later registers at
 * Leave; an approved correction changes the profile.
 */

export const RequestKind = z.enum(["leave", "meeting", "query", "certificate", "profile"]);
export type RequestKind = z.infer<typeof RequestKind>;
export const REQUEST_KINDS = RequestKind.options;

export const RequestRoute = z.enum(["class_teacher", "office"]);
export type RequestRoute = z.infer<typeof RequestRoute>;

export const REQUEST_KIND_INFO: Record<RequestKind, { label: string; hint: string; route: RequestRoute }> = {
  leave: { label: "Leave application", hint: "Days your child will be away, and why", route: "class_teacher" },
  meeting: { label: "Meeting with teacher", hint: "Ask the class teacher for a time to meet", route: "class_teacher" },
  query: { label: "General query", hint: "A question for the class teacher", route: "class_teacher" },
  certificate: { label: "Certificate", hint: "Bonafide, transfer or character certificate from the office", route: "office" },
  profile: { label: "Profile correction", hint: "A detail on your child's record that is wrong", route: "office" },
};

export const RequestStatus = z.enum(["submitted", "in_review", "approved", "rejected", "resolved", "withdrawn"]);
export type RequestStatus = z.infer<typeof RequestStatus>;
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  submitted: "Submitted",
  in_review: "In review",
  approved: "Approved",
  rejected: "Rejected",
  resolved: "Resolved",
  withdrawn: "Withdrawn",
};
/** Still waiting for the school. */
export const OPEN_REQUEST: RequestStatus[] = ["submitted", "in_review"];

/** The details of a profile a parent can ask to correct; "other" is anything else, done by hand. */
export const CorrectionField = z.enum(["name", "dateOfBirth", "gender", "bloodGroup", "address", "other"]);
export type CorrectionField = z.infer<typeof CorrectionField>;
export const CORRECTION_FIELD_LABEL: Record<CorrectionField, string> = {
  name: "Name",
  dateOfBirth: "Date of birth",
  gender: "Gender",
  bloodGroup: "Blood group",
  address: "Address",
  other: "Something else",
};

/** The longest leave one application covers. */
export const MAX_LEAVE_DAYS = 31;
/** How far back a leave application can start (a child who was ill last week). */
export const LEAVE_BACK_DAYS = 15;

/** The checks a corrected value must pass for each field; null: free text. */
export function correctionValueError(field: CorrectionField, value: string): string | null {
  const v = value.trim();
  if (!v) return "Say what it should be.";
  switch (field) {
    case "name":
      return v.length < 2 || v.length > 80 ? "Write the full name (2 to 80 characters)." : null;
    case "dateOfBirth":
      return IsoDate.safeParse(v).success ? null : "Pick the date of birth.";
    case "gender":
      return Gender.safeParse(v).success ? null : "Pick boy, girl or other.";
    case "bloodGroup":
      return (BLOOD_GROUPS as readonly string[]).includes(v) ? null : "Pick a blood group.";
    case "address":
      return v.length > 300 ? "Keep the address under 300 characters." : null;
    default:
      return v.length > 500 ? "Keep it under 500 characters." : null;
  }
}

const details = (min: number, message: string) => z.string().trim().min(min, message).max(1000, "Keep it under 1,000 characters.");
const base = {
  studentId: z.uuid("Pick the child."),
  /** the app's id for this submission: sending it again returns the same request */
  clientKey: z.uuid().optional(),
};

export const RaiseRequest = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("leave"), from: IsoDate, to: IsoDate, details: details(3, "Say why your child will be away.") }),
  z.object({ ...base, kind: z.literal("meeting"), details: details(3, "Say what you would like to talk about, and when suits you.") }),
  z.object({ ...base, kind: z.literal("query"), details: details(3, "Write your question.") }),
  z.object({ ...base, kind: z.literal("certificate"), certificate: CertificateKind, details: details(3, "Say what the certificate is for.") }),
  z.object({
    ...base,
    kind: z.literal("profile"),
    field: CorrectionField,
    value: z.string().trim().min(1, "Say what it should be.").max(500, "Keep it under 500 characters."),
    details: z.string().trim().max(1000, "Keep it under 1,000 characters.").default(""),
  }),
]);
export type RaiseRequest = z.input<typeof RaiseRequest>;

const note = z.string().trim().max(1000, "Keep it under 1,000 characters.").optional();

/** What the class teacher or the office does with a request. */
export const ActOnRequest = z.discriminatedUnion("action", [
  /** "In review": someone is looking at it */
  z.object({ action: z.literal("review"), note }),
  z.object({
    action: z.literal("approve"),
    note,
    /** meeting: when to come */
    meetingAt: IsoDateTime.optional(),
    /** profile: the value to put on the record, if the office corrects what the parent wrote */
    value: z.string().trim().max(500).optional(),
  }),
  z.object({ action: z.literal("reject"), note: z.string().trim().min(3, "Say why, so the parent knows.").max(1000, "Keep it under 1,000 characters.") }),
  z.object({ action: z.literal("resolve"), note }),
]);
export type ActOnRequest = z.input<typeof ActOnRequest>;
export type RequestAction = ActOnRequest["action"];

/** The ways each kind of request can be closed. */
export const REQUEST_CLOSERS: Record<RequestKind, ("approve" | "reject" | "resolve")[]> = {
  leave: ["approve", "reject"],
  meeting: ["approve", "reject"],
  query: ["resolve"],
  certificate: ["resolve", "reject"],
  profile: ["approve", "reject"],
};

export const CommentOnRequest = z.object({ body: z.string().trim().min(1, "Write something.").max(1000, "Keep it under 1,000 characters.") });
export type CommentOnRequest = z.infer<typeof CommentOnRequest>;

export const RequestQuery = z.object({
  status: z.enum(["open", "closed", "all"]).default("open"),
  kind: RequestKind.optional(),
  sectionId: z.uuid().optional(),
  q: z.string().trim().max(80).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type RequestQuery = z.input<typeof RequestQuery>;
/** The list as Excel: the same filters, every page. */
export const RequestExportQuery = RequestQuery.omit({ cursor: true, limit: true });
export type RequestExportQuery = z.input<typeof RequestExportQuery>;

export const RequestComment = z.object({
  id: z.uuid(),
  who: z.string(),
  fromSchool: z.boolean(),
  body: z.string().nullable(),
  /** the status the request moved to with this entry */
  status: RequestStatus.nullable(),
  at: IsoDateTime,
});
export type RequestComment = z.infer<typeof RequestComment>;

export const RequestView = z.object({
  id: z.uuid(),
  kind: RequestKind,
  status: RequestStatus,
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string(), section: z.string() }),
  routedTo: RequestRoute,
  /** who it is with: the class teacher's name, or "The office" */
  handler: z.string(),
  raisedBy: z.string(),
  raisedAt: IsoDateTime,
  updatedAt: IsoDateTime,
  details: z.string(),
  from: IsoDate.nullable(),
  to: IsoDate.nullable(),
  /** leave: school days in the range (holidays and Sundays left out) */
  days: z.number().int().nullable(),
  field: CorrectionField.nullable(),
  value: z.string().nullable(),
  /** profile: what the record says now (staff only) */
  current: z.string().nullable(),
  certificate: CertificateKind.nullable(),
  /** certificate: the one the office issued for it; "making" while its PDF is made, "cancelled" if the school withdrew it */
  issued: z.object({ id: z.uuid(), kind: CertificateKind, number: z.string(), state: z.enum(["making", "ready", "failed", "cancelled"]) }).nullable(),
  meetingAt: IsoDateTime.nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: IsoDateTime.nullable(),
  /** open longer than the school's reminder limit (staff only) */
  overdue: z.boolean(),
  /** the last entry in the thread, for lists */
  last: RequestComment.nullable(),
  /** what this person may do with it now */
  can: z.object({ review: z.boolean(), approve: z.boolean(), reject: z.boolean(), resolve: z.boolean(), comment: z.boolean(), withdraw: z.boolean() }),
});
export type RequestView = z.infer<typeof RequestView>;

export const RequestDetail = RequestView.extend({ thread: z.array(RequestComment) });
export type RequestDetail = z.infer<typeof RequestDetail>;

export const RequestList = z.object({
  items: z.array(RequestView),
  nextCursor: z.string().nullable(),
  /** open requests this person can act on, and how many are overdue */
  counts: z.object({ open: z.number().int(), overdue: z.number().int() }),
});
export type RequestList = z.infer<typeof RequestList>;

export const RequestSettings = z.object({
  /** the kinds families can raise; at least one */
  kinds: z.array(RequestKind).min(1, "Keep at least one kind of request.").max(5),
  /** remind whoever handles a request still open after this many hours; null: never */
  remindAfterHours: z.union([z.literal(24), z.literal(48), z.literal(72), z.literal(120)]).nullable(),
});
export type RequestSettings = z.infer<typeof RequestSettings>;
export const REMIND_HOURS = [24, 48, 72, 120] as const;

/** A family's requests for one child, and what they can raise. */
export const MyRequests = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string().nullable() }),
  kinds: z.array(RequestKind),
  /** who leave and questions go to: the class teacher's name, or null (the office) */
  classTeacher: z.string().nullable(),
  items: z.array(RequestView),
});
export type MyRequests = z.infer<typeof MyRequests>;

/** How many school days a leave covers, in words: "3 school days". */
export function leaveDaysLabel(days: number | null) {
  if (days === null) return "";
  return days === 1 ? "1 school day" : `${days} school days`;
}
