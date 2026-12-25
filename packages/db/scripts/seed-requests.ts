import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Parent requests for St. Anthony's 6 A (class teacher Sunita Verma), so the
 * teacher's app, the parents' app and the panel have something to show:
 *
 *   Kunal Jain       leave for a family wedding, tomorrow and the day after: waiting
 *   Diya Shekhawat   a meeting about her reading: in review, the teacher has replied
 *   Aarav Gupta      a bonafide certificate for a passport: waiting for the office;
 *                    and leave last week for a fever, approved (its absences are Leave)
 *   Ira Meena        her date of birth corrected: waiting three days, so past the reminder
 *   Kavya Choudhary  a question about holiday homework: answered
 *
 * A school that already has requests is left as it is.
 */

const IST_MS = 330 * 60_000;
const HOUR = 3_600_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00Z`);

export async function seedRequests() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.parentRequest.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const now = Date.now();

        const teacher = await tx.user.findFirst({ where: { phone: "+919810000005" }, select: { id: true, name: true } });
        if (!teacher) return null;

        /** A 6 A child, by admission number, and the parent with this phone. */
        const child = async (admissionNo: string, phone: string) => {
          const s = await tx.student.findFirst({
            where: { schoolId, admissionNo },
            select: {
              id: true,
              enrolments: { where: { sessionId: year.id }, select: { sectionId: true } },
              guardians: { where: { user: { phone } }, select: { user: { select: { id: true, name: true } } } },
            },
          });
          const sectionId = s?.enrolments[0]?.sectionId;
          const parent = s?.guardians[0]?.user;
          return s && sectionId && parent ? { id: s.id, sectionId, parent } : null;
        };

        type Entry = {
          who: { id: string; name: string };
          school: boolean;
          body?: string;
          status?: "submitted" | "in_review" | "approved" | "rejected" | "resolved";
          hoursAgo: number;
        };
        const request = async (
          kid: NonNullable<Awaited<ReturnType<typeof child>>>,
          r: {
            kind: "leave" | "meeting" | "query" | "certificate" | "profile";
            routedTo: "class_teacher" | "office";
            status: "submitted" | "in_review" | "approved" | "resolved";
            details: string;
            hoursAgo: number;
            from?: string;
            to?: string;
            certificate?: "bonafide";
            field?: string;
            value?: string;
            thread?: Entry[];
          },
        ) => {
          const created = new Date(now - r.hoursAgo * HOUR);
          const closing = r.thread?.find((t) => t.status === "approved" || t.status === "resolved");
          const row = await tx.parentRequest.create({
            data: {
              schoolId,
              sessionId: year.id,
              studentId: kid.id,
              sectionId: kid.sectionId,
              kind: r.kind,
              routedTo: r.routedTo,
              status: r.status,
              raisedById: kid.parent.id,
              raisedByName: kid.parent.name,
              details: r.details,
              fromDate: r.from ? day(r.from) : null,
              toDate: r.to ? day(r.to) : null,
              certificate: r.certificate ?? null,
              field: r.field ?? null,
              value: r.value ?? null,
              decidedByName: closing?.who.name ?? null,
              decidedAt: closing ? new Date(now - closing.hoursAgo * HOUR) : null,
              createdAt: created,
            },
          });
          const entries: Entry[] = [{ who: kid.parent, school: false, status: "submitted", hoursAgo: r.hoursAgo }, ...(r.thread ?? [])];
          for (const e of entries) {
            await tx.requestComment.create({
              data: {
                schoolId,
                requestId: row.id,
                authorId: e.who.id,
                authorName: e.who.name,
                fromSchool: e.school,
                body: e.body ?? null,
                status: e.status ?? null,
                createdAt: new Date(now - e.hoursAgo * HOUR),
              },
            });
          }
          return row;
        };

        let n = 0;
        const kunal = await child("SA-2026-004", "+919829020021");
        if (kunal) {
          await request(kunal, {
            kind: "leave",
            routedTo: "class_teacher",
            status: "submitted",
            details: "Family wedding in Jaipur. He will be back on the third day.",
            hoursAgo: 5,
            from: addDays(today, 1),
            to: addDays(today, 2),
          });
          n++;
        }
        const diya = await child("SA-2026-007", "+919829020051");
        if (diya) {
          await request(diya, {
            kind: "meeting",
            routedTo: "class_teacher",
            status: "in_review",
            details: "I would like to talk about Diya's reading. Any day after 2 pm suits me.",
            hoursAgo: 30,
            thread: [
              { who: teacher, school: true, status: "in_review", body: "Thursday after school should work. I will confirm the time tomorrow.", hoursAgo: 26 },
            ],
          });
          n++;
        }
        const aarav = await child("SA-2026-001", "+919810000006");
        if (aarav) {
          await request(aarav, {
            kind: "certificate",
            routedTo: "office",
            status: "submitted",
            details: "For his passport application.",
            hoursAgo: 20,
            certificate: "bonafide",
          });
          const from = addDays(today, -8);
          const to = addDays(today, -7);
          const past = await request(aarav, {
            kind: "leave",
            routedTo: "class_teacher",
            status: "approved",
            details: "Fever. The doctor has asked him to rest for two days.",
            hoursAgo: 8 * 24 + 3,
            from,
            to,
            thread: [{ who: teacher, school: true, status: "approved", body: "Get well soon, Aarav.", hoursAgo: 8 * 24 }],
          });
          // what attendance does with approved leave: Leave on those days, absences turned to Leave
          await tx.attendanceLeave.create({
            data: { schoolId, studentId: aarav.id, fromDate: day(from), toDate: day(to), reason: past.details, requestId: past.id },
          });
          const absences = await tx.attendanceRecord.findMany({
            where: { schoolId, studentId: aarav.id, date: { gte: day(from), lte: day(to) }, status: "absent" },
            select: { id: true, dayId: true },
          });
          for (const a of absences) {
            await tx.attendanceRecord.update({ where: { id: a.id }, data: { status: "leave", note: "Fever" } });
            await tx.attendanceDay.update({ where: { id: a.dayId }, data: { absent: { decrement: 1 }, leave: { increment: 1 } } });
          }
          n += 2;
        }
        const ira = await child("SA-2026-005", "+919829020031");
        if (ira) {
          await request(ira, {
            kind: "profile",
            routedTo: "office",
            status: "submitted",
            details: "Her birth certificate says 21 August 2014.",
            hoursAgo: 3 * 24 + 2,
            field: "dateOfBirth",
            value: "2014-08-21",
          });
          n++;
        }
        const kavya = await child("SA-2026-003", "+919829020011");
        if (kavya) {
          await request(kavya, {
            kind: "query",
            routedTo: "class_teacher",
            status: "resolved",
            details: "Will the winter break homework be in the diary, or on paper?",
            hoursAgo: 50,
            thread: [
              {
                who: teacher,
                school: true,
                status: "resolved",
                body: "Both: it goes in the diary on the last day, and the children get a printed sheet.",
                hoursAgo: 44,
              },
            ],
          });
          n++;
        }
        return n;
      },
      { timeoutMs: 60_000 },
    );
    console.log(made === null ? "STANTHONY: requests already there, left as they are" : `STANTHONY: ${made} parent requests`);
  } finally {
    await db.disconnect();
  }
}
