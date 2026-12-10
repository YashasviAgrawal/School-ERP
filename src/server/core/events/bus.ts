import type { Tx } from "@/server/db/client";

/**
 * Event names from the design doc ("Events between modules"). Modules only
 * reach each other through these; no module reads another module's tables.
 */
export type EventMap = {
  StudentMarkedAbsent: { date: string; sectionId: string; studentIds: string[] };
  /** an absence already sent to the family was corrected the same day */
  StudentAbsenceWithdrawn: { date: string; sectionId: string; studentIds: string[] };
  LeaveApproved: { requestId: string; studentId: string; fromDate: string; toDate: string };
  /** raised again when a scheduled test is moved or renamed */
  TestScheduled: { assessmentId: string; sectionId: string; date: string; title: string };
  TestCancelled: { assessmentId: string };
  /** papers carry what the calendar needs; raised again when the date sheet changes */
  DateSheetPublished: {
    examId: string;
    name: string;
    papers: { paperId: string; title: string; date: string; startTime: string | null; endTime: string | null; sectionIds: string[] }[];
    removedPaperIds: string[];
    /** false when only a correction is being re-sent (parents were told the first time) */
    notify: boolean;
  };
  /** `corrected`: marks changed after publishing; only those families hear about it */
  ResultsPublished: { examId?: string; assessmentIds: string[]; sectionIds: string[]; corrected?: { studentIds: string[] } };
  DiaryPosted: { entryId: string; sectionId: string; date: string };
  AnnouncementPublished: { announcementId: string };
  HolidayAdded: { eventId: string; startDate: string; endDate: string };
  /** `changes`: field → value as the student record stores it; `by`: who approved (for the audit) */
  ProfileCorrectionApproved: { requestId: string; studentId: string; changes: Record<string, string>; by: { userId: string; name: string } };
  StudentEnrolled: { studentId: string; sectionId: string; sessionId: string };
  StudentLeft: { studentId: string; date: string };
  SessionMadeCurrent: { sessionId: string; previousSessionId: string | null };
  /** also raised for a new request ("submitted") and for a reply in the thread (`reply`) */
  RequestStatusChanged: { requestId: string; status: string; reply?: { side: "family" | "school"; by: string; text: string } };
};

export type EventName = keyof EventMap;

export type HandlerContext = { tx: Tx; schoolId: string };
export type EventHandler<N extends EventName> = (ctx: HandlerContext, payload: EventMap[N]) => Promise<void>;

type Registry = Map<string, { name: string; handler: EventHandler<EventName> }[]>;
const g = globalThis as unknown as { __vpsEventRegistry?: Registry };
const registry: Registry = (g.__vpsEventRegistry ??= new Map());

/** Subscribe a named handler (names keep registration idempotent across hot reloads). */
export function on<N extends EventName>(event: N, handlerName: string, handler: EventHandler<N>) {
  const list = registry.get(event) ?? [];
  const filtered = list.filter((h) => h.name !== handlerName);
  filtered.push({ name: handlerName, handler: handler as EventHandler<EventName> });
  registry.set(event, filtered);
}

export function handlersFor(event: string) {
  return registry.get(event) ?? [];
}
