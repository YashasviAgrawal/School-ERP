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
  TestScheduled: { assessmentId: string; sectionId: string; date: string; title: string };
  DateSheetPublished: { examId: string };
  ResultsPublished: { examId?: string; assessmentIds: string[] };
  DiaryPosted: { entryId: string; sectionId: string; date: string };
  AnnouncementPublished: { announcementId: string };
  HolidayAdded: { eventId: string; startDate: string; endDate: string };
  ProfileCorrectionApproved: { requestId: string; studentId: string; changes: Record<string, string> };
  StudentEnrolled: { studentId: string; sectionId: string; sessionId: string };
  StudentLeft: { studentId: string; date: string };
  SessionMadeCurrent: { sessionId: string; previousSessionId: string | null };
  RequestStatusChanged: { requestId: string; status: string };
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
