import { z } from "zod";
import { ATTENDANCE_STATUSES } from "@/server/modules/attendance/schema";
import { ASSESSMENT_KINDS, MARK_FLAGS, SHEET_STATUS } from "@/server/modules/assessments/schema";
import { entriesInput } from "@/server/modules/assessments/marks";
import { decisionInput, REQUEST_KINDS } from "@/server/modules/requests/service";
import { op } from "./define";
import { Cursor, IsoDate, IsoDateTime, Time, Uuid } from "./common";

/** /api/teacher/v1: the teacher app (one school, the teacher's own classes and subjects). */
export const teacherBodies = {
  saveRegister: z.object({
    entries: z.array(z.object({ studentId: z.string(), status: z.enum(ATTENDANCE_STATUSES), note: z.string().nullish() })),
    reason: z.string().nullish().describe("Needed when correcting a past day"),
  }),
  saveMarks: z.object({ entries: entriesInput, reason: z.string().nullish().describe("Needed when changing published marks") }),
  submitSheet: z.object({ entries: entriesInput.optional().describe("Marks to save before submitting") }),
  decide: decisionInput,
};

const SectionRef = z.object({ id: Uuid, label: z.string().describe("e.g. 7-B") });
const SubjectRef = z.object({ id: Uuid, name: z.string(), color: z.string() });
const Counts = z.object({ present: z.number().int(), absent: z.number().int(), late: z.number().int(), leave: z.number().int() });
const DayKind = z.enum(["working", "holiday", "weekly_off", "outside_session"]);

const Pending = z.discriminatedUnion("type", [
  z.object({ type: z.literal("attendance"), sectionId: Uuid, label: z.string() }),
  z.object({ type: z.literal("diary"), sectionId: Uuid, label: z.string(), subjectId: Uuid, subject: z.string(), after: Time.describe("The lesson ended at") }),
  z.object({ type: z.literal("marks"), assessmentId: Uuid, sectionId: Uuid, label: z.string(), subject: z.string(), title: z.string(), date: IsoDate, left: z.number().int(), returned: z.boolean() }),
  z.object({ type: z.literal("check"), assessmentId: Uuid, sectionId: Uuid, label: z.string(), subject: z.string(), title: z.string(), date: IsoDate }),
]);

const SheetRow = z.object({
  id: Uuid,
  kind: z.enum(ASSESSMENT_KINDS),
  examId: Uuid.nullable(),
  title: z.string(),
  date: IsoDate,
  maxMarks: z.number(),
  status: z.enum(SHEET_STATUS),
  returnNote: z.string().nullable().describe("Sent back with this note"),
  subject: SubjectRef,
  section: SectionRef,
  entered: z.number().int(),
  strength: z.number().int(),
});

const Sheet = z.object({
  id: Uuid,
  kind: z.enum(ASSESSMENT_KINDS),
  title: z.string(),
  exam: z.object({ id: Uuid, name: z.string() }).nullable(),
  subject: SubjectRef,
  section: SectionRef,
  date: IsoDate,
  startTime: Time.nullable(),
  endTime: Time.nullable(),
  maxMarks: z.number(),
  passingMarks: z.number().nullable(),
  syllabus: z.string().nullable(),
  status: z.enum(SHEET_STATUS),
  returnNote: z.string().nullable(),
  reason: z.string().nullable().describe("Why the sheet can't be edited, or a note about editing it"),
  can: z.object({ edit: z.boolean(), submit: z.boolean(), verify: z.boolean(), sendBack: z.boolean(), publish: z.boolean(), editPublished: z.boolean() }),
  students: z.array(z.object({ id: Uuid, name: z.string(), rollNumber: z.number().int().nullable(), value: z.number().nullable(), flag: z.enum(MARK_FLAGS).nullable().describe("AB absent, EX exempt") })),
  counts: z.object({ total: z.number().int(), entered: z.number().int(), absent: z.number().int(), exempt: z.number().int() }),
  stats: z.object({ average: z.number(), highest: z.number(), lowest: z.number(), belowPassing: z.number().int().nullable() }).nullable(),
});

const RequestRow = z.object({
  id: Uuid,
  kind: z.enum(REQUEST_KINDS),
  type: z.string().describe("The request type's name, e.g. Leave application"),
  status: z.enum(["submitted", "in_review", "approved", "rejected", "resolved", "withdrawn"]),
  route: z.enum(["class_teacher", "office"]),
  summary: z.string(),
  details: z.object({
    reason: z.string().optional(),
    changes: z.array(z.object({ field: z.string(), from: z.string().nullable(), to: z.string() })).optional(),
    certificate: z.string().optional(),
    purpose: z.string().optional(),
    topic: z.string().optional(),
    preferredTime: z.string().nullable().optional(),
    message: z.string().optional(),
  }),
  fromDate: IsoDate.nullable(),
  toDate: IsoDate.nullable(),
  student: z.object({ id: Uuid, name: z.string(), photo: z.string().nullable(), label: z.string().nullable() }),
  raisedBy: z.string(),
  createdAt: IsoDateTime,
  lastActivityAt: IsoDateTime,
  decidedAt: IsoDateTime.nullable(),
});
export const RequestRowSchema = RequestRow;

const registerParams = { sectionId: Uuid, date: IsoDate };

export const teacherOps = [
  op({
    id: "getToday",
    method: "get",
    path: "/me/today",
    tag: "Today",
    summary: "Today's periods and pending tasks",
    description: "Periods in time order, and what still needs the teacher: registers not taken, lessons with nothing in the diary yet, marks to enter and sheets to check.",
    response: z.object({
      date: IsoDate,
      day: z.object({ kind: DayKind, title: z.string().nullable() }),
      periods: z.array(z.object({ periodNo: z.number().int(), start: Time, end: Time, section: SectionRef, subject: SubjectRef.nullable(), label: z.string().nullable() })),
      pending: z.array(Pending),
    }),
    errors: [401],
  }),
  op({
    id: "getRegister",
    method: "get",
    path: "/sections/{sectionId}/attendance/{date}",
    tag: "Attendance",
    summary: "Class list for marking attendance",
    description: "Students with their status, whether the register can be saved, and why not (`window.code` names the reason so the app can say it in the reader's language).",
    params: registerParams,
    response: z.object({
      section: SectionRef.extend({ className: z.string() }),
      date: IsoDate,
      today: IsoDate,
      day: z.object({ kind: DayKind, title: z.string().optional() }),
      marked: z.object({ counts: Counts, markedAt: IsoDateTime, markedBy: z.string().nullable(), updatedAt: IsoDateTime.nullable(), updatedBy: z.string().nullable() }).nullable(),
      window: z.object({
        canSave: z.boolean(),
        reason: z.string().nullable(),
        code: z.enum(["outside_session", "holiday", "weekly_off", "future", "closed", "view_only", "audit", "until_midnight", "submitted", "late", "past_edit", "office_only"]).nullable(),
        mode: z.enum(["first", "edit", "late", "past_edit"]).nullable(),
      }),
      students: z.array(
        z.object({
          id: Uuid,
          name: z.string(),
          firstName: z.string(),
          photo: z.string().nullable(),
          rollNumber: z.number().int().nullable(),
          status: z.enum(ATTENDANCE_STATUSES),
          approvedLeave: z.boolean(),
          note: z.string().nullable(),
        }),
      ),
    }),
    errors: [401, 403, 404, 422],
  }),
  op({
    id: "saveRegister",
    method: "put",
    path: "/sections/{sectionId}/attendance/{date}",
    tag: "Attendance",
    summary: "Submit attendance",
    description: "Absent children's parents are alerted at once. A retry with the same Idempotency-Key gets the first answer back.",
    params: registerParams,
    body: teacherBodies.saveRegister,
    idempotent: true,
    response: z.object({
      counts: Counts,
      total: z.number().int(),
      changed: z.number().int(),
      alerted: z.number().int().describe("Parents alerted about an absence"),
      withdrawn: z.number().int().describe("Absence alerts taken back after a correction"),
      mode: z.enum(["first", "edit", "late", "past_edit"]).nullable(),
      savedAt: IsoDateTime,
    }),
    errors: [401, 403, 404, 409, 422],
  }),
  op({
    id: "listAssessments",
    method: "get",
    path: "/assessments",
    tag: "Marks",
    summary: "The teacher's tests and exam papers",
    description: "Marks to enter, coming up, sheets to check, and recently submitted.",
    response: z.object({
      toEnter: z.array(SheetRow),
      upcoming: z.array(SheetRow),
      toCheck: z.array(SheetRow),
      done: z.array(SheetRow),
      verifyStep: z.boolean().describe("Marks are checked before results go out"),
      publishedBy: z.enum(["teacher", "office"]).describe("Who publishes class test results"),
    }),
    errors: [401, 403],
  }),
  op({ id: "getAssessment", method: "get", path: "/assessments/{assessmentId}", tag: "Marks", summary: "One marks sheet", params: { assessmentId: Uuid }, response: Sheet, errors: [401, 403, 404] }),
  op({
    id: "saveMarks",
    method: "put",
    path: "/assessments/{assessmentId}/marks",
    tag: "Marks",
    summary: "Save marks",
    params: { assessmentId: Uuid },
    body: teacherBodies.saveMarks,
    idempotent: true,
    response: z.object({ saved: z.number().int() }),
    errors: [401, 403, 404, 409, 422],
  }),
  op({
    id: "submitAssessment",
    method: "post",
    path: "/assessments/{assessmentId}/submit",
    tag: "Marks",
    summary: "Submit a marks sheet",
    params: { assessmentId: Uuid },
    body: teacherBodies.submitSheet,
    idempotent: true,
    response: z.object({ status: z.literal("submitted"), next: z.enum(["verify", "publish", "exam"]).describe("What happens next: checked, published, or out with the exam") }),
    errors: [401, 403, 404, 409, 422],
  }),
  op({
    id: "listRequests",
    method: "get",
    path: "/requests",
    tag: "Requests",
    summary: "Parent requests for the teacher's classes",
    query: { view: z.enum(["open", "closed"]).optional(), cursor: z.string().optional(), limit: z.number().int().min(1).max(100).optional() },
    response: z.object({ requests: z.array(RequestRow), nextCursor: Cursor }),
    errors: [401, 403, 422],
  }),
  op({
    id: "decideRequest",
    method: "post",
    path: "/requests/{requestId}/decision",
    tag: "Requests",
    summary: "Approve, reject or resolve a request",
    description: "Rejecting needs a note; a question is resolved with the answer as the note.",
    params: { requestId: Uuid },
    body: teacherBodies.decide,
    idempotent: true,
    response: z.object({ status: z.enum(["approved", "rejected", "resolved"]) }),
    errors: [401, 403, 404, 409, 422],
  }),
];
