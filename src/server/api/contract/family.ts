import { z } from "zod";
import { raiseInput, REQUEST_KINDS } from "@/server/modules/requests/service";
import { ATTENDANCE_STATUSES } from "@/server/modules/attendance/schema";
import { DIARY_TYPES } from "@/server/modules/diary/schema";
import { ASSESSMENT_KINDS, MARK_FLAGS } from "@/server/modules/assessments/schema";
import { PAYMENT_MODES } from "@/server/modules/fees/schema";
import { op } from "./define";
import { Cursor, IsoDate, IsoDateTime, SchoolYear, Time, Uuid } from "./common";
import { RequestRowSchema } from "./teacher";

/**
 * /api/family/v1: the parent and student apps, common and branded. Every call names the student,
 * and the server checks that student is in the token's scope (doc: "Family endpoints are built
 * around the student"). Pass `?session=` (a `sessionId` from /me/children) to read a past year.
 */
export const familyBodies = {
  acknowledgePrivacy: z.object({ version: z.string().min(1).describe("The notice version that was shown") }),
  readNotice: z.object({ acknowledge: z.boolean().optional().describe("Also acknowledge, for notices that ask for it") }),
  diarySeen: z.object({ entryIds: z.array(z.uuid()).min(1).max(50) }),
  raiseRequest: raiseInput,
  comment: z.object({ body: z.string() }),
  studentPassword: z.object({ password: z.string().max(64).describe("At least 8 characters, with letters and numbers; not the admission number") }),
  startFeePayment: z.object({
    instalmentIds: z.array(z.uuid()).min(1).max(24).describe("Whole instalments, oldest unpaid first (no skipping one)"),
    sessionId: z.uuid().optional().describe("The year the instalments belong to (`dues.sessionId` or an `arrears[].sessionId`); this year when left out"),
  }),
  confirmFeePayment: z.object({
    providerPaymentId: z.string().min(1).max(100).describe("razorpay_payment_id from Razorpay's checkout"),
    signature: z.string().min(1).max(200).describe("razorpay_signature from Razorpay's checkout"),
  }),
};

const student = { studentId: Uuid };
const session = { session: Uuid.optional().describe("A past year's sessionId; this year when left out") };
const File = z.object({ name: z.string(), type: z.string(), url: z.string().describe("Signed link, valid for a limited time") });
const Year = SchoolYear.nullable().describe("The year shown; null when the child has no class this year");
const ColorSubject = z.object({ name: z.string(), color: z.string() });
const Mark = { value: z.number().nullable(), flag: z.enum(MARK_FLAGS).nullable(), maxMarks: z.number(), percent: z.number().nullable(), grade: z.string().nullable(), classAverage: z.number().nullable() };

const Money = z.number().int().describe("Whole rupees");
const FeeInstalment = z.object({
  id: Uuid,
  name: z.string(),
  dueDate: IsoDate,
  status: z.enum(["paid", "due", "overdue", "upcoming"]),
  payable: Money.describe("After concessions"),
  paid: Money,
  balance: Money.describe("Still to pay, without the late fine"),
  fine: z.object({ owed: Money, paid: Money, waived: Money, days: z.number().int().describe("Days late, after the grace days") }),
  toPay: Money.describe("balance + fine.owed"),
  clearedOn: IsoDate.nullable(),
  lines: z.array(z.object({ head: z.string(), amount: Money, concession: Money, payable: Money, paid: Money })),
});
const FeeReceiptRow = z.object({ id: Uuid, receiptNo: z.string(), paidOn: IsoDate, amount: Money, mode: z.enum(PAYMENT_MODES), source: z.enum(["counter", "online"]), status: z.enum(["paid", "cancelled"]) });
const FeeReceipt = FeeReceiptRow.extend({
  reference: z.string().nullable(),
  cancelledReason: z.string().nullable(),
  session: z.string(),
  student: z.object({ name: z.string(), admissionNo: z.string(), classLabel: z.string().nullable() }),
  lines: z.array(z.object({ instalment: z.string(), head: z.string(), amount: Money })),
  school: z.object({ name: z.string() }),
});

const DiaryEntry = z.object({
  id: Uuid,
  subject: z.object({ id: Uuid, name: z.string(), color: z.string() }).nullable().describe("Null for a general note to the class"),
  type: z.enum(DIARY_TYPES),
  body: z.string(),
  date: IsoDate,
  dueDate: IsoDate.nullable(),
  postedBy: z.string(),
  postedAt: IsoDateTime,
  editedAt: IsoDateTime.nullable(),
  files: z.array(z.object({ name: z.string(), mimeType: z.string(), size: z.number().int(), url: z.string() })),
  seen: z.boolean(),
});

const RequestDetail = RequestRowSchema.extend({
  admissionNo: z.string(),
  decisionNote: z.string().nullable(),
  relation: z.string().nullable().describe("Who raised it, e.g. Father"),
  raisedMobile: z.string().nullable(),
  handledBy: z.string(),
  file: File.nullable(),
  thread: z.array(
    z.object({
      id: Uuid,
      side: z.enum(["family", "school"]),
      kind: z.enum(["comment", "status"]),
      status: z.enum(["submitted", "in_review", "approved", "rejected", "resolved", "withdrawn"]).nullable(),
      body: z.string().nullable(),
      author: z.string().nullable(),
      at: IsoDateTime,
    }),
  ),
  can: z.object({ review: z.boolean(), decide: z.array(z.enum(["approve", "reject", "resolve"])), reply: z.boolean(), withdraw: z.boolean() }),
});

const StudentLogin = z.object({
  available: z.boolean().describe("A password can be set: the school allows a login for this child"),
  unavailable: z.enum(["off", "class", "left"]).nullable().describe("Why not: the school has it off, the class is too young, or the child has left"),
  from: z.enum(["all", "middle", "secondary", "senior_secondary"]).describe("The school's choice: every class, or Class 6, 9 or 11 and up"),
  on: z.boolean().describe("The child can sign in now"),
  setByName: z.string().nullable(),
  setByUserId: Uuid.nullable(),
  setAt: IsoDateTime.nullable(),
  lastSignInAt: IsoDateTime.nullable(),
  admissionNo: z.string().describe("What the child types to sign in"),
  schoolCode: z.string().describe("What the child types in the common VPS app"),
});

export const familyOps = [
  op({
    id: "listChildren",
    method: "get",
    path: "/me/children",
    tag: "Children",
    summary: "Children this login may see; feeds the sibling switch",
    description:
      "Each child's `years` (newest first) feed the year picker: this one, and every past year they were in the school. A student's own login (`kind: student`) gets just that student: show no switcher, and nothing that sends or changes anything.",
    response: z.object({
      kind: z.enum(["parent", "student"]).describe("Who signed in: a parent, or a student with their own login (read-only)"),
      children: z.array(
        z.object({
          id: Uuid,
          name: z.string(),
          photoUrl: z.string().nullable(),
          admissionNo: z.string(),
          classLabel: z.string().nullable(),
          school: z.object({ id: Uuid, name: z.string(), logoUrl: z.string().nullable(), brandColor: z.string().nullable() }),
          years: z.array(SchoolYear),
        }),
      ),
    }),
    errors: [401],
  }),
  op({
    id: "getPrivacyNotice",
    method: "get",
    path: "/me/privacy",
    tag: "Privacy",
    summary: "The privacy notice and whether this parent has acknowledged it",
    query: { lang: z.enum(["en", "hi"]).optional().describe("Defaults to Accept-Language") },
    response: z.object({
      notice: z.object({
        version: z.string(),
        language: z.enum(["en", "hi"]),
        title: z.string(),
        intro: z.string(),
        sections: z.array(z.object({ heading: z.string(), points: z.array(z.string()) })),
        contactHeading: z.string(),
        contacts: z.array(z.object({ school: z.string(), phone: z.string().nullable(), email: z.string().nullable() })),
        accept: z.string().describe("The button's words"),
      }),
      version: z.string(),
      acknowledged: z.boolean(),
      acknowledgedAt: IsoDateTime.nullable(),
    }),
    errors: [401, 403],
  }),
  op({
    id: "acknowledgePrivacyNotice",
    method: "post",
    path: "/me/privacy",
    tag: "Privacy",
    summary: "Record that the parent read and accepted the notice",
    body: familyBodies.acknowledgePrivacy,
    response: z.object({ version: z.string(), acknowledged: z.literal(true), acknowledgedAt: IsoDateTime }),
    errors: [401, 403, 422],
  }),
  op({
    id: "getAttendance",
    method: "get",
    path: "/students/{studentId}/attendance",
    tag: "Attendance",
    summary: "A child's attendance for a month",
    params: student,
    query: { month: z.string().optional().describe("YYYY-MM; this month when left out"), ...session },
    response: z.object({
      schoolYear: Year,
      month: z.string(),
      days: z.array(
        z.object({
          date: IsoDate,
          kind: z.enum(["working", "holiday", "weekly_off", "outside_session"]),
          title: z.string().nullable().describe("The holiday's name"),
          status: z.enum(ATTENDANCE_STATUSES).nullable(),
          approvedLeave: z.boolean(),
          future: z.boolean(),
        }),
      ),
      monthTotals: z.object({ present: z.number().int(), absent: z.number().int(), late: z.number().int(), leave: z.number().int(), percent: z.number().nullable() }),
      year: z.object({ present: z.number().int(), absent: z.number().int(), late: z.number().int(), leave: z.number().int(), days: z.number().int(), percent: z.number().nullable() }).nullable(),
      requiredPercent: z.number().describe("The school's minimum attendance"),
    }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "getDiary",
    method: "get",
    path: "/students/{studentId}/diary",
    tag: "Diary",
    summary: "A child's diary for a day",
    description: "Entries in subject order (general notes first), and homework from earlier days due that day.",
    params: student,
    query: { date: IsoDate.optional().describe("Today when left out (a past year: its last day with entries)"), ...session },
    response: z.object({ schoolYear: Year, date: IsoDate, entries: z.array(DiaryEntry), due: z.array(DiaryEntry), seenAcknowledgement: z.boolean().describe("Show the Seen button") }),
    errors: [401, 403, 404],
  }),
  op({
    id: "markDiarySeen",
    method: "post",
    path: "/students/{studentId}/diary/seen",
    tag: "Diary",
    summary: "Mark diary entries as seen by a parent",
    params: student,
    body: familyBodies.diarySeen,
    response: z.object({ marked: z.number().int() }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "getResults",
    method: "get",
    path: "/students/{studentId}/results",
    tag: "Results",
    summary: "Upcoming tests and exams, published marks, and report cards",
    params: student,
    query: session,
    response: z.object({
      schoolYear: Year,
      section: z.object({ id: Uuid, label: z.string(), className: z.string() }).nullable(),
      upcoming: z.array(
        z.object({
          id: Uuid,
          kind: z.enum(ASSESSMENT_KINDS),
          title: z.string(),
          exam: z.string().nullable(),
          subject: ColorSubject,
          date: IsoDate,
          startTime: Time.nullable(),
          endTime: Time.nullable(),
          maxMarks: z.number(),
          syllabus: z.string().nullable(),
        }),
      ),
      dateSheets: z.array(
        z.object({
          examId: Uuid,
          name: z.string(),
          papers: z.array(z.object({ subject: ColorSubject, date: IsoDate, startTime: Time.nullable(), endTime: Time.nullable(), maxMarks: z.number(), syllabus: z.string().nullable() })),
        }),
      ),
      tests: z.array(z.object({ id: Uuid, title: z.string(), subject: ColorSubject, date: IsoDate, publishedAt: IsoDateTime.nullable(), ...Mark })),
      exams: z.array(
        z.object({
          id: Uuid,
          name: z.string(),
          got: z.number(),
          max: z.number(),
          percent: z.number().nullable(),
          grade: z.string().nullable(),
          publishedAt: IsoDateTime.nullable(),
          reportCardUrl: z.string().describe("GET it with the bearer token for the PDF"),
          papers: z.array(z.object({ subject: ColorSubject, date: IsoDate, ...Mark })),
        }),
      ),
    }),
    errors: [401, 403, 404],
  }),
  op({
    id: "getReportCard",
    method: "get",
    path: "/students/{studentId}/reportcards/{examId}",
    tag: "Results",
    summary: "A child's report card for an exam, as a PDF",
    params: { studentId: Uuid, examId: Uuid },
    response: { file: "application/pdf" },
    errors: [401, 403, 404],
  }),
  op({
    id: "listNotices",
    method: "get",
    path: "/students/{studentId}/announcements",
    tag: "Notices",
    summary: "Notices for a child's family, newest first",
    params: student,
    query: { cursor: z.string().optional(), limit: z.number().int().min(1).max(100).optional(), ...session },
    response: z.object({
      schoolYear: Year,
      unread: z.number().int(),
      notices: z.array(
        z.object({
          id: Uuid,
          title: z.string(),
          body: z.string(),
          urgent: z.boolean(),
          needsAck: z.boolean(),
          publishedAt: IsoDateTime,
          edited: z.boolean(),
          senderName: z.string(),
          senderLabel: z.string().nullable(),
          read: z.boolean(),
          acknowledgedAt: IsoDateTime.nullable(),
          file: File.nullable(),
        }),
      ),
      nextCursor: Cursor,
    }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "readNotice",
    method: "post",
    path: "/students/{studentId}/announcements/{announcementId}/read",
    tag: "Notices",
    summary: "Mark a notice read, or acknowledge it",
    params: { studentId: Uuid, announcementId: Uuid },
    body: familyBodies.readNotice,
    response: z.union([z.object({ read: z.literal(true) }), z.object({ acknowledgedAt: IsoDateTime })]),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "listRequests",
    method: "get",
    path: "/students/{studentId}/requests",
    tag: "Requests",
    summary: "What the parent can ask for, and the child's requests",
    description: "`types` is empty for a past year (read-only).",
    params: student,
    query: { cursor: z.string().optional(), limit: z.number().int().min(1).max(100).optional(), ...session },
    response: z.object({
      schoolYear: Year,
      types: z.array(z.object({ id: Uuid, kind: z.enum(REQUEST_KINDS), name: z.string(), description: z.string().nullable() })),
      requests: z.array(RequestRowSchema),
      nextCursor: Cursor,
    }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "raiseRequest",
    method: "post",
    path: "/students/{studentId}/requests",
    tag: "Requests",
    summary: "Raise a request for a child",
    description:
      "Body by kind: leave { typeId, fromDate, toDate, reason }; profile correction { typeId, changes: [{ field, to }] }; certificate { typeId, certificate, purpose }; meeting { typeId, topic, fromDate?, preferredTime? }; query { typeId, message }.",
    params: student,
    body: familyBodies.raiseRequest,
    idempotent: true,
    response: z.object({ id: Uuid, route: z.enum(["class_teacher", "office"]), summary: z.string() }),
    errors: [401, 403, 404, 409, 422],
  }),
  op({ id: "getRequest", method: "get", path: "/students/{studentId}/requests/{requestId}", tag: "Requests", summary: "One request with its conversation", params: { studentId: Uuid, requestId: Uuid }, response: RequestDetail, errors: [401, 403, 404] }),
  op({
    id: "commentOnRequest",
    method: "post",
    path: "/students/{studentId}/requests/{requestId}/comments",
    tag: "Requests",
    summary: "Reply on a request",
    params: { studentId: Uuid, requestId: Uuid },
    body: familyBodies.comment,
    idempotent: true,
    response: z.object({ status: z.enum(["submitted", "in_review", "approved", "rejected", "resolved", "withdrawn"]) }),
    errors: [401, 403, 404, 409, 422],
  }),
  op({
    id: "getFees",
    method: "get",
    path: "/students/{studentId}/fees",
    tag: "Fees",
    summary: "A child's fees: what is due, earlier years still owing, and receipts",
    description:
      "Parents only (a student's own login gets 403). `dues` is null until the school publishes the class's fees. `payNow` is what the app offers to pay first: everything already due, or else the next instalment. `canPay` is false when the school doesn't take fees online, or for a past year.",
    params: student,
    query: session,
    response: z.object({
      schoolYear: Year,
      published: z.boolean(),
      dues: z
        .object({
          sessionId: Uuid,
          classLabel: z.string().nullable(),
          instalments: z.array(FeeInstalment),
          totals: z.object({ payable: Money, paid: Money, due: Money.describe("Still to pay this year, fines included"), overdue: Money, fine: Money, concession: Money }),
          payNow: z.array(Uuid),
        })
        .nullable(),
      arrears: z.array(z.object({ sessionId: Uuid, name: z.string(), due: Money, instalmentIds: z.array(Uuid) })).describe("Earlier years with fees still due (up to three); empty for a past year"),
      receipts: z.array(FeeReceiptRow),
      online: z.boolean(),
      canPay: z.boolean(),
      pending: z.object({ id: Uuid, amount: Money }).nullable().describe("A payment started in the last half hour that hasn't come back yet"),
    }),
    errors: [401, 403, 404, 422],
  }),
  op({ id: "getFeeReceipt", method: "get", path: "/students/{studentId}/fees/receipts/{receiptId}", tag: "Fees", summary: "One receipt", params: { studentId: Uuid, receiptId: Uuid }, response: FeeReceipt, errors: [401, 403, 404] }),
  op({ id: "getFeeReceiptPdf", method: "get", path: "/students/{studentId}/fees/receipts/{receiptId}/pdf", tag: "Fees", summary: "One receipt as a PDF", params: { studentId: Uuid, receiptId: Uuid }, response: { file: "application/pdf" }, errors: [401, 403, 404] }),
  op({
    id: "startFeePayment",
    method: "post",
    path: "/students/{studentId}/fees/orders",
    tag: "Fees",
    summary: "Start paying instalments online",
    description:
      "Answers what the app needs to open the school's gateway. Razorpay: open its checkout with `keyId` and `providerOrderId`, then send what it returns to confirmFeePayment. Test gateway (development servers only): open `url`. Asking again for the same instalments returns the same open order. 409 ONLINE_PAYMENT_OFF when the school doesn't take fees online.",
    params: student,
    body: familyBodies.startFeePayment,
    idempotent: true,
    response: z.discriminatedUnion("provider", [
      z.object({ provider: z.literal("razorpay"), orderId: Uuid, amount: Money, keyId: z.string(), providerOrderId: z.string(), currency: z.literal("INR"), name: z.string(), description: z.string(), prefill: z.object({ name: z.string(), contact: z.string().nullable() }) }),
      z.object({ provider: z.literal("test"), orderId: Uuid, amount: Money, url: z.string().describe("A page of the parent web app") }),
    ]),
    errors: [401, 403, 404, 409, 422, 429],
  }),
  op({
    id: "getFeePayment",
    method: "get",
    path: "/students/{studentId}/fees/orders/{orderId}",
    tag: "Fees",
    summary: "How a payment stands (poll after the gateway closes)",
    params: { studentId: Uuid, orderId: Uuid },
    response: z.object({ id: Uuid, status: z.enum(["created", "paid", "failed", "expired"]), amount: Money, paymentId: Uuid.nullable().describe("The receipt, once paid"), receiptNo: z.string().nullable(), error: z.string().nullable() }),
    errors: [401, 403, 404],
  }),
  op({
    id: "confirmFeePayment",
    method: "post",
    path: "/students/{studentId}/fees/orders/{orderId}/confirm",
    tag: "Fees",
    summary: "Hand back Razorpay's answer; the receipt is made once",
    description: "The signature is checked with the school's key secret (422 PAYMENT_NOT_VERIFIED when it doesn't match). Safe to repeat: `already` is true the second time. If this call never arrives, the payment is still recorded from Razorpay's webhook or the server's own check within minutes.",
    params: { studentId: Uuid, orderId: Uuid },
    body: familyBodies.confirmFeePayment,
    response: z.object({ paymentId: Uuid, already: z.boolean() }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "getStudentLogin",
    method: "get",
    path: "/students/{studentId}/login",
    tag: "Student login",
    summary: "The child's own login: whether it can be set up, and how it stands",
    description: "A parent's call (doc: \"Student (optional, senior classes) · Admission number + password set by the parent\"). `available` is false when the school hasn't turned student login on, or not for this child's class (`unavailable` says which).",
    params: student,
    response: StudentLogin,
    errors: [401, 403, 404],
  }),
  op({
    id: "setStudentPassword",
    method: "put",
    path: "/students/{studentId}/login",
    tag: "Student login",
    summary: "Set or change the child's password (turns the login on)",
    description: "Changing it signs the child out on every phone. 403 STUDENT_LOGIN_OFF / STUDENT_LOGIN_CLASS when the school doesn't allow it for this child.",
    params: student,
    body: familyBodies.studentPassword,
    response: StudentLogin,
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "turnOffStudentLogin",
    method: "delete",
    path: "/students/{studentId}/login",
    tag: "Student login",
    summary: "Turn the child's own login off (signed out everywhere)",
    params: student,
    response: StudentLogin,
    errors: [401, 403, 404],
  }),
];
