import { randomUUID } from "node:crypto";
import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Module 9's demo data for St. Anthony's: three exams of the year and a
 * question bank.
 *
 *   Periodic test 1   (July, 10%)   every class's marks published
 *   Half-yearly       (last fortnight, 30%)
 *       Class 6   every sheet checked except 6 A Mathematics, which Sunita
 *                 Verma still has to enter (the acceptance check)
 *       Class 7   checked, but 7 A English is waiting for its check
 *       Class 10  published two days ago (its report cards not made yet)
 *       Class 5   half entered: some sheets open, some submitted
 *   Periodic test 2   (next month, 10%)   date sheet sent to families
 *
 * Class 6 Mathematics has a bank of 34 questions over its first seven
 * chapters and a "Half-yearly pattern" blueprint (40 marks). A school that
 * already has exams this year is left as it is.
 */

const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const at = (d: string, hhmm = "09:00") => new Date(`${d}T${hhmm}:00+05:30`);

/** A steady number in [0, 1) for a key: the same demo every run. */
function steady(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** The next `n` school days (Monday to Saturday) from a day, that day included. */
function schoolDays(from: string, n: number) {
  const out: string[] = [];
  for (let d = from; out.length < n; d = addDays(d, 1)) if (weekday(d) !== 0) out.push(d);
  return out;
}

type Exam = { name: string; weight: number; max: number; pass: number | null; times: [string, string]; dates: (n: number) => string[]; sentDaysBefore: number };

/* ------------------------------------------------------------- the bank */

type Q = [type: "mcq" | "very_short" | "short" | "long", difficulty: "easy" | "medium" | "hard", text: string, answer: string, options?: string[]];
const MARKS = { mcq: 1, very_short: 2, short: 3, long: 4 } as const;

const BANK: Record<string, Q[]> = {
  "Patterns in Mathematics": [
    ["mcq", "easy", "What is the next number in the sequence 1, 4, 9, 16, 25, ...?", "36", ["30", "35", "36", "49"]],
    ["mcq", "medium", "The sum of the first 5 odd numbers is", "25", ["15", "20", "25", "30"]],
    ["very_short", "easy", "Write the first six triangular numbers.", "1, 3, 6, 10, 15, 21"],
    [
      "short",
      "medium",
      "Draw the next two shapes in the pattern of square numbers and say how many dots each has. What is the 10th square number?",
      "16 and 25 dots; the 10th square number is 100.",
    ],
    [
      "long",
      "hard",
      "Add the first 1, 2, 3, 4 and 5 odd numbers. What pattern do you see? Use it to find 1 + 3 + 5 + ... + 19 without adding term by term.",
      "1, 4, 9, 16, 25: the sum of the first n odd numbers is n x n. 1 + 3 + ... + 19 has 10 terms, so the sum is 100.",
    ],
  ],
  "Lines and Angles": [
    ["mcq", "easy", "An angle of 90 degrees is called", "a right angle", ["an acute angle", "a right angle", "an obtuse angle", "a straight angle"]],
    ["mcq", "medium", "How many line segments can be named using four points A, B, C and D, no three of them on a line?", "6", ["4", "6", "8", "12"]],
    ["very_short", "easy", "Name the type of each angle: 45 degrees, 120 degrees, 180 degrees.", "Acute, obtuse, straight."],
    ["short", "medium", "What angle do the hands of a clock make at 3 o'clock, at 6 o'clock and at 4 o'clock?", "90, 180 and 120 degrees."],
    [
      "long",
      "hard",
      "A ray OA is turned to OB through three-quarters of a full turn. What is angle AOB? Draw it, and say what kind of angle the smaller angle between OA and OB is.",
      "270 degrees; the smaller angle is 90 degrees, a right angle.",
    ],
  ],
  "Number Play": [
    ["mcq", "easy", "Which of these numbers is a palindrome?", "4554", ["1231", "4545", "4554", "5440"]],
    ["mcq", "hard", "Kaprekar's routine on any 4-digit number whose digits are not all the same always reaches", "6174", ["1000", "4995", "6174", "9999"]],
    ["very_short", "medium", "Find the largest and the smallest 5-digit numbers whose digits add up to 10.", "91000 and 10009."],
    [
      "short",
      "medium",
      "Make the largest and the smallest 4-digit numbers with the digits 3, 0, 7 and 5 (each used once) and find their difference.",
      "7530 - 3057 = 4473.",
    ],
  ],
  "Data Handling and Presentation": [
    ["mcq", "easy", "In a pictograph one symbol stands for 10 books. How many books do four and a half symbols show?", "45", ["4.5", "40", "45", "50"]],
    ["mcq", "medium", "A bar graph uses the scale 1 cm = 5 students. How long is the bar for 35 students?", "7 cm", ["3.5 cm", "5 cm", "7 cm", "35 cm"]],
    ["very_short", "easy", "Make a tally table for these marks: 3, 5, 3, 4, 5, 5, 2, 3, 5.", "2: 1, 3: 3, 4: 1, 5: 4."],
    [
      "short",
      "hard",
      "The students present in 6 A on five days were 30, 28, 32, 25 and 31. Draw a bar graph with a suitable scale. On which day was attendance the lowest?",
      "A scale of 1 cm = 5 students; the lowest was 25, on the fourth day.",
    ],
  ],
  "Prime Time": [
    ["mcq", "easy", "Which of these is a prime number?", "29", ["21", "27", "29", "33"]],
    ["mcq", "medium", "Which pair of numbers is co-prime?", "15 and 28", ["12 and 18", "14 and 21", "15 and 28", "9 and 27"]],
    ["very_short", "medium", "Write the prime factorisation of 84.", "2 x 2 x 3 x 7"],
    [
      "short",
      "medium",
      "Is 7,425 divisible by 3, by 5 and by 9? Give a reason for each.",
      "The digits add up to 18, so it is divisible by 3 and by 9; it ends in 5, so it is divisible by 5.",
    ],
    [
      "long",
      "hard",
      "Two school bells ring every 12 minutes and every 18 minutes. If they ring together at 9 am, when will they next ring together? Show the common multiples you use.",
      "Multiples of 12: 12, 24, 36; of 18: 18, 36. The lowest common multiple is 36, so at 9:36 am.",
    ],
  ],
  "Perimeter and Area": [
    ["mcq", "easy", "The perimeter of a square of side 7 cm is", "28 cm", ["14 cm", "21 cm", "28 cm", "49 cm"]],
    ["mcq", "hard", "A rectangle has an area of 48 sq cm and a length of 8 cm. Its perimeter is", "28 cm", ["14 cm", "24 cm", "28 cm", "56 cm"]],
    ["very_short", "easy", "Find the area of a rectangle 12 m long and 5 m wide.", "60 sq m."],
    [
      "short",
      "medium",
      "A rectangular park is 45 m long and 30 m wide. Find the cost of fencing it at Rs 20 a metre.",
      "Perimeter = 2 x (45 + 30) = 150 m; cost = Rs 3,000.",
    ],
    [
      "long",
      "medium",
      "A square and a rectangle both have a perimeter of 40 cm. The rectangle is 12 cm long. Which has the larger area, and by how much?",
      "Square: side 10 cm, area 100 sq cm. Rectangle: 12 cm by 8 cm, area 96 sq cm. The square, by 4 sq cm.",
    ],
  ],
  Fractions: [
    ["mcq", "easy", "Which fraction is equivalent to 2/3?", "6/9", ["2/6", "3/2", "4/9", "6/9"]],
    ["mcq", "medium", "What is 3/4 + 1/8?", "7/8", ["1/2", "4/12", "5/8", "7/8"]],
    ["mcq", "hard", "Which of these fractions is the greatest?", "5/6", ["3/4", "5/6", "7/10", "2/3"]],
    ["very_short", "medium", "Arrange in ascending order: 2/3, 3/5, 7/10.", "3/5, 2/3, 7/10"],
    [
      "short",
      "easy",
      "Ravi read 1/3 of a book on Monday and 2/5 of it on Tuesday. What part of the book is left to read?",
      "1 - (1/3 + 2/5) = 1 - 11/15 = 4/15 of the book.",
    ],
    [
      "short",
      "hard",
      "Mark 3/4 and 5/8 on a number line divided into eighths, and say which is greater and by how much.",
      "3/4 = 6/8, so 3/4 is greater than 5/8 by 1/8.",
    ],
  ],
};

const BLUEPRINT = {
  name: "Half-yearly pattern",
  minutes: 120,
  instructions: "Show your working for every question in Sections B, C and D.\nUse of calculators is not allowed.",
  sections: [
    { title: "Section A", type: "mcq", count: 10, marks: 1 },
    { title: "Section B", type: "very_short", count: 5, marks: 2 },
    { title: "Section C", type: "short", count: 4, marks: 3 },
    { title: "Section D", type: "long", count: 2, marks: 4 },
  ],
  mix: { easy: 40, medium: 40, hard: 20 },
};

export async function seedExams() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        const year = await ensureCurrentSession(tx, schoolId);
        if (await tx.exam.count({ where: { schoolId, sessionId: year.id } })) return null;
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const startYear = year.startsOn.toISOString().slice(0, 4);

        const member = async (email: string) => {
          const m = await tx.membership.findFirst({ where: { schoolId, user: { email } }, select: { id: true, user: { select: { name: true } } } });
          return m ? { id: m.id, name: m.user.name } : null;
        };
        const principal = await member("principal@stanthony.test");
        const admin = await member("admin@stanthony.test");
        if (!principal || !admin) return null;

        // the classes and sections with students this year, and their scholastic subjects
        const enrolments = await tx.enrolment.findMany({
          where: { schoolId, sessionId: year.id, status: { not: "left" }, student: { status: "active" } },
          select: {
            studentId: true,
            sectionId: true,
            student: { select: { admissionNo: true } },
            section: { select: { name: true, classId: true, class: { select: { name: true, position: true } } } },
          },
        });
        const bySection = new Map<string, { classId: string; label: string; students: { id: string; admissionNo: string }[] }>();
        for (const e of enrolments) {
          const s = bySection.get(e.sectionId) ?? {
            classId: e.section.classId,
            label: `${e.section.class.name.replace("Class ", "")} ${e.section.name}`,
            students: [],
          };
          s.students.push({ id: e.studentId, admissionNo: e.student.admissionNo });
          bySection.set(e.sectionId, s);
        }
        const classIds = [...new Set([...bySection.values()].map((s) => s.classId))];
        const classes = await tx.schoolClass.findMany({
          where: { schoolId, id: { in: classIds } },
          orderBy: { position: "asc" },
          select: { id: true, name: true, subjects: { where: { subject: { kind: "scholastic" } }, select: { subject: { select: { id: true, name: true } } } } },
        });
        // who teaches each section's subject, and each section's class teacher
        const sectionIds = [...bySection.keys()];
        const [assigned, slots, classTeachers] = await Promise.all([
          tx.teacherAssignment.findMany({
            where: { schoolId, sectionId: { in: sectionIds }, kind: "subject_teacher" },
            select: { sectionId: true, subjectId: true, membershipId: true, membership: { select: { user: { select: { name: true } } } } },
          }),
          tx.timetableSlot.findMany({
            where: { schoolId, sectionId: { in: sectionIds }, subjectId: { not: null }, membershipId: { not: null } },
            select: { sectionId: true, subjectId: true, membershipId: true, membership: { select: { user: { select: { name: true } } } } },
          }),
          tx.teacherAssignment.findMany({
            where: { schoolId, sectionId: { in: sectionIds }, kind: "class_teacher" },
            select: { sectionId: true, membershipId: true, membership: { select: { user: { select: { name: true } } } } },
          }),
        ]);
        const teacher = new Map<string, { id: string; name: string }>();
        for (const r of [...slots, ...assigned])
          if (r.membershipId && r.membership) teacher.set(`${r.sectionId}:${r.subjectId}`, { id: r.membershipId, name: r.membership.user.name });
        const classTeacher = new Map(classTeachers.map((r) => [r.sectionId, { id: r.membershipId, name: r.membership.user.name }]));

        const hyStart = schoolDays(addDays(today, -16), 1)[0]!;
        const exams: Exam[] = [
          {
            name: "Periodic test 1",
            weight: 10,
            max: 20,
            pass: 7,
            times: ["09:00", "10:00"],
            dates: (n) => schoolDays(`${startYear}-07-13`, n),
            sentDaysBefore: 14,
          },
          { name: "Half-yearly", weight: 30, max: 80, pass: 27, times: ["09:00", "12:00"], dates: (n) => schoolDays(hyStart, n), sentDaysBefore: 20 },
          {
            name: "Periodic test 2",
            weight: 10,
            max: 20,
            pass: 7,
            times: ["09:00", "10:00"],
            dates: (n) => schoolDays(addDays(today, 33), n),
            sentDaysBefore: 0,
          },
        ];

        /** How a section's sheet for a subject stands in an exam, by the plan above. */
        const stateOf = (
          exam: string,
          className: string,
          label: string,
          subject: string,
        ): "none" | "open" | "partial" | "submitted" | "checked" | "published" => {
          if (exam === "Periodic test 1") return "published";
          if (exam === "Periodic test 2") return "none";
          if (className === "Class 6") return label === "6 A" && subject === "Mathematics" ? "open" : "checked";
          if (className === "Class 7") return label === "7 A" && subject === "English" ? "submitted" : "checked";
          if (className === "Class 10") return "published";
          const r = steady(`${label}${subject}hy`);
          return r < 0.3 ? "open" : r < 0.55 ? "partial" : r < 0.8 ? "submitted" : "checked";
        };
        /** A student's ability, steady across exams; Aarav does well. */
        const ability = (s: { id: string; admissionNo: string }) => (s.admissionNo === "SA-2026-001" ? 0.84 : 0.42 + 0.5 * steady(s.id));
        const markFor = (s: { id: string; admissionNo: string }, paperKey: string, max: number) => {
          if (s.admissionNo !== "SA-2026-001" && steady(`${s.id}${paperKey}ab`) < 0.015) return { value: null, flag: "absent" as const };
          const p = Math.min(1, Math.max(0.12, ability(s) + (steady(`${s.id}${paperKey}`) - 0.5) * 0.26));
          return { value: Math.round(p * max * 2) / 2, flag: null };
        };

        let papers = 0;
        let marks = 0;
        const released: string[] = [];
        for (const e of exams) {
          const first = e.dates(1)[0]!;
          const sentAt = e.sentDaysBefore ? at(addDays(first, -e.sentDaysBefore), "16:00") : at(addDays(today, -2), "16:00");
          // The date sheet was drawn up the day before it went out.
          const drawnUp = new Date(sentAt.getTime() - 86_400_000);
          const exam = await tx.exam.create({
            data: { schoolId, sessionId: year.id, name: e.name, weight: e.weight, datesheetSentAt: sentAt, createdAt: drawnUp },
          });
          for (const k of classes) {
            const subjects = k.subjects.map((x) => x.subject);
            const dates = e.dates(subjects.length);
            const sections = [...bySection.entries()].filter(([, s]) => s.classId === k.id);
            let publishedAt: Date | null = null;
            for (const [i, subject] of subjects.entries()) {
              const date = dates[i]!;
              const paper = await tx.examPaper.create({
                data: {
                  schoolId,
                  examId: exam.id,
                  classId: k.id,
                  subjectId: subject.id,
                  date: new Date(`${date}T00:00:00Z`),
                  startsAt: e.times[0],
                  endsAt: e.times[1],
                  maxMarks: e.max,
                  passMarks: e.pass,
                  syllabus:
                    e.name === "Half-yearly"
                      ? "Everything taught from April to November"
                      : e.name === "Periodic test 1"
                        ? "April to June"
                        : "December and January",
                  updatedAt: drawnUp,
                },
              });
              papers++;
              for (const [sectionId, sec] of sections) {
                const state = stateOf(e.name, k.name, sec.label, subject.name);
                if (state === "none") continue;
                const by = teacher.get(`${sectionId}:${subject.id}`) ?? admin;
                const ct = classTeacher.get(sectionId);
                const checker = ct && ct.id !== by.id ? ct : principal;
                const entered = state === "open" ? 0 : state === "partial" ? Math.ceil(sec.students.length / 2) : sec.students.length;
                const submittedAt = at(addDays(date, 3), "17:30");
                const checkedAt = at(addDays(date, 5), "11:00");
                if (state === "published") publishedAt ??= at(e.name === "Half-yearly" ? addDays(today, -2) : addDays(date, 12), "18:00");
                const sheet = await tx.markSheet.create({
                  data: {
                    schoolId,
                    paperId: paper.id,
                    sectionId,
                    status: state === "partial" ? "open" : state,
                    ...(["submitted", "checked", "published"].includes(state) ? { submittedBy: by.id, submittedByName: by.name, submittedAt } : {}),
                    ...(["checked", "published"].includes(state) ? { checkedBy: checker.id, checkedByName: checker.name, checkedAt } : {}),
                    ...(state === "published" ? { publishedAt } : {}),
                  },
                });
                if (entered) {
                  await tx.mark.createMany({
                    data: sec.students
                      .slice(0, entered)
                      .map((s) => ({ schoolId, sheetId: sheet.id, studentId: s.id, ...markFor(s, `${e.name}${subject.name}`, e.max), enteredBy: by.id })),
                  });
                  marks += entered;
                }
              }
            }
            if (publishedAt) {
              await tx.examRelease.create({
                data: { schoolId, examId: exam.id, classId: k.id, publishedBy: admin.id, publishedByName: admin.name, publishedAt },
              });
              released.push(`${e.name} ${k.name}`);
            }
          }
        }

        // the question bank and a blueprint for Class 6 Mathematics
        const six = classes.find((k) => k.name === "Class 6");
        const maths = six?.subjects.find((x) => x.subject.name === "Mathematics")?.subject;
        let questions = 0;
        if (six && maths) {
          const chapters = await tx.syllabusChapter.findMany({
            where: { schoolId, syllabus: { classId: six.id, subjectId: maths.id } },
            select: { id: true, title: true },
          });
          const sunita = await tx.membership.findFirst({
            where: { schoolId, user: { phone: "+919810000005" } },
            select: { id: true, user: { select: { name: true } } },
          });
          const used: string[] = [];
          let n = 0;
          for (const [title, list] of Object.entries(BANK)) {
            const ch = chapters.find((c) => c.title === title);
            if (!ch) continue;
            used.push(ch.id);
            for (const [type, difficulty, text, answer, options] of list) {
              await tx.question.create({
                data: {
                  id: randomUUID(),
                  schoolId,
                  classId: six.id,
                  subjectId: maths.id,
                  chapterId: ch.id,
                  type,
                  marks: MARKS[type],
                  difficulty,
                  text,
                  options: options ?? [],
                  answer,
                  createdBy: sunita?.id ?? null,
                  createdByName: sunita?.user.name ?? null,
                  createdAt: new Date(Date.now() - (200 - n++) * 3_600_000),
                },
              });
              questions++;
            }
          }
          if (used.length)
            await tx.paperBlueprint.create({
              data: { schoolId, classId: six.id, subjectId: maths.id, ...BLUEPRINT, chapterIds: used },
            });
        }
        return { papers, marks, released, questions };
      },
      { timeoutMs: 120_000 },
    );
    console.log(
      made === null
        ? "STANTHONY: exams already set up, left as they are"
        : `STANTHONY: 3 exams, ${made.papers} papers, ${made.marks} marks; results out for ${made.released.length} exam classes; ${made.questions} questions and a blueprint for Class 6 Mathematics`,
    );
  } finally {
    await db.disconnect();
  }
}
