import type { Me, ModuleKey, MyClass } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { classCards } from "../src/lib/classes";
import { moreLinks, shownTabs } from "../src/lib/home-features";

const ALL: ModuleKey[] = ["people", "notices", "attendance", "timetable", "homework", "exams", "fees", "requests"];

const person = (audience: "parent" | "student" | "staff", key: string, permissions: string[] = [], modules: ModuleKey[] = ALL) =>
  ({
    role: { audience, key },
    modules,
    permissions: Object.fromEntries(permissions.map((p) => [p, true])),
  }) as unknown as Me;

const parent = person("parent", "parent");
const student = person("student", "student");
const teacher = person("staff", "teacher", ["attendance.mark", "homework.post", "marks.enter", "tests.manage", "requests.handle", "calendar.view"]);
const accounts = person("staff", "accountant", ["fees.collect", "requests.handle"]);

describe("the bottom bar, as the design lays it out", () => {
  it("parents: Home, Attendance, Fees, Results, More", () => {
    expect([...shownTabs(parent)]).toEqual(["home", "attendance", "fees", "results", "account"]);
  });

  it("students: Home, Attendance, Diary, Results, More (no fees to pay, no requests)", () => {
    expect([...shownTabs(student)]).toEqual(["home", "attendance", "diary", "results", "account"]);
  });

  it("teachers: Home, My classes, Timetable, Requests, More", () => {
    expect([...shownTabs(teacher)]).toEqual(["home", "classes", "week", "requests", "account"]);
  });

  it("other staff keep Notices and Alerts on the bar", () => {
    expect([...shownTabs(accounts)]).toEqual(["home", "notices", "requests", "inbox", "account"]);
  });

  it("drops a tab the school's plan leaves out", () => {
    expect([...shownTabs(person("parent", "parent", [], ["people", "notices", "homework"]))]).toEqual(["home", "account"]);
    expect([...shownTabs(person("student", "student", [], ["people", "notices", "homework"]))]).toEqual(["home", "diary", "account"]);
    expect([...shownTabs(person("staff", "teacher", ["requests.handle"], ["people", "requests"]))]).toEqual(["home", "classes", "requests", "account"]);
  });
});

describe("More", () => {
  it("lists for a parent the pages off the bar, notices and alerts first with their counts", () => {
    const links = moreLinks(parent);
    expect(links.map((l) => l.key)).toEqual(["notices", "inbox", "diary", "timetable", "calendar", "requests"]);
    expect(links.filter((l) => l.badge).map((l) => l.badge)).toEqual(["notices", "inbox"]);
    expect(links.find((l) => l.key === "diary")?.family).toBe(true);
  });

  it("lists fees for a student, whose bar has the diary instead", () => {
    expect(moreLinks(student).map((l) => l.key)).toEqual(["notices", "inbox", "timetable", "calendar", "fees"]);
  });

  it("lists for a teacher the daily log, marks, class tests and the calendar (the timetable is on the bar)", () => {
    expect(moreLinks(teacher).map((l) => l.key)).toEqual(["notices", "inbox", "log", "marks", "tests", "calendar"]);
  });

  it("leaves out notices and alerts already on the bar, and what the role can't open", () => {
    expect(moreLinks(accounts).map((l) => l.key)).toEqual(["timetable"]);
    expect(moreLinks(person("parent", "parent", [], ["people"])).map((l) => l.key)).toEqual(["inbox", "calendar"]);
  });
});

describe("My classes", () => {
  const row = (sectionId: string, label: string, kind: MyClass["kind"], subject: string | null, students = 30): MyClass => ({
    sectionId,
    classId: "c",
    label,
    kind,
    subject: subject ? { id: `sub-${subject}`, name: subject } : null,
    students,
  });

  it("makes one card per section, the class teacher's first, then in class order", () => {
    const cards = classCards([
      row("s10", "10 A", "subject_teacher", "Maths"),
      row("s5", "5 A", "subject_teacher", "Maths"),
      row("s6", "6 B", "subject_teacher", "Science"),
      row("s5", "5 A", "class_teacher", null),
      row("s5", "5 A", "subject_teacher", "Science"),
      row("s6", "6 B", "subject_teacher", "Science"),
    ]);
    expect(cards.map((k) => k.label)).toEqual(["5 A", "6 B", "10 A"]);
    expect(cards[0]).toMatchObject({ classTeacher: true, subjects: [{ name: "Maths" }, { name: "Science" }], students: 30 });
    expect(cards[1]).toMatchObject({ classTeacher: false, subjects: [{ name: "Science" }] });
  });
});
