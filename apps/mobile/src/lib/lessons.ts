import type { HomeworkView, LessonForm, SaveLesson } from "@erp/contracts";
import type { Key } from "../i18n/strings";
import { addDays } from "./format";

/*
 * The daily log and homework in the app, kept apart from the screens so it
 * can be tested: what a topic's mark means, what the form starts with, what
 * is sent, and how a due day reads.
 */

/** A topic in this lesson: covered (and still going on) or finished here. */
export type TopicMark = "covered" | "finished";
export type Marks = Record<string, TopicMark>;

export type HomeworkDraft = { title: string; details: string; dueOn: string | null };

/** What the form holds while a period is being logged. */
export type LessonDraft = { marks: Marks; notes: string; homework: HomeworkDraft | null };

/** Tapping a topic goes none → covered → finished → none. */
export function nextMark(m: TopicMark | undefined): TopicMark | undefined {
  return m === undefined ? "covered" : m === "covered" ? "finished" : undefined;
}

/** The form for a period: the log as written, or empty for a new one. */
export function draftFrom(form: LessonForm): LessonDraft {
  const log = form.log;
  if (!log) return { marks: {}, notes: "", homework: null };
  return {
    marks: Object.fromEntries(log.topics.map((t) => [t.id, t.finished ? "finished" : "covered"] as const)),
    notes: log.notes ?? "",
    homework: log.homework ? { title: log.homework.title, details: log.homework.details ?? "", dueOn: log.homework.dueOn } : null,
  };
}

/** The chapters to open at first: where the lesson's topics are, or where the next topics to teach are. */
export function openChapters(form: LessonForm, marks: Marks): Set<string> {
  const want = new Set([...Object.keys(marks), ...form.next]);
  const open = new Set<string>();
  for (const ch of form.chapters) if (ch.topics.some((t) => want.has(t.id))) open.add(ch.id);
  if (!open.size && form.chapters[0]) open.add(form.chapters[0].id);
  return open;
}

/** Has anything changed from what was saved (or from an empty form)? */
export function isDirty(a: LessonDraft, b: LessonDraft) {
  const marks = (m: Marks) =>
    Object.entries(m)
      .sort(([x], [y]) => x.localeCompare(y))
      .join("|");
  const hw = (h: HomeworkDraft | null) => (h ? `${h.title.trim()}|${h.details.trim()}|${h.dueOn ?? ""}` : "");
  return marks(a.marks) !== marks(b.marks) || a.notes.trim() !== b.notes.trim() || hw(a.homework) !== hw(b.homework);
}

/** Why the form can't be sent yet, if it can't. */
export function lessonProblem(d: LessonDraft): Key | null {
  if (!Object.keys(d.marks).length && !d.notes.trim() && !d.homework) return "lesson.needSomething";
  if (d.homework && !d.homework.title.trim()) return "lesson.needHomeworkTitle";
  return null;
}

/** The body for POST or PUT /daily-log, with the topics in syllabus order. */
export function lessonBody(form: LessonForm, d: LessonDraft, attachments: NonNullable<SaveLesson["homework"]>["attachments"] = []): SaveLesson {
  const order = form.chapters.flatMap((ch) => ch.topics.map((t) => t.id));
  return {
    sectionId: form.section.id,
    subjectId: form.subject?.id ?? null,
    date: form.date,
    periodNo: form.periodNo,
    topics: order.filter((id) => d.marks[id]).map((topicId) => ({ topicId, finished: d.marks[topicId] === "finished" })),
    notes: d.notes.trim() || null,
    homework: d.homework ? { title: d.homework.title.trim(), details: d.homework.details.trim() || null, dueOn: d.homework.dueOn, attachments } : null,
  };
}

/** The days homework can be due: the next six days after the lesson, leaving out Sundays. */
export function dueOptions(date: string, count = 6) {
  const out: string[] = [];
  for (let i = 1; out.length < count && i < 14; i++) {
    const d = addDays(date, i);
    if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) out.push(d);
  }
  return out;
}

/** How a due day reads against today: "Due today", "Due tomorrow", "Was due Tue, 15 Dec", "Due Fri, 18 Dec". */
export function dueWords(due: string | null, today: string): { key: Key; date?: string } | null {
  if (!due) return null;
  if (due === today) return { key: "hw.dueToday" };
  if (due === addDays(today, 1)) return { key: "hw.dueTomorrow" };
  return due < today ? { key: "hw.wasDue", date: due } : { key: "hw.dueOn", date: due };
}

/** A family's homework split into what is still due (soonest first) and what was set before. */
export function splitHomework(items: HomeworkView[], today: string) {
  const due = items.filter((h) => h.dueOn && h.dueOn >= today).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!) || b.setOn.localeCompare(a.setOn));
  const earlier = items.filter((h) => !h.dueOn || h.dueOn < today);
  return { due, earlier };
}

export type DiaryGroup = { subject: string | null; items: HomeworkView[] };

/**
 * A child's diary as parents read it: by day, newest first, and within a
 * day by subject, the class teacher's notes to the whole section first.
 */
export function diaryByDay(items: HomeworkView[]): { date: string; groups: DiaryGroup[] }[] {
  const days = new Map<string, Map<string | null, HomeworkView[]>>();
  for (const h of items) {
    const day = days.get(h.setOn) ?? new Map<string | null, HomeworkView[]>();
    const key = h.subject?.name ?? null;
    day.set(key, [...(day.get(key) ?? []), h]);
    days.set(h.setOn, day);
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, groups]) => ({
      date,
      groups: [...groups.entries()]
        .map(([subject, list]) => ({ subject, items: list }))
        .sort((a, b) => (a.subject === null ? -1 : b.subject === null ? 1 : a.subject.localeCompare(b.subject))),
    }));
}

/** How many posts were made for the child today. */
export function postedToday(items: HomeworkView[], today: string) {
  return items.filter((h) => h.setOn === today).length;
}
