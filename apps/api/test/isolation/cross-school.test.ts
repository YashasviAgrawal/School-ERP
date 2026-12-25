import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "../app";
import { client, signIn, world, type World } from "../world";
import { type Probe, ROUTES } from "./routes";

/**
 * Lock 3: sign in as School A's admin (every permission) and ask for School
 * B's records by id. Every answer must be 404: never B's data, never a 403
 * that would confirm the id exists.
 */
let app: INestApplication;
let w: World;
let tokenA: string;
let ids: Record<string, string>;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  tokenA = (await signIn(app, w.people.adminA.email!)).accessToken;
  const deviceB = (await signIn(app, w.people.accountantB.email!)).refreshToken.split(".")[1]!;
  const customRole = await w.db.school(w.B.id, (tx) => tx.role.create({ data: { schoolId: w.B.id, name: "B's own role", color: "#059669" } }));
  // School B's activity, so its audit log has rows to leak
  await w.db.school(w.B.id, (tx) =>
    tx.auditLog.create({ data: { schoolId: w.B.id, actorId: w.people.accountantB.id, actorType: "user", action: "role.update", entity: "role", entityId: customRole.id } }),
  );
  // School B's year, class, section and subject, with a teacher assigned
  const academics = await w.db.school(w.B.id, async (tx) => {
    const session = await tx.academicSession.create({ data: { schoolId: w.B.id, name: "2026-27", startsOn: new Date("2026-04-01"), endsOn: new Date("2027-03-31"), status: "current" } });
    const k = await tx.schoolClass.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "Class 6", position: 1 } });
    const section = await tx.section.create({ data: { schoolId: w.B.id, classId: k.id, name: "A", room: "B's room" } });
    const subject = await tx.subject.create({ data: { schoolId: w.B.id, name: "B's subject" } });
    await tx.classSubject.create({ data: { schoolId: w.B.id, classId: k.id, subjectId: subject.id } });
    await tx.teacherAssignment.create({ data: { schoolId: w.B.id, sectionId: section.id, membershipId: w.m.adminB.id, kind: "class_teacher" } });
    // a student of B's, whose guardian is the parent both schools share, with a document
    const student = await tx.student.create({ data: { schoolId: w.B.id, admissionNo: "B-001", name: "B's Child" } });
    await tx.enrolment.create({ data: { schoolId: w.B.id, studentId: student.id, sessionId: session.id, sectionId: section.id, rollNo: 1 } });
    const link = await tx.studentGuardian.create({ data: { schoolId: w.B.id, studentId: student.id, userId: w.people.parent.id, relation: "father", primary: true } });
    const file = await tx.file.create({
      data: { schoolId: w.B.id, key: `schools/${w.B.id}/student-document/b-only.pdf`, purpose: "student-document", contentType: "application/pdf", size: 10, name: "b-only.pdf" },
    });
    const doc = await tx.studentDocument.create({ data: { schoolId: w.B.id, studentId: student.id, fileId: file.id, kind: "other" } });
    // an Excel import of B's, waiting to be imported
    const batch = await tx.importBatch.create({
      data: {
        schoolId: w.B.id,
        kind: "students",
        fileName: "b-students.xlsx",
        totalRows: 1,
        validRows: 1,
        rows: { fields: ["name"], unknownColumns: [], rows: [{ line: 2, values: { name: "B's import" }, errors: [], warnings: [], notes: [] }] },
      },
    });
    // a certificate of B's whose PDF failed (so "make it again" would act on it)
    const certificate = await tx.certificate.create({
      data: { schoolId: w.B.id, studentId: student.id, sessionId: session.id, kind: "bonafide", number: "BC/B/0001", status: "failed", error: "B's" },
    });
    // a notice of B's (a draft, so every action would act on it) and a message in a B parent's inbox
    const notice = await tx.notice.create({
      data: {
        schoolId: w.B.id,
        title: "B's notice",
        body: "B only",
        audience: { to: ["parents"], classIds: [], sectionIds: [], roleIds: [] },
        audienceLabel: "Parents of the whole school",
        createdBy: w.people.accountantB.id,
      },
    });
    const notification = await tx.notification.create({ data: { schoolId: w.B.id, userId: w.people.parent.id, category: "notice", title: "B's message", body: "B only" } });
    // B's wing with its class, a timetable cell and a holiday
    const wing = await tx.bellSchedule.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "B's wing", days: [1, 2, 3, 4, 5] } });
    await tx.bellPeriod.create({ data: { schoolId: w.B.id, scheduleId: wing.id, position: 1, kind: "period", periodNo: 1, startMin: 480, endMin: 520 } });
    await tx.schoolClass.update({ where: { id: k.id }, data: { bellScheduleId: wing.id } });
    await tx.timetableSlot.create({ data: { schoolId: w.B.id, sectionId: section.id, day: 1, periodNo: 1, subjectId: subject.id, membershipId: w.m.adminB.id } });
    const holiday = await tx.holiday.create({
      data: { schoolId: w.B.id, sessionId: session.id, title: "B's holiday", startsOn: new Date("2026-12-24"), endsOn: new Date("2026-12-24") },
    });
    // B's admin away for a day, their period given to B's accountant
    const absence = await tx.staffAbsence.create({ data: { schoolId: w.B.id, membershipId: w.m.adminB.id, date: new Date("2026-12-28"), reason: "B's reason" } });
    await tx.periodCover.create({
      data: { schoolId: w.B.id, absenceId: absence.id, date: new Date("2026-12-28"), sectionId: section.id, periodNo: 1, coverId: w.m.accountantB.id },
    });
    const calendarEvent = await tx.calendarEvent.create({
      data: { schoolId: w.B.id, sessionId: session.id, kind: "ptm", title: "B's meeting", startsOn: new Date("2026-12-26"), endsOn: new Date("2026-12-26"), audience: "classes", classIds: [k.id] },
    });
    // B's register for a day, with its child absent and the parents already told
    const day = await tx.attendanceDay.create({
      data: { schoolId: w.B.id, sectionId: section.id, date: new Date("2026-12-15"), absent: 1, markedBy: w.people.adminB.id, markedByName: "Admin B" },
    });
    await tx.attendanceRecord.create({
      data: { schoolId: w.B.id, dayId: day.id, sectionId: section.id, studentId: student.id, date: new Date("2026-12-15"), status: "absent", note: "B's note", alertedAt: new Date() },
    });
    // B's syllabus for its class subject, a logged lesson that finished a topic, and homework from it
    const syllabus = await tx.syllabus.create({ data: { schoolId: w.B.id, classId: k.id, subjectId: subject.id } });
    const chapter = await tx.syllabusChapter.create({ data: { schoolId: w.B.id, syllabusId: syllabus.id, position: 0, title: "B's chapter", weeks: 2 } });
    const topic = await tx.syllabusTopic.create({ data: { schoolId: w.B.id, chapterId: chapter.id, position: 0, title: "B's topic" } });
    const lesson = await tx.lessonLog.create({
      data: { schoolId: w.B.id, sectionId: section.id, subjectId: subject.id, date: new Date("2026-12-14"), periodNo: 1, membershipId: w.m.adminB.id, teacherName: "Admin B", notes: "B's notes" },
    });
    await tx.lessonTopic.create({ data: { schoolId: w.B.id, logId: lesson.id, sectionId: section.id, topicId: topic.id, finished: true } });
    const homework = await tx.homework.create({
      data: { schoolId: w.B.id, sectionId: section.id, subjectId: subject.id, logId: lesson.id, title: "B's homework", setOn: new Date("2026-12-14"), membershipId: w.m.adminB.id, setByName: "Admin B" },
    });
    // B's exam with a paper for its class, its section's submitted mark sheet and a mark
    const exam = await tx.exam.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "B's exam" } });
    const paper = await tx.examPaper.create({ data: { schoolId: w.B.id, examId: exam.id, classId: k.id, subjectId: subject.id, date: new Date("2026-12-14"), maxMarks: 50 } });
    const sheet = await tx.markSheet.create({ data: { schoolId: w.B.id, paperId: paper.id, sectionId: section.id, status: "submitted" } });
    // a class test in B's section, its marks submitted for the office to release
    const classTest = await tx.classTest.create({
      data: { schoolId: w.B.id, sessionId: session.id, sectionId: section.id, subjectId: subject.id, name: "B's unit test", date: new Date("2026-12-10"), maxMarks: 20, createdByName: "B's teacher" },
    });
    const testSheet = await tx.markSheet.create({ data: { schoolId: w.B.id, testId: classTest.id, sectionId: section.id, status: "submitted" } });
    await tx.mark.create({ data: { schoolId: w.B.id, sheetId: sheet.id, studentId: student.id, value: 42 } });
    // B's report card (failed, so "make again" would act on it), a question in its bank, a blueprint and a paper drawn from it
    const card = await tx.reportCard.create({ data: { schoolId: w.B.id, examId: exam.id, studentId: student.id, sectionId: section.id, status: "failed", error: "B's" } });
    const question = await tx.question.create({
      data: { schoolId: w.B.id, classId: k.id, subjectId: subject.id, chapterId: chapter.id, type: "short", marks: 2, difficulty: "easy", text: "B's question", answer: "B's answer" },
    });
    const blueprint = await tx.paperBlueprint.create({
      data: { schoolId: w.B.id, classId: k.id, subjectId: subject.id, name: "B's blueprint", sections: [{ title: "Section A", type: "short", count: 1, marks: 2 }], mix: { easy: 100, medium: 0, hard: 0 } },
    });
    const generated = await tx.generatedPaper.create({
      data: { schoolId: w.B.id, blueprintId: blueprint.id, title: "B's paper", seed: 7, totalMarks: 2, status: "failed", layout: [{ title: "Section A", type: "short", marks: 2, questions: [] }] },
    });
    // B's fees: a head, a published plan for its class, a concession its child has, a receipt (its PDF failed, so "make again" would act on it) and a waiver
    const feeHead = await tx.feeHead.create({ data: { schoolId: w.B.id, name: "B's fee" } });
    const feePlan = await tx.feePlan.create({ data: { schoolId: w.B.id, classId: k.id, status: "published", publishedAt: new Date() } });
    const feeInstalment = await tx.feeInstalment.create({ data: { schoolId: w.B.id, planId: feePlan.id, name: "B's term", dueOn: new Date("2026-10-10"), position: 0 } });
    await tx.feeAmount.create({ data: { schoolId: w.B.id, instalmentId: feeInstalment.id, headId: feeHead.id, amount: 5000 } });
    const feeConcession = await tx.feeConcession.create({ data: { schoolId: w.B.id, name: "B's concession", mode: "percent", value: 10, headIds: [feeHead.id] } });
    await tx.feeStudentConcession.create({ data: { schoolId: w.B.id, sessionId: session.id, studentId: student.id, concessionId: feeConcession.id, grantedByName: "Admin B" } });
    const feeReceipt = await tx.feeReceipt.create({
      data: {
        schoolId: w.B.id,
        sessionId: session.id,
        studentId: student.id,
        number: "BR/2026-27/00001",
        amount: 1000,
        mode: "cash",
        paidOn: new Date("2026-12-01"),
        source: "counter",
        collectedByName: "Admin B",
        fileStatus: "failed",
      },
    });
    await tx.feeReceiptLine.create({ data: { schoolId: w.B.id, receiptId: feeReceipt.id, instalmentId: feeInstalment.id, headId: feeHead.id, amount: 1000 } });
    await tx.feeWaiver.create({ data: { schoolId: w.B.id, studentId: student.id, instalmentId: feeInstalment.id, amount: 50, reason: "B's reason", waivedByName: "Admin B" } });
    // money B's office handed back to B's family
    const feeCredit = await tx.feeCredit.create({ data: { schoolId: w.B.id, studentId: student.id, sessionId: session.id, kind: "refund", amount: 100, mode: "cash", on: new Date("2026-12-20"), reason: "B's refund", byName: "Admin B" } });
    // a payment B's parent has started in the app, still open
    const feeOrder = await tx.feeOrder.create({
      data: {
        schoolId: w.B.id,
        sessionId: session.id,
        studentId: student.id,
        userId: w.people.parent.id,
        userName: "Parent of two",
        amount: 4000,
        lines: [{ instalmentId: feeInstalment.id, headId: feeHead.id, amount: 4000 }],
        provider: "test",
        providerOrderId: "test_order_b",
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    // a request from B's family to delete their child's data, still open
    const dataRequest = await tx.dataRequest.create({ data: { schoolId: w.B.id, studentId: student.id, kind: "erase", requestedById: w.people.parent.id } });
    // a leave application from B's family, waiting for B's office
    const request = await tx.parentRequest.create({
      data: { schoolId: w.B.id, sessionId: session.id, studentId: student.id, sectionId: section.id, kind: "leave", routedTo: "office", raisedById: w.people.parent.id, raisedByName: "B's parent", details: "B's leave", fromDate: new Date("2026-12-14"), toDate: new Date("2026-12-15") },
    });
    return {
      request: request.id,
      dataRequest: dataRequest.id,
      feeHead: feeHead.id,
      feeInstalment: feeInstalment.id,
      feeConcession: feeConcession.id,
      feeReceipt: feeReceipt.id,
      feeCredit: feeCredit.id,
      feeOrder: feeOrder.id,
      exam: exam.id,
      sheet: sheet.id,
      classTest: classTest.id,
      testSheet: testSheet.id,
      reportCard: card.id,
      question: question.id,
      blueprint: blueprint.id,
      paper: generated.id,
      syllabus: syllabus.id,
      topic: topic.id,
      lesson: lesson.id,
      homework: homework.id,
      attendanceDay: day.id,
      wing: wing.id,
      holiday: holiday.id,
      calendarEvent: calendarEvent.id,
      absence: absence.id,
      notice: notice.id,
      notification: notification.id,
      session: session.id,
      class: k.id,
      section: section.id,
      subject: subject.id,
      student: student.id,
      guardianLink: link.id,
      document: doc.id,
      documentKey: file.key,
      importBatch: batch.id,
      importKey: `schools/${w.B.id}/import/b-only.csv`,
      certificate: certificate.id,
    };
  });
  ids = {
    device: deviceB,
    role: w.B.roles.teacher,
    customRole: customRole.id,
    member: w.m.accountantB.id,
    user: w.people.accountantB.id,
    ...academics,
  };
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

const schoolRoutes = Object.entries(ROUTES).filter(([, r]) => r.kind === "school") as [string, { kind: "school"; probe: Probe }][];

/** Values a probe may send that aren't School B ids (so they may come back in an answer): the parent is in both schools. */
const fillOnly = (): Record<string, string> => ({ guardianPhone: w.people.parent.phone!, parentUser: w.people.parent.id });

function fill(text: string) {
  const values = { ...fillOnly(), ...ids };
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!values[k]) throw new Error(`no School B fixture for {${k}}: add it in cross-school.test.ts`);
    return values[k];
  });
}

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/** Every cell of every sheet, as one string. */
async function sheetText(data: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as never);
  const out: string[] = [];
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => out.push(String(cell.text)))));
  return out.join("\n");
}

describe("lock 3: School A asks for School B's records", () => {
  it("has school routes to probe", () => {
    expect(schoolRoutes.length).toBeGreaterThan(0);
  });

  it.each(schoolRoutes)("%s keeps School B's records out of reach", async (_route, rule) => {
    const path = fill(rule.probe.path);
    const body = rule.probe.body === undefined ? {} : JSON.parse(fill(JSON.stringify(rule.probe.body)));
    const api = client(app);
    const method = rule.probe.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";
    if (rule.probe.expect === "no-leak-sheet") {
      // an Excel answer: read every cell, and look for B's ids and B's people by name
      const res = await api[method](path).set("authorization", `Bearer ${tokenA}`).buffer(true).parse(binary as never);
      expect(res.status, `${path} → ${res.status}`).toBe(200);
      const text = await sheetText(res.body as Buffer);
      const bOnly = [...Object.values(ids), "B's Child", "B-001", w.people.accountantB.name];
      expect(bOnly.filter((v) => text.includes(v)), path).toEqual([]);
      return;
    }
    const res = await api[method](path).set("authorization", `Bearer ${tokenA}`).send(body);
    const seen = `${rule.probe.method} ${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`;
    if (rule.probe.expect === "no-leak") {
      expect([200, 201], seen).toContain(res.status);
      const text = JSON.stringify(res.body);
      const leaked = Object.entries(ids).filter(([, id]) => text.includes(id)).map(([k]) => k);
      expect(leaked, seen).toEqual([]);
    } else {
      expect(res.status, seen).toBe(404);
    }
  });

  it("School B's records are untouched afterwards", async () => {
    const device = await w.db.school(w.B.id, (tx) => tx.refreshToken.findFirst({ where: { id: ids.device } }));
    expect(device?.revokedAt).toBeNull();
    const member = await w.db.school(w.B.id, (tx) => tx.membership.findFirst({ where: { id: ids.member } }));
    expect(member?.status).toBe("active");
    const role = await w.db.school(w.B.id, (tx) => tx.role.findFirst({ where: { id: ids.customRole } }));
    expect(role?.name).toBe("B's own role");
    const teacher = await w.db.school(w.B.id, (tx) => tx.rolePermission.count({ where: { roleId: ids.role } }));
    expect(teacher).toBeGreaterThan(0);
    const section = await w.db.school(w.B.id, (tx) => tx.section.findFirst({ where: { id: ids.section }, include: { class: true, assignments: true } }));
    expect(section?.room).toBe("B's room");
    expect(section?.class.name).toBe("Class 6");
    expect(section?.assignments).toHaveLength(1);
    const subject = await w.db.school(w.B.id, (tx) => tx.subject.findFirst({ where: { id: ids.subject } }));
    expect(subject?.active).toBe(true);
    const student = await w.db.school(w.B.id, (tx) =>
      tx.student.findFirst({ where: { id: ids.student }, include: { guardians: true, enrolments: true, documents: { include: { file: true } } } }),
    );
    expect(student).toMatchObject({ name: "B's Child", status: "active", photoFileId: null });
    expect(student?.guardians.map((g) => g.relation)).toEqual(["father"]);
    expect(student?.enrolments.map((e) => [e.sectionId, e.status])).toEqual([[ids.section, "studying"]]);
    expect(student?.documents[0]?.file.deletedAt).toBeNull();
    const profile = await w.db.school(w.B.id, (tx) => tx.staffProfile.count({ where: { membershipId: ids.member } }));
    expect(profile).toBe(0);
    const batch = await w.db.school(w.B.id, (tx) => tx.importBatch.findFirst({ where: { id: ids.importBatch } }));
    expect(batch).toMatchObject({ status: "previewed", totalRows: 1 });
    const cert = await w.db.school(w.B.id, (tx) => tx.certificate.findFirst({ where: { id: ids.certificate } }));
    expect(cert).toMatchObject({ status: "failed", cancelledAt: null });
    const wing = await w.db.school(w.B.id, (tx) => tx.bellSchedule.findFirst({ where: { id: ids.wing }, include: { periods: true, classes: true } }));
    expect(wing).toMatchObject({ name: "B's wing", days: [1, 2, 3, 4, 5] });
    expect(wing?.periods).toHaveLength(1);
    expect(wing?.classes.map((k) => k.id)).toEqual([ids.class]);
    const slots = await w.db.school(w.B.id, (tx) => tx.timetableSlot.findMany({ where: { sectionId: ids.section } }));
    expect(slots.map((x) => [x.day, x.periodNo, x.subjectId])).toEqual([[1, 1, ids.subject]]);
    const holiday = await w.db.school(w.B.id, (tx) => tx.holiday.findFirst({ where: { id: ids.holiday } }));
    expect(holiday).toMatchObject({ title: "B's holiday" });
    const away = await w.db.school(w.B.id, (tx) => tx.staffAbsence.findFirst({ where: { id: ids.absence }, include: { covers: true } }));
    expect(away).toMatchObject({ reason: "B's reason" });
    expect(away?.covers.map((x) => [x.periodNo, x.coverId])).toEqual([[1, ids.member]]);
    const ev = await w.db.school(w.B.id, (tx) => tx.calendarEvent.findFirst({ where: { id: ids.calendarEvent } }));
    expect(ev).toMatchObject({ title: "B's meeting", kind: "ptm", classIds: [ids.class] });
    const register = await w.db.school(w.B.id, (tx) => tx.attendanceDay.findFirst({ where: { id: ids.attendanceDay }, include: { records: true } }));
    expect(register).toMatchObject({ absent: 1, present: 0, changedAt: null });
    expect(register?.records.map((r) => [r.studentId, r.status, r.note])).toEqual([[ids.student, "absent", "B's note"]]);
    const request = await w.db.school(w.B.id, (tx) => tx.parentRequest.findFirst({ where: { id: ids.request }, include: { comments: true } }));
    expect(request).toMatchObject({ status: "submitted", decidedAt: null });
    expect(request?.comments).toEqual([]);
    const syllabus = await w.db.school(w.B.id, (tx) => tx.syllabus.findFirst({ where: { id: ids.syllabus }, include: { chapters: { include: { topics: true } } } }));
    expect(syllabus?.chapters.map((ch) => [ch.title, ch.weeks, ch.topics.map((t) => t.title)])).toEqual([["B's chapter", 2, ["B's topic"]]]);
    const lesson = await w.db.school(w.B.id, (tx) => tx.lessonLog.findFirst({ where: { id: ids.lesson }, include: { topics: true, homework: true } }));
    expect(lesson).toMatchObject({ notes: "B's notes", teacherName: "Admin B" });
    expect(lesson?.topics.map((t) => [t.topicId, t.finished])).toEqual([[ids.topic, true]]);
    expect(lesson?.homework.map((h) => h.title)).toEqual(["B's homework"]);
    const exam = await w.db.school(w.B.id, (tx) => tx.exam.findFirst({ where: { id: ids.exam }, include: { papers: { include: { sheets: { include: { marks: true } } } }, releases: true } }));
    expect(exam).toMatchObject({ name: "B's exam", datesheetSentAt: null });
    expect(exam?.releases).toEqual([]);
    expect(exam?.papers.map((p) => [p.maxMarks, p.sheets.map((x) => [x.status, x.marks.map((m) => m.value)])])).toEqual([[50, [["submitted", [42]]]]]);
    const card = await w.db.school(w.B.id, (tx) => tx.reportCard.findFirst({ where: { id: ids.reportCard } }));
    expect(card).toMatchObject({ status: "failed", error: "B's", fileId: null });
    const question = await w.db.school(w.B.id, (tx) => tx.question.findFirst({ where: { id: ids.question } }));
    expect(question).toMatchObject({ text: "B's question", answer: "B's answer", marks: 2 });
    const blueprint = await w.db.school(w.B.id, (tx) => tx.paperBlueprint.findFirst({ where: { id: ids.blueprint }, include: { papers: true } }));
    expect(blueprint?.name).toBe("B's blueprint");
    expect(blueprint?.papers.map((x) => [x.id, x.title, x.status])).toEqual([[ids.paper, "B's paper", "failed"]]);
    const feeHead = await w.db.school(w.B.id, (tx) => tx.feeHead.findFirst({ where: { id: ids.feeHead } }));
    expect([feeHead?.name, feeHead?.archivedAt, feeHead?.position]).toEqual(["B's fee", null, 0]);
    const plan = await w.db.school(w.B.id, (tx) => tx.feePlan.findFirst({ where: { classId: ids.class }, include: { instalments: { include: { amounts: true } } } }));
    expect(plan?.status).toBe("published");
    expect(plan?.instalments.map((i) => [i.id, i.name, i.amounts.map((a) => [a.headId, a.amount])])).toEqual([[ids.feeInstalment, "B's term", [[ids.feeHead, 5000]]]]);
    const concession = await w.db.school(w.B.id, (tx) => tx.feeConcession.findFirst({ where: { id: ids.feeConcession }, include: { students: true } }));
    expect([concession?.name, concession?.value, concession?.archivedAt, concession?.students.length]).toEqual(["B's concession", 10, null, 1]);
    const receipt = await w.db.school(w.B.id, (tx) => tx.feeReceipt.findFirst({ where: { id: ids.feeReceipt }, include: { lines: true } }));
    expect([receipt?.status, receipt?.fileStatus, receipt?.cancelReason, receipt?.lines.length]).toEqual(["paid", "failed", null, 1]);
    const fees = await w.db.school(w.B.id, (tx) => Promise.all([tx.feeReceipt.count(), tx.feeWaiver.count(), tx.feeStudentHead.count(), tx.feeHead.count()]));
    expect(fees).toEqual([1, 1, 0, 1]);
    const order = await w.db.school(w.B.id, (tx) => tx.feeOrder.findFirst({ where: { id: ids.feeOrder } }));
    expect([order?.status, order?.receiptId]).toEqual(["created", null]);
    const credit = await w.db.school(w.B.id, (tx) => tx.feeCredit.findFirst({ where: { id: ids.feeCredit } }));
    expect([credit?.amount, credit?.cancelledAt]).toEqual([100, null]);
    expect(await w.db.school(w.B.id, (tx) => tx.feeCredit.count())).toBe(1);
    expect(await w.db.school(w.B.id, (tx) => Promise.all([tx.feeReminder.count(), tx.feeFollowUp.count()]))).toEqual([0, 0]);
  });
});
