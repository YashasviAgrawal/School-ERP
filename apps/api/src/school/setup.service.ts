import { Inject, Injectable } from "@nestjs/common";
import type { SetupChecklist, SetupStep, SetupStepKey } from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import type { SchoolCtx } from "../common/school-ctx";
import { DB, type Db } from "../db/db.module";

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const names = (list: string[], max = 3) => (list.length > max ? `${list.slice(0, max).join(", ")} and ${list.length - max} more` : list.join(", "));
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * The admin dashboard's set-up checklist, in the design's order: the year,
 * classes and sections, subjects, staff, students (these five come before
 * anyone is invited), teachers for every section and subject, bell timings
 * and the timetable, the calendar, and going live. Every step reads the
 * school's own data for this year; nothing is ticked by hand.
 */
@Injectable()
export class SetupService {
  constructor(@Inject(DB) private readonly db: Db) {}

  checklist(c: SchoolCtx): Promise<SetupChecklist> {
    const schoolId = c.who.schoolId;
    return this.db.school(
      schoolId,
      async (tx) => {
        const year = await currentSession(tx, schoolId);
        const [school, classes, staff, enrolled, noParentPhone, assignments, slots, bells, holidays, events] = await Promise.all([
          tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { status: true } }),
          tx.schoolClass.findMany({
            where: { schoolId, sessionId: year.id },
            select: { name: true, sections: { select: { id: true, name: true } }, subjects: { select: { subjectId: true } } },
            orderBy: { position: "asc" },
          }),
          tx.membership.findMany({
            where: { schoolId, status: "active", role: { audience: "staff" } },
            select: { id: true, role: { select: { key: true } }, user: { select: { phone: true } } },
          }),
          tx.enrolment.count({ where: { schoolId, sessionId: year.id, student: { status: "active" } } }),
          tx.enrolment.count({
            where: { schoolId, sessionId: year.id, student: { status: "active", guardians: { none: { user: { phone: { not: null } } } } } },
          }),
          tx.teacherAssignment.findMany({
            where: { schoolId, section: { class: { sessionId: year.id } } },
            select: { sectionId: true, kind: true, subjectId: true, membershipId: true },
          }),
          tx.timetableSlot.findMany({ where: { schoolId, section: { class: { sessionId: year.id } } }, select: { sectionId: true }, distinct: ["sectionId"] }),
          tx.bellSchedule.count({ where: { schoolId, sessionId: year.id } }),
          tx.holiday.count({ where: { schoolId, sessionId: year.id } }),
          tx.calendarEvent.count({ where: { schoolId, sessionId: year.id } }),
        ]);

        const sections = classes.flatMap((k) =>
          k.sections.map((s) => ({ ...s, label: `${k.name.replace(/^Class\s+/i, "")} ${s.name}`, subjects: k.subjects })),
        );
        const withoutSubjects = classes.filter((k) => k.subjects.length === 0).map((k) => k.name);
        const teaching = new Set(assignments.map((a) => a.membershipId));
        const teachers = staff.filter((m) => m.role.key === "teacher" || teaching.has(m.id)).length;
        const staffNoPhone = staff.filter((m) => !m.user.phone).length;
        const classTeacher = new Set(assignments.filter((a) => a.kind === "class_teacher").map((a) => a.sectionId));
        const subjectTeacher = new Set(assignments.filter((a) => a.kind === "subject_teacher").map((a) => `${a.sectionId}:${a.subjectId}`));
        const noClassTeacher = sections.filter((s) => !classTeacher.has(s.id)).map((s) => s.label);
        const noSubjectTeacher = sections.reduce((sum, s) => sum + s.subjects.filter((x) => !subjectTeacher.has(`${s.id}:${x.subjectId}`)).length, 0);
        const timetabled = new Set(slots.map((s) => s.sectionId));
        const noTimetable = sections.filter((s) => !timetabled.has(s.id)).map((s) => s.label);
        const live = school.status === "active";

        const step = (
          key: SetupStepKey,
          label: string,
          required: boolean,
          done: boolean,
          detail: string,
          href: string | null,
          permission: string | null,
        ): SetupStep => ({
          key,
          label,
          required,
          done,
          detail,
          href,
          permission,
        });
        const steps: SetupStep[] = [
          step(
            "year",
            "Academic year",
            true,
            true,
            `${year.name}, ${day(year.startsOn)} to ${day(year.endsOn)}, is the current year.`,
            "/classes",
            "academics.manage",
          ),
          step(
            "classes",
            "Classes and sections",
            true,
            sections.length > 0,
            sections.length > 0
              ? `${n(classes.length, "class", "classes")}, ${n(sections.length, "section")}.`
              : "No classes yet. Set up a usual school's classes in one go.",
            "/classes",
            "academics.manage",
          ),
          step(
            "subjects",
            "Subjects for each class",
            true,
            classes.length > 0 && withoutSubjects.length === 0,
            classes.length === 0
              ? "Comes after the classes."
              : withoutSubjects.length
                ? `${n(withoutSubjects.length, "class has", "classes have")} no subjects: ${names(withoutSubjects)}.`
                : "Every class has its subjects.",
            "/subjects",
            "academics.manage",
          ),
          step(
            "staff",
            "Staff, each with a mobile number",
            true,
            teachers > 0,
            teachers > 0
              ? `${n(staff.length, "staff member")}, ${n(teachers, "teacher")}${staffNoPhone ? `; ${staffNoPhone} without a mobile number` : ""}.`
              : "No teachers yet. Add them one by one or import the staff sheet.",
            "/staff",
            "staff.manage",
          ),
          step(
            "students",
            "Students and their parents",
            true,
            enrolled > 0,
            enrolled > 0
              ? `${n(enrolled, "student")} this year${noParentPhone ? `; ${noParentPhone} without a parent's mobile number` : ", every one with a parent's mobile number"}.`
              : "No students yet. Import the student sheet: parent accounts and brothers and sisters are linked for you.",
            "/students",
            "students.manage",
          ),
          step(
            "teachers",
            "A teacher for every section and subject",
            false,
            sections.length > 0 && noClassTeacher.length === 0 && noSubjectTeacher === 0,
            sections.length === 0
              ? "Comes after the classes."
              : [
                  noClassTeacher.length
                    ? `${n(noClassTeacher.length, "section")} without a class teacher (${names(noClassTeacher)})`
                    : "Every section has a class teacher",
                  noSubjectTeacher ? `${n(noSubjectTeacher, "subject")} without a teacher` : "every subject has a teacher",
                ].join("; ") + ".",
            "/classes",
            "assignments.manage",
          ),
          step(
            "timetable",
            "Bell timings and the timetable",
            false,
            bells > 0 && sections.length > 0 && noTimetable.length === 0,
            bells === 0
              ? "No bell timings yet."
              : sections.length === 0
                ? "Comes after the classes."
                : noTimetable.length
                  ? `${sections.length - noTimetable.length} of ${n(sections.length, "section")} have a timetable; not yet ${names(noTimetable)}.`
                  : "Every section has a timetable.",
            "/timetable",
            "timetable.manage",
          ),
          step(
            "calendar",
            "The year's calendar",
            false,
            holidays + events > 0,
            holidays + events > 0 ? `${n(holidays, "holiday")} and ${n(events, "event")} this year.` : "Add the holidays, events and parent-teacher meetings.",
            "/calendar",
            "calendar.manage",
          ),
          step(
            "live",
            "Go live",
            false,
            live,
            live
              ? "The school is live: parents and teachers use the app."
              : "Your platform contact switches the school from trial to live when the required steps are done.",
            null,
            null,
          ),
        ];
        return {
          steps,
          done: steps.filter((s) => s.done).length,
          total: steps.length,
          requiredLeft: steps.filter((s) => s.required && !s.done).length,
        };
      },
      { userId: c.who.userId },
    );
  }
}
