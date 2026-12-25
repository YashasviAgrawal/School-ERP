import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Class tests for St. Anthony's 6 A, so the teacher's app, the parents' app
 * and the panel have something to show (the school releases test marks from
 * the teacher, the default):
 *
 *   Mathematics  Unit test 2, two weeks ago (Sunita Verma): marks out to families
 *   Science      Chapter 4 quiz, the last school day (Farah Siddiqui): waiting for marks
 *   Mathematics  Unit test 3, the next school day (Sunita Verma): coming up, families told
 *   English      Reading comprehension, a week or so on (Meenakshi Iyer): coming up
 *
 * School days skip Sundays and the school's holidays. A school that already
 * has class tests is left as it is.
 */

const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const at = (d: string, hhmm: string) => new Date(Date.parse(`${d}T${hhmm}:00+05:30`));

/** A steady number in [0, 1) from a string, so the marks come out the same on every seed. */
function steady(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export async function seedTests() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.classTest.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const section = await tx.section.findFirst({
          where: { schoolId, name: "A", class: { name: "Class 6", sessionId: year.id } },
          select: { id: true, classId: true, class: { select: { subjects: { select: { subject: { select: { id: true, name: true } } } } } } },
        });
        if (!section) return null;
        const holidays = (await tx.holiday.findMany({ where: { schoolId, sessionId: year.id } })).map((h) => ({
          from: h.startsOn.toISOString().slice(0, 10),
          to: h.endsOn.toISOString().slice(0, 10),
          classIds: h.classIds,
        }));
        const open = (d: string) =>
          new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 &&
          !holidays.some((h) => h.from <= d && d <= h.to && (!h.classIds.length || h.classIds.includes(section.classId)));
        /** The nth school day after (n > 0) or before (n < 0) today. */
        const schoolDay = (n: number) => {
          let d = today;
          for (let k = 0; k < Math.abs(n);) if (open((d = addDays(d, Math.sign(n))))) k++;
          return d;
        };
        const startsOn = year.startsOn.toISOString().slice(0, 10);
        const endsOn = year.endsOn.toISOString().slice(0, 10);

        const subject = (name: string) => section.class.subjects.find((s) => s.subject.name === name)?.subject;
        const staff = async (phone: string) => {
          const m = await tx.membership.findFirst({ where: { schoolId, user: { phone } }, select: { id: true, user: { select: { id: true, name: true } } } });
          return m ? { membershipId: m.id, userId: m.user.id, name: m.user.name } : null;
        };
        const sunita = await staff("+919810000005");
        if (!sunita) return null;
        const pupils = await tx.enrolment.findMany({
          where: { schoolId, sessionId: year.id, sectionId: section.id, status: { not: "left" }, student: { status: "active" } },
          select: { student: { select: { id: true, admissionNo: true, name: true } } },
        });
        const families = await tx.studentGuardian.findMany({
          where: { schoolId, studentId: { in: pupils.map((p) => p.student.id) } },
          select: { studentId: true, userId: true },
        });

        const teachers = await tx.teacherAssignment.findMany({
          where: { schoolId, sectionId: section.id, kind: "subject_teacher" },
          select: { subjectId: true, membershipId: true, membership: { select: { user: { select: { id: true, name: true } } } } },
        });
        const teacherOf = (subjectId: string) => {
          const t = teachers.find((x) => x.subjectId === subjectId);
          return t ? { membershipId: t.membershipId, userId: t.membership.user.id, name: t.membership.user.name } : sunita;
        };

        type Plan = {
          subject: string;
          name: string;
          date: string;
          max: number;
          pass?: number;
          syllabus: string;
          marks: "published" | "none";
          setDaysBefore: number;
        };
        const plans: Plan[] = [
          {
            subject: "Mathematics",
            name: "Unit test 2",
            date: schoolDay(-10),
            max: 25,
            pass: 9,
            syllabus: "Fractions: equivalent fractions, comparing, adding and subtracting",
            marks: "published",
            setDaysBefore: 7,
          },
          {
            subject: "Science",
            name: "Chapter 4 quiz",
            date: schoolDay(-1),
            max: 10,
            syllabus: "Chapter 4: Sorting materials into groups",
            marks: "none",
            setDaysBefore: 5,
          },
          {
            subject: "Mathematics",
            name: "Unit test 3",
            date: schoolDay(1),
            max: 25,
            pass: 9,
            syllabus: "Decimals: place value, comparing, adding and subtracting",
            marks: "none",
            setDaysBefore: 4,
          },
          {
            subject: "English",
            name: "Reading comprehension",
            date: schoolDay(7),
            max: 20,
            syllabus: "An unseen passage and questions, like the ones in Unit 5",
            marks: "none",
            setDaysBefore: 1,
          },
        ];

        let n = 0;
        for (const p of plans) {
          const sub = subject(p.subject);
          if (!sub || p.date < startsOn || p.date > endsOn) continue;
          const by = teacherOf(sub.id);
          const setOn = addDays(p.date < today ? p.date : today, -p.setDaysBefore);
          const createdAt = at(setOn, "15:30");
          const test = await tx.classTest.create({
            data: {
              schoolId,
              sessionId: year.id,
              sectionId: section.id,
              subjectId: sub.id,
              name: p.name,
              date: day(p.date),
              maxMarks: p.max,
              passMarks: p.pass ?? null,
              syllabus: p.syllabus,
              createdBy: by.membershipId,
              createdByName: by.name,
              createdAt,
            },
          });
          const done = p.marks === "published";
          const submittedAt = at(addDays(p.date, 2), "17:10");
          const sheet = await tx.markSheet.create({
            data: {
              schoolId,
              testId: test.id,
              sectionId: section.id,
              status: done ? "published" : "open",
              ...(done ? { submittedBy: by.membershipId, submittedByName: by.name, submittedAt, publishedAt: submittedAt } : {}),
            },
          });
          // families heard of it when it was set
          const told = families.map((f) => ({
            schoolId,
            userId: f.userId,
            category: "exams",
            title: `${sub.name} test on ${new Date(`${p.date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`,
            body: `${p.name}, out of ${p.max}: ${p.syllabus}`,
            data: { testId: test.id, studentId: f.studentId },
            createdAt,
            readAt: done ? createdAt : null,
          }));
          if (told.length) await tx.notification.createMany({ data: told });
          if (done) {
            const marks = pupils.map(({ student: s }) => {
              if (s.admissionNo !== "SA-2026-001" && steady(`${s.id}${p.name}ab`) < 0.04) return { studentId: s.id, value: null, flag: "absent" as const };
              const ability = 0.45 + steady(`${s.id}ability`) * 0.5;
              const v = Math.min(1, Math.max(0.16, ability + (steady(`${s.id}${p.name}`) - 0.5) * 0.3));
              return { studentId: s.id, value: Math.round(v * p.max * 2) / 2, flag: null };
            });
            await tx.mark.createMany({ data: marks.map((m) => ({ schoolId, sheetId: sheet.id, ...m, enteredBy: by.membershipId })) });
            const counted = marks.filter((m) => m.value !== null);
            const average = Math.round((counted.reduce((a, m) => a + m.value!, 0) / Math.max(1, counted.length)) * 10) / 10;
            const byStudent = new Map(marks.map((m) => [m.studentId, m]));
            const first = (id: string) => pupils.find((x) => x.student.id === id)?.student.name.split(" ")[0] ?? "Your child";
            const out = families.map((f) => {
              const m = byStudent.get(f.studentId)!;
              return {
                schoolId,
                userId: f.userId,
                category: "exams",
                title: `${sub.name} ${p.name}: marks are out`,
                body: `${first(f.studentId)}: ${m.value === null ? "absent" : `${m.value}/${p.max}`} (class average ${average})`,
                data: { testId: test.id, studentId: f.studentId },
                createdAt: submittedAt,
              };
            });
            if (out.length) await tx.notification.createMany({ data: out });
            await tx.auditLog.create({
              data: {
                schoolId,
                actorId: by.userId,
                actorType: "user",
                action: "tests.publish",
                entity: "class_test",
                entityId: test.id,
                subject: `${p.name} · 6 A ${sub.name}`,
                after: { students: marks.length, average },
                createdAt: submittedAt,
              },
            });
          }
          await tx.auditLog.create({
            data: {
              schoolId,
              actorId: by.userId,
              actorType: "user",
              action: "tests.create",
              entity: "class_test",
              entityId: test.id,
              subject: `${p.name} · 6 A ${sub.name}`,
              after: { date: p.date, maxMarks: p.max, passMarks: p.pass ?? null, syllabus: p.syllabus },
              createdAt,
            },
          });
          n++;
        }
        return n;
      },
      { timeoutMs: 60_000 },
    );
    console.log(made === null ? "STANTHONY: class tests already there, left as they are" : `STANTHONY: ${made} class tests for 6 A`);
  } finally {
    await db.disconnect();
  }
}
