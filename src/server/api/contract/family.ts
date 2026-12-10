import { z } from "zod";
import { raiseInput, REQUEST_KINDS } from "@/server/modules/requests/service";
import { ATTENDANCE_STATUSES } from "@/server/modules/attendance/schema";
import { DIARY_TYPES } from "@/server/modules/diary/schema";
import { ASSESSMENT_KINDS, MARK_FLAGS } from "@/server/modules/assessments/schema";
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
};

const student = { studentId: Uuid };
const session = { session: Uuid.optional().describe("A past year's sessionId; this year when left out") };
const File = z.object({ name: z.string(), type: z.string(), url: z.string().describe("Signed link, valid for a limited time") });
const Year = SchoolYear.nullable().describe("The year shown; null when the child has no class this year");
const ColorSubject = z.object({ name: z.string(), color: z.string() });
const Mark = { value: z.number().nullable(), flag: z.enum(MARK_FLAGS).nullable(), maxMarks: z.number(), percent: z.number().nullable(), grade: z.string().nullable(), classAverage: z.number().nullable() };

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
