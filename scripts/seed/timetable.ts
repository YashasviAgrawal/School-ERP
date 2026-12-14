import { and, eq, isNotNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { classes, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { bellPeriods, bellSchedules, timetableSlots } from "@/server/modules/timetable/schema";
import { diaryDigests, diaryEntries, diarySeen } from "@/server/modules/diary/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { enrollments } from "@/server/core/academics/schema";
import { isWeeklyOff } from "@/server/core/calendar";
import { addDays, todayISO } from "@/lib/dates";
import { isoDay, overlaps } from "@/lib/timetable";
import { rng } from "./data";
import type { SeededSchool } from "./core";

type Row = { kind: "period" | "break"; label?: string; start: string; end: string };

const SENIOR: Row[] = [
  { kind: "break", label: "Assembly", start: "07:50", end: "08:10" },
  { kind: "period", start: "08:10", end: "08:50" },
  { kind: "period", start: "08:50", end: "09:30" },
  { kind: "period", start: "09:30", end: "10:10" },
  { kind: "break", label: "Short break", start: "10:10", end: "10:25" },
  { kind: "period", start: "10:25", end: "11:05" },
  { kind: "period", start: "11:05", end: "11:45" },
  { kind: "break", label: "Lunch", start: "11:45", end: "12:15" },
  { kind: "period", start: "12:15", end: "12:55" },
  { kind: "period", start: "12:55", end: "13:35" },
  { kind: "period", start: "13:35", end: "14:15" },
];

const JUNIOR: Row[] = [
  { kind: "break", label: "Assembly", start: "08:00", end: "08:20" },
  { kind: "period", start: "08:20", end: "08:55" },
  { kind: "period", start: "08:55", end: "09:30" },
  { kind: "period", start: "09:30", end: "10:05" },
  { kind: "break", label: "Tiffin", start: "10:05", end: "10:30" },
  { kind: "period", start: "10:30", end: "11:05" },
  { kind: "period", start: "11:05", end: "11:40" },
  { kind: "period", start: "11:40", end: "12:15" },
];

/** Lessons a week per subject; what's left over becomes Games / Library / Activity. */
const QUOTA: Record<string, number> = {
  English: 7,
  Hindi: 6,
  Mathematics: 6,
  Numbers: 6,
  Science: 7,
  "Social Science": 6,
  EVS: 5,
  Sanskrit: 4,
  Computer: 3,
  Art: 3,
};
const FILLERS = ["Games", "Library", "Activity", "Games", "Music"];

async function makeSchedule(tx: Tx, schoolId: string, sessionId: string, name: string, rows: Row[], classIds: string[], isDefault: boolean) {
  const [s] = await tx.insert(bellSchedules).values({ schoolId, sessionId, name, isDefault, classIds, days: [1, 2, 3, 4, 5, 6] }).returning({ id: bellSchedules.id });
  let n = 0;
  await tx.insert(bellPeriods).values(rows.map((r, i) => ({ schoolId, scheduleId: s.id, position: i, kind: r.kind, periodNo: r.kind === "period" ? ++n : null, label: r.label ?? null, startTime: r.start, endTime: r.end })));
  return rows.filter((r) => r.kind === "period");
}

/**
 * Bell schedules for the current session and a full, clash-free week for every section
 * (except `leaveEmpty`, so the office has one to build in the demo). Lessons are dealt
 * period by period across all sections, so no teacher is ever in two rooms at once.
 */
export async function seedTimetable(tx: Tx, school: SeededSchool, opts: { juniorUpTo: number | null; leaveEmpty: string[]; seed: number }) {
  const rand = rng(opts.seed);
  const schoolId = school.id;
  const sessionId = school.currentSessionId;
  const classRows = await tx.select({ id: classes.id, order: classes.displayOrder }).from(classes).where(eq(classes.schoolId, schoolId));
  const juniorIds = opts.juniorUpTo === null ? [] : classRows.filter((c) => c.order <= opts.juniorUpTo!).map((c) => c.id);
  const senior = await makeSchedule(tx, schoolId, sessionId, juniorIds.length ? "Senior wing" : "School day", SENIOR, [], true);
  const junior = juniorIds.length ? await makeSchedule(tx, schoolId, sessionId, "Junior wing", JUNIOR, juniorIds, false) : null;

  const secs = await tx
    .select({ id: sections.id, classId: sections.classId })
    .from(sections)
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)));
  const skip = new Set(opts.leaveEmpty.map((l) => school.sectionsByLabel.get(l)?.id));
  const subs = await tx.select({ id: subjects.id, classId: subjects.classId, name: subjects.name }).from(subjects).where(eq(subjects.sessionId, sessionId));
  const assigned = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, staffId: teacherAssignments.staffId })
    .from(teacherAssignments)
    .where(and(eq(teacherAssignments.sessionId, sessionId), isNotNull(teacherAssignments.subjectId)));
  const teacherOf = new Map(assigned.map((a) => [`${a.sectionId}:${a.subjectId}`, a.staffId]));

  type Plan = { id: string; rows: Row[]; left: Map<string, number>; subjects: { id: string; name: string; staffId: string | null }[]; filler: number };
  const plans: Plan[] = secs
    .filter((s) => !skip.has(s.id))
    .map((s) => {
      const list = subs.filter((x) => x.classId === s.classId).map((x) => ({ id: x.id, name: x.name, staffId: teacherOf.get(`${s.id}:${x.id}`) ?? null }));
      return { id: s.id, rows: juniorIds.includes(s.classId) ? junior! : senior, left: new Map(list.map((x) => [x.id, QUOTA[x.name] ?? 4])), subjects: list, filler: Math.floor(rand() * FILLERS.length) };
    });

  const busy = new Map<string, { start: string; end: string }[]>(); // `${staffId}:${day}` → times taken
  const out: (typeof timetableSlots.$inferInsert)[] = [];
  for (let day = 1; day <= 6; day++) {
    const today = new Map<string, Map<string, number>>(plans.map((p) => [p.id, new Map()]));
    const max = Math.max(...plans.map((p) => p.rows.length));
    for (let p = 0; p < max; p++) {
      const order = [...plans].sort(() => rand() - 0.5);
      for (const plan of order) {
        const at = plan.rows[p];
        if (!at) continue;
        const used = today.get(plan.id)!;
        const free = (staffId: string | null) => !staffId || !(busy.get(`${staffId}:${day}`) ?? []).some((b) => overlaps(b, at));
        const pick = plan.subjects
          .filter((s) => (plan.left.get(s.id) ?? 0) > 0 && (used.get(s.id) ?? 0) < 2 && free(s.staffId))
          .sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0) || (plan.left.get(b.id) ?? 0) - (plan.left.get(a.id) ?? 0) || rand() - 0.5)[0];
        if (pick) {
          plan.left.set(pick.id, plan.left.get(pick.id)! - 1);
          used.set(pick.id, (used.get(pick.id) ?? 0) + 1);
          if (pick.staffId) busy.set(`${pick.staffId}:${day}`, [...(busy.get(`${pick.staffId}:${day}`) ?? []), at]);
          out.push({ schoolId, sessionId, sectionId: plan.id, day, periodNo: p + 1, subjectId: pick.id, staffId: pick.staffId });
        } else {
          out.push({ schoolId, sessionId, sectionId: plan.id, day, periodNo: p + 1, label: FILLERS[plan.filler++ % FILLERS.length] });
        }
      }
    }
  }
  for (let i = 0; i < out.length; i += 1000) await tx.insert(timetableSlots).values(out.slice(i, i + 1000));
  return out.length;
}

/* ------------------------------------------------------------------- diary */

export const TEXTS: Record<string, { homework: string[]; classwork: string[] }> = {
  English: {
    homework: [
      "Read chapter 6 (“The Brave Little Kite”) and answer questions 1–5 in the notebook.",
      "Write a paragraph of 120 words on “My favourite festival”.",
      "Learn the spellings from page 42. Dictation tomorrow.",
      "Complete the worksheet on adjectives (degrees of comparison).",
    ],
    classwork: ["Reading and discussion of the poem “Daffodils”.", "Grammar: tenses — simple past and past continuous, with examples.", "Comprehension passage done in class; corrections to be checked."],
  },
  Hindi: {
    homework: ["पाठ 7 के प्रश्न-उत्तर याद करें।", "‘मेरा विद्यालय’ पर 10 वाक्य लिखें।", "सुलेख: पृष्ठ 18 एक बार लिखें।"],
    classwork: ["पाठ 7 ‘ईदगाह’ का वाचन और कठिन शब्द।", "व्याकरण: संज्ञा के भेद।"],
  },
  Mathematics: {
    homework: [
      "Exercise 6.2, questions 1 to 8. Show all steps.",
      "Practice sheet on fractions (both sides). Bring it tomorrow.",
      "Exercise 4.3: word problems 1–6 on simple equations.",
      "Revise tables 12 to 15; quick quiz on Friday.",
    ],
    classwork: ["Introduction to integers on the number line.", "Solved examples on area and perimeter of rectangles.", "Simple equations: transposing terms — examples 1 to 5."],
  },
  Numbers: { homework: ["Write numbers 1 to 50 in the notebook.", "Colour the picture and count the balloons."], classwork: ["Counting with beads: 1 to 20.", "Bigger and smaller numbers using pictures."] },
  Science: {
    homework: ["Draw and label the parts of a flower.", "Answer the questions at the end of chapter 5 (Nutrition in plants).", "Collect three kinds of leaves for tomorrow's activity."],
    classwork: ["Experiment: testing for starch in leaves (iodine test).", "Chapter 5: photosynthesis explained with a diagram."],
  },
  "Social Science": {
    homework: ["Mark the major rivers of India on the outline map.", "Read pages 54–58 and make notes on the Mughal empire."],
    classwork: ["Map work: states and capitals of North India.", "Discussion: the role of the Panchayat."],
  },
  EVS: { homework: ["Paste pictures of five domestic animals.", "Write five lines on “Save water”."], classwork: ["Our helpers: the postman, doctor and farmer.", "Plants around us — nature walk in the school garden."] },
  Sanskrit: { homework: ["शब्द रूप ‘बालक’ याद करें।", "पाठ 3 के श्लोक कंठस्थ करें।"], classwork: ["धातु रूप ‘पठ्’ लट् लकार।"] },
  Computer: { homework: ["Write the steps to save a file in MS Paint.", "List five input and five output devices."], classwork: ["Practical: typing practice in the lab.", "Introduction to Scratch — moving a sprite."] },
  Art: { homework: ["Bring crayons and an A4 drawing sheet.", "Complete the landscape drawing started in class."], classwork: ["Paper-folding: making a boat.", "Colour wheel — primary and secondary colours."] },
};
const NOTES = [
  "Tomorrow is the class photograph. Please send your child in a clean, full uniform.",
  "Please sign the consent slip for the planetarium trip and send it back by Friday.",
  "Bring a packed healthy lunch tomorrow — fruit, sandwich or poha. No junk food, please.",
  "Library books are due back this week. Please check your child's bag.",
];

async function seedDiary(tx: Tx, school: SeededSchool, opts: { days: number; seed: number; todayOpen: string[] }) {
  const rand = rng(opts.seed);
  const pickOf = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const schoolId = school.id;
  const sessionId = school.currentSessionId;
  const today = todayISO();
  const dates: string[] = [];
  for (let d = today; dates.length < opts.days && d >= "2026-11-01"; d = addDays(d, -1)) if (!isWeeklyOff(d, "sun") && !(d >= "2026-11-07" && d <= "2026-11-11") && d !== "2026-11-24") dates.unshift(d);

  const assigned = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, userId: staff.userId, subjectName: subjects.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .leftJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
    .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, sessionId)));
  const slotDays = await tx.select({ sectionId: timetableSlots.sectionId, day: timetableSlots.day, subjectId: timetableSlots.subjectId }).from(timetableSlots).where(eq(timetableSlots.sessionId, sessionId));
  const taught = new Set(slotDays.map((s) => `${s.sectionId}:${s.day}:${s.subjectId}`));
  const open = new Set(opts.todayOpen.map((l) => school.sectionsByLabel.get(l)?.id));

  const rows: (typeof diaryEntries.$inferInsert)[] = [];
  for (const date of dates) {
    const day = isoDay(date);
    for (const sec of school.sectionsByLabel.values()) {
      const mine = assigned.filter((a) => a.sectionId === sec.id);
      for (const a of mine) {
        if (!a.subjectId) {
          if (rand() < 0.12) rows.push({ schoolId, sessionId, sectionId: sec.id, subjectId: null, date, type: "note", body: pickOf(NOTES), postedBy: a.userId, createdAt: new Date(`${date}T14:${String(10 + Math.floor(rand() * 40))}:00+05:30`) });
          continue;
        }
        if (taught.size && !taught.has(`${sec.id}:${day}:${a.subjectId}`)) continue;
        // today: some posts are still to come, so the demo teacher can add her own
        if (date === today && (open.has(sec.id) ? a.subjectName === "Mathematics" || rand() < 0.5 : rand() < 0.3)) continue;
        if (rand() < 0.35) continue;
        const bank = TEXTS[a.subjectName ?? ""] ?? TEXTS.English;
        const homework = rand() < 0.72;
        rows.push({
          schoolId,
          sessionId,
          sectionId: sec.id,
          subjectId: a.subjectId,
          date,
          type: homework ? "homework" : "classwork",
          body: pickOf(homework ? bank.homework : bank.classwork),
          dueDate: homework ? addDays(date, isoDay(date) === 6 ? 2 : 1) : null,
          postedBy: a.userId,
          createdAt: new Date(`${date}T${String(9 + Math.floor(rand() * 6)).padStart(2, "0")}:${String(Math.floor(rand() * 60)).padStart(2, "0")}:00+05:30`),
        });
      }
    }
  }
  // today's posts can't be from later today
  const now = new Date();
  for (const r of rows) if (r.createdAt && r.createdAt > now) r.createdAt = new Date(now.getTime() - (5 + Math.floor(rand() * 120)) * 60_000);
  const inserted: { id: string; sectionId: string; date: string }[] = [];
  for (let i = 0; i < rows.length; i += 1000)
    inserted.push(...(await tx.insert(diaryEntries).values(rows.slice(i, i + 1000)).returning({ id: diaryEntries.id, sectionId: diaryEntries.sectionId, date: diaryEntries.date })));

  // most families acknowledge most of the past days
  const fams = await tx
    .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId, userId: guardianLinks.userId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, students.id), eq(guardianLinks.isPrimary, true)))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")));
  const seen: (typeof diarySeen.$inferInsert)[] = [];
  const keen = new Map(fams.map((f) => [f.studentId, 0.4 + rand() * 0.55]));
  for (const e of inserted) {
    if (e.date === today) continue;
    for (const f of fams) if (f.sectionId === e.sectionId && rand() < keen.get(f.studentId)!) seen.push({ schoolId, entryId: e.id, studentId: f.studentId, userId: f.userId });
  }
  for (let i = 0; i < seen.length; i += 2000) await tx.insert(diarySeen).values(seen.slice(i, i + 2000)).onConflictDoNothing();
  const past = dates.filter((d) => d < today);
  if (past.length) await tx.insert(diaryDigests).values(past.map((date) => ({ schoolId, date, families: fams.length })));
  return { entries: inserted.length, seen: seen.length };
}

export async function seedTimetableAndDiary(tx: Tx, a: SeededSchool, b: SeededSchool) {
  const sa = await seedTimetable(tx, a, { juniorUpTo: 8, leaveEmpty: ["10-B"], seed: 808 });
  const sb = await seedTimetable(tx, b, { juniorUpTo: null, leaveEmpty: [], seed: 809 });
  const da = await seedDiary(tx, a, { days: 12, seed: 810, todayOpen: ["7-B"] });
  const db = await seedDiary(tx, b, { days: 8, seed: 811, todayOpen: [] });
  console.log(`  timetable: ${sa + sb} lessons · diary: ${da.entries + db.entries} entries, ${da.seen + db.seen} seen`);
}
