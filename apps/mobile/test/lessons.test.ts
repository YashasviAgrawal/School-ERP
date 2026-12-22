import type { HomeworkView, LessonForm } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { addDays, shortDay } from "../src/lib/format";
import {
  draftFrom,
  dueOptions,
  dueWords,
  isDirty,
  lessonBody,
  lessonProblem,
  nextMark,
  openChapters,
  postedToday,
  splitHomework,
  diaryByDay,
} from "../src/lib/lessons";
import { contentTypeOf } from "../src/lib/upload-types";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const form = (over: Partial<LessonForm> = {}): LessonForm => ({
  section: { id: id(1), label: "6 A" },
  subject: { id: id(2), name: "Mathematics" },
  date: "2026-12-16",
  periodNo: 3,
  chapters: [
    {
      id: id(10),
      unit: null,
      title: "Patterns in Mathematics",
      topics: [
        { id: id(11), title: "What is a pattern", finishedOn: "2026-07-02", taughtOn: "2026-07-01" },
        { id: id(12), title: "Number patterns", finishedOn: null, taughtOn: null },
      ],
    },
    {
      id: id(20),
      unit: null,
      title: "Symmetry",
      topics: [
        { id: id(21), title: "Lines of symmetry", finishedOn: null, taughtOn: "2026-12-15" },
        { id: id(22), title: "Rotational symmetry", finishedOn: null, taughtOn: null },
      ],
    },
  ],
  next: [id(21)],
  log: null,
  canLog: true,
  ...over,
});

describe("logging a period", () => {
  it("cycles a topic: taught, then finished, then off", () => {
    expect(nextMark(undefined)).toBe("covered");
    expect(nextMark("covered")).toBe("finished");
    expect(nextMark("finished")).toBeUndefined();
  });

  it("starts empty for a new period and from the log for a written one", () => {
    expect(draftFrom(form())).toEqual({ marks: {}, notes: "", homework: null });
    const written = form({
      log: {
        id: id(30),
        section: { id: id(1), label: "6 A" },
        subject: { id: id(2), name: "Mathematics" },
        date: "2026-12-16",
        periodNo: 3,
        teacher: "Sunita Verma",
        topics: [{ id: id(21), title: "Lines of symmetry", chapter: "Symmetry", finished: true }],
        notes: "Did the activity in groups.",
        homework: {
          id: id(40),
          section: { id: id(1), label: "6 A" },
          subject: { id: id(2), name: "Mathematics" },
          title: "Exercise 9.1",
          details: null,
          setOn: "2026-12-16",
          dueOn: "2026-12-18",
          setBy: "Sunita Verma",
          fromLog: true,
          files: [],
          mine: true,
          kind: "homework",
          told: true,
          seen: null,
          seenByMe: null,
        },
        updatedAt: "2026-12-16T05:00:00Z",
        mine: true,
      },
    });
    expect(draftFrom(written)).toEqual({
      marks: { [id(21)]: "finished" },
      notes: "Did the activity in groups.",
      homework: { title: "Exercise 9.1", details: "", dueOn: "2026-12-18" },
    });
  });

  it("opens the chapter with the next topic, or the lesson's own", () => {
    expect([...openChapters(form(), {})]).toEqual([id(20)]);
    expect([...openChapters(form({ next: [] }), { [id(12)]: "covered" })]).toEqual([id(10)]);
    expect([...openChapters(form({ next: [] }), {})]).toEqual([id(10)]);
  });

  it("asks for something to save, and a title for homework", () => {
    expect(lessonProblem({ marks: {}, notes: " ", homework: null })).toBe("lesson.needSomething");
    expect(lessonProblem({ marks: {}, notes: "Revision", homework: null })).toBeNull();
    expect(lessonProblem({ marks: { [id(21)]: "covered" }, notes: "", homework: { title: " ", details: "", dueOn: null } })).toBe("lesson.needHomeworkTitle");
  });

  it("sends the topics in syllabus order with the homework and its files", () => {
    const body = lessonBody(
      form(),
      {
        marks: { [id(22)]: "covered", [id(21)]: "finished" },
        notes: "  ",
        homework: { title: " Exercise 9.1 ", details: "", dueOn: "2026-12-18" },
      },
      [{ fileId: id(50) }],
    );
    expect(body).toEqual({
      sectionId: id(1),
      subjectId: id(2),
      date: "2026-12-16",
      periodNo: 3,
      topics: [
        { topicId: id(21), finished: true },
        { topicId: id(22), finished: false },
      ],
      notes: null,
      homework: { title: "Exercise 9.1", details: null, dueOn: "2026-12-18", attachments: [{ fileId: id(50) }] },
    });
  });

  it("knows when the form has changed", () => {
    const a = { marks: { [id(21)]: "covered" as const }, notes: "x", homework: null };
    expect(isDirty(a, { ...a, notes: "x " })).toBe(false);
    expect(isDirty(a, { ...a, marks: { [id(21)]: "finished" } })).toBe(true);
    expect(isDirty(a, { ...a, homework: { title: "t", details: "", dueOn: null } })).toBe(true);
  });
});

describe("homework days", () => {
  it("offers the next six days after the lesson, without Sundays", () => {
    // Wednesday 16 Dec 2026: Thu, Fri, Sat, then Mon, Tue, Wed
    expect(dueOptions("2026-12-16")).toEqual(["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-21", "2026-12-22", "2026-12-23"]);
  });

  it("says when homework is due against today", () => {
    expect(dueWords(null, "2026-12-16")).toBeNull();
    expect(dueWords("2026-12-16", "2026-12-16")).toEqual({ key: "hw.dueToday" });
    expect(dueWords("2026-12-17", "2026-12-16")).toEqual({ key: "hw.dueTomorrow" });
    expect(dueWords("2026-12-15", "2026-12-16")).toEqual({ key: "hw.wasDue", date: "2026-12-15" });
    expect(dueWords("2026-12-21", "2026-12-16")).toEqual({ key: "hw.dueOn", date: "2026-12-21" });
    expect(shortDay("2026-12-21")).toBe("Mon, 21 Dec");
    expect(shortDay("2026-12-21", "hi")).toBe("सोम, 21 दिस॰");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("puts what is still due first, soonest first", () => {
    const hw = (n: number, setOn: string, dueOn: string | null) => ({ id: id(n), setOn, dueOn }) as HomeworkView;
    const items = [hw(1, "2026-12-16", "2026-12-18"), hw(2, "2026-12-15", "2026-12-17"), hw(3, "2026-12-10", "2026-12-12"), hw(4, "2026-12-14", null)];
    const { due, earlier } = splitHomework(items, "2026-12-16");
    expect(due.map((h) => h.id)).toEqual([id(2), id(1)]);
    expect(earlier.map((h) => h.id)).toEqual([id(3), id(4)]);
  });

  it("reads the diary by day, newest first, then by subject with the class teacher's notes first", () => {
    const post = (n: number, setOn: string, subject: string | null) =>
      ({ id: id(n), setOn, subject: subject ? { id: id(90), name: subject } : null }) as HomeworkView;
    const items = [
      post(1, "2026-12-15", "Mathematics"),
      post(2, "2026-12-16", "Mathematics"),
      post(3, "2026-12-16", "English"),
      post(4, "2026-12-16", null),
      post(5, "2026-12-16", "Mathematics"),
    ];
    expect(diaryByDay(items).map((d) => [d.date, d.groups.map((g) => [g.subject, g.items.map((h) => h.id)])])).toEqual([
      [
        "2026-12-16",
        [
          [null, [id(4)]],
          ["English", [id(3)]],
          ["Mathematics", [id(2), id(5)]],
        ],
      ],
      ["2026-12-15", [["Mathematics", [id(1)]]]],
    ]);
    expect(postedToday(items, "2026-12-16")).toBe(4);
    expect(diaryByDay([])).toEqual([]);
  });
});

describe("files from the phone", () => {
  it("goes by the extension for the type", () => {
    expect(contentTypeOf("Worksheet.PDF", "application/octet-stream")).toBe("application/pdf");
    expect(contentTypeOf("board.jpeg")).toBe("image/jpeg");
    expect(contentTypeOf("notes.docx")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(contentTypeOf("scan", "image/png")).toBe("image/png");
  });
});
