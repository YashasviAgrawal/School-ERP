import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { classes, enrollments } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { guardianLinks } from "@/server/core/people/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { createAnnouncement, type AnnouncementActor, type AnnouncementInput } from "@/server/modules/announcements/service";
import { announcementReads, announcements } from "@/server/modules/announcements/schema";
import { comment, decide, familyActorFor, listTypes, raiseRequest, startReview, type RaiseInput, type SchoolActor } from "@/server/modules/requests/service";
import { addDays, fmtDate, todayISO, weekday, zonedMoment } from "@/lib/dates";
import { rng } from "./data";
import type { SeededSchool } from "./core";

const TZ = "Asia/Kolkata";
const at = (date: string, time: string) => zonedMoment(date, time, TZ);
const HOUR = 3600_000;

/**
 * St. Anthony's: a week of notices (whole school, parents with an acknowledgement, the
 * 7-B class teacher's own, a staff notice, an urgent one this morning, one scheduled) and
 * parent requests in every state, so each inbox has something real in it.
 */
export async function seedCommunication(tx: Tx, school: SeededSchool, family: { aarav: { id: string }; ishaan: { id: string } }) {
  const rand = rng(1010);
  const today = todayISO(TZ);
  const now = new Date();
  const schoolId = school.id;
  const sessionId = school.currentSessionId;

  const person = async (emp: string) => {
    const s = school.staffByEmp.get(emp)!;
    const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, s.userId));
    return { userId: s.userId, name: u.name, perms: await loadPermissionSet(tx, schoolId, s.userId, sessionId) };
  };
  const principal = await person("EMP001");
  const office = await person("EMP002");
  const neha = await person("EMP010");
  const asAdmin = (p: typeof principal): AnnouncementActor => ({ schoolId, sessionId, userId: p.userId, name: p.name, perms: p.perms, surface: "admin" });
  const asTeacher = (p: typeof principal): AnnouncementActor => ({ schoolId, sessionId, userId: p.userId, name: p.name, perms: p.perms, surface: "teacher" });

  /* ------------------------------------------------------------ notices */

  const send = (actor: AnnouncementActor, input: AnnouncementInput, when: Date) => createAnnouncement(tx, actor, input, null, when);
  const s7b = school.sectionsByLabel.get("7-B")!.id;
  const [class10] = await tx.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, schoolId), eq(classes.displayOrder, 13)));

  const uniform = await send(
    asAdmin(principal),
    {
      title: "Winter uniform from Monday",
      body: "Dear parents,\n\nStudents will wear the winter uniform from Monday: navy blazer or pullover, grey trousers or skirt, and black shoes. Plain navy caps and mufflers are allowed.\n\nThe uniform shop at school is open 8 am to 12 noon on weekdays.\n\nDr. Meera Kapoor\nPrincipal",
      audience: { kind: "school", ids: [] },
    },
    at(addDays(today, -6), "10:15"),
  );
  let annualDay = addDays(today, 8);
  while (weekday(annualDay) !== 6) annualDay = addDays(annualDay, 1);
  const annual = await send(
    asAdmin(principal),
    {
      title: `Annual Day on ${fmtDate(annualDay, "dayMonth")}: please confirm`,
      body: `Our Annual Day is on Saturday, ${fmtDate(annualDay, "dayMonth")}, from 10 am in the school auditorium. Every class has a performance, and children need to reach school by 8:30 am in the costume their class teacher shares.\n\nPlease tap Acknowledge so we know you’ve read this. Parents are welcome; two passes per family will come home in the diary.`,
      audience: { kind: "parents", ids: [] },
      needsAck: true,
    },
    at(addDays(today, -2), "16:30"),
  );
  const staffMeeting = await send(
    asAdmin(principal),
    {
      title: "Staff meeting on Saturday at 1 pm",
      body: "All teaching staff: we meet in the conference room on Saturday at 1 pm to plan the Annual Day and the pre-boards. Please bring your class's half-yearly analysis.",
      audience: { kind: "staff", ids: [] },
    },
    at(addDays(today, -3), "14:00"),
  );
  const unitTest = await send(
    asTeacher(neha),
    {
      title: "Maths unit test on Friday",
      body: "Dear parents of 7-B,\n\nThere is a Maths unit test on Friday on Chapter 4, Simple Equations. Please help your child revise Exercise 4.1 to 4.3; the worksheet from Tuesday is good practice.\n\nNeha Sharma",
      audience: { kind: "section", ids: [s7b] },
    },
    at(addDays(today, -1), "18:10"),
  );
  const fog = await send(
    asAdmin(principal),
    {
      title: "Fog: school starts at 9 am from tomorrow",
      body: "Because of dense fog in the mornings, school will start at 9:00 am and close at 2:30 pm from tomorrow until further notice. Bus pick-up times move 45 minutes later; drivers will call you.",
      audience: { kind: "school", ids: [] },
      urgent: true,
    },
    new Date(now.getTime() - 90 * 60_000),
  );
  if (class10)
    await send(
      asAdmin(office),
      {
        title: "Class 10 pre-board date sheet",
        body: "The pre-board examinations for Class 10 begin in the first week of January. The date sheet is in the Exams section of the app, and admit cards will be given in class two days before.",
        audience: { kind: "class", ids: [class10.id] },
        scheduledFor: at(addDays(today, 2), "07:30").toISOString(),
      },
      now,
    );

  // How far each notice has been read (Anita, the demo parent, still has the Annual Day and fog notices to open).
  const [anita] = await tx.select({ id: users.id }).from(users).where(eq(users.mobile, "9200000001"));
  const readShare: [string, number, number][] = [
    [uniform.id, 0.86, 0],
    [annual.id, 0.72, 0.55],
    [staffMeeting.id, 0.6, 0],
    [unitTest.id, 0.68, 0],
    [fog.id, 0.38, 0],
  ];
  for (const [id, readP, ackP] of readShare) {
    const [a] = await tx.select({ publishedAt: announcements.publishedAt }).from(announcements).where(eq(announcements.id, id));
    const rows = await tx.select({ id: announcementReads.id, userId: announcementReads.userId, role: announcementReads.role }).from(announcementReads).where(eq(announcementReads.announcementId, id));
    for (const r of rows) {
      const skip = (r.userId === anita?.id && (id === annual.id || id === fog.id)) || (r.userId === neha.userId && id === staffMeeting.id);
      const keep = r.userId === anita?.id && (id === uniform.id || id === unitTest.id);
      if (skip || (!keep && rand() > readP)) continue;
      const readAt = new Date(Math.min(now.getTime() - 60_000, a.publishedAt!.getTime() + rand() * 20 * HOUR));
      const acked = ackP > 0 && r.role === "family" && rand() < ackP / readP;
      await tx
        .update(announcementReads)
        .set({ readAt, acknowledgedAt: acked ? new Date(Math.min(now.getTime() - 60_000, readAt.getTime() + rand() * 2 * HOUR)) : null })
        .where(eq(announcementReads.id, r.id));
    }
  }

  /* ----------------------------------------------------------- requests */

  const types = await listTypes(tx, schoolId);
  const typeOf = (kind: string) => types.find((t) => t.kind === kind)!.id;
  const guardianOf = async (studentId: string) => {
    const [g] = await tx.select({ userId: guardianLinks.userId }).from(guardianLinks).where(eq(guardianLinks.studentId, studentId)).orderBy(desc(guardianLinks.isPrimary)).limit(1);
    return g.userId;
  };
  const anyChildIn = async (label: string, n: number) => {
    const sec = school.sectionsByLabel.get(label)!;
    const rows = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.sectionId, sec.id), eq(enrollments.status, "active"), ne(enrollments.studentId, family.aarav.id), ne(enrollments.studentId, family.ishaan.id)))
      .orderBy(asc(enrollments.rollNumber))
      .limit(n + 1);
    return rows[n].studentId;
  };
  const raise = async (studentId: string, input: Omit<RaiseInput, "typeId"> & { kind: string }, day: string, userId?: string) => {
    const uid = userId ?? (await guardianOf(studentId));
    const actor = await familyActorFor(tx, schoolId, uid, studentId);
    const { kind, ...rest } = input;
    const r = await raiseRequest(tx, actor, { typeId: typeOf(kind), ...rest }, null, day);
    return { id: r.id, parent: { schoolId, userId: uid, name: actor.name } };
  };
  const handler = (p: typeof principal, surface: "admin" | "teacher"): SchoolActor => ({ schoolId, userId: p.userId, name: p.name, perms: p.perms, surface });
  const nehaT = handler(neha, "teacher");

  /**
   * Put a request's story at real times. Everything in this transaction carries the same
   * timestamp, so after each step the rows it just wrote (still at that timestamp) get `when`.
   */
  const stamp = async (id: string, when: Date) => {
    const w = when.toISOString();
    await tx.execute(sql`update request_comments set created_at = ${w}::timestamptz where request_id = ${id} and created_at = now()`);
    await tx.execute(sql`update requests set
      created_at = case when created_at = now() then ${w}::timestamptz else created_at end,
      decided_at = case when decided_at = now() then ${w}::timestamptz else decided_at end,
      last_activity_at = ${w}::timestamptz
      where id = ${id}`);
  };

  // 1 · Aarav's leave twelve days ago, approved by the class teacher
  const back = addDays(today, -12);
  const leave = await raise(family.aarav.id, { kind: "leave", fromDate: addDays(back, 1), toDate: addDays(back, 2), reason: "Fever / unwell" }, back, anita?.id);
  await stamp(leave.id, at(back, "07:40"));
  await decide(tx, nehaT, leave.id, { decision: "approve", note: "Get well soon, Aarav. Please send the medical certificate when he's back." }, back);
  await stamp(leave.id, at(back, "08:15"));

  // 2 · Aarav's blood group, waiting for the office since yesterday
  const fix = await raise(family.aarav.id, { kind: "profile_correction", changes: [{ field: "bloodGroup", to: "O+" }], reason: "His hospital report says O+. The school record shows B+." }, today, anita?.id);
  await stamp(fix.id, at(addDays(today, -1), "21:05"));

  // 3 · Ishaan's leave for a family wedding, sent this morning (lands on Neha's home)
  const wedding = await raise(family.ishaan.id, { kind: "leave", fromDate: addDays(today, 1), toDate: addDays(today, 2), reason: "Family function" }, today);
  await stamp(wedding.id, new Date(now.getTime() - 2.5 * HOUR));

  // 4 · A 7-B parent asks to meet; Neha suggests a time, the parent agrees
  const meetKid = await anyChildIn("7-B", 2);
  const meet = await raise(meetKid, { kind: "meeting", topic: "Progress in Maths after the half-yearly", fromDate: addDays(today, 2), preferredTime: "After school" }, addDays(today, -1));
  await stamp(meet.id, at(addDays(today, -1), "19:20"));
  await comment(tx, nehaT, "school", meet.id, "Happy to meet. Is Friday at 2:45 pm in the 7-B classroom fine?");
  await stamp(meet.id, at(addDays(today, -1), "20:02"));
  await comment(tx, meet.parent, "family", meet.id, "Yes, Friday at 2:45 works. Thank you, ma'am.");
  await stamp(meet.id, at(addDays(today, -1), "20:31"));

  // 5 · A bonafide certificate, waiting with the office for three days (past the reminder)
  const cert = await raise(await anyChildIn("5-A", 3), { kind: "certificate", certificate: "bonafide", purpose: "Passport application" }, addDays(today, -3));
  await stamp(cert.id, at(addDays(today, -3), "11:10"));

  // 6 · A 6-A parent's question, answered and closed
  const ct6a = await tx.execute<{ user_id: string }>(sql`
    select st.user_id from teacher_assignments ta join staff st on st.id = ta.staff_id
    where ta.section_id = ${school.sectionsByLabel.get("6-A")!.id} and ta.subject_id is null and ta.status = 'active' limit 1`);
  if (ct6a[0]) {
    const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, ct6a[0].user_id));
    const ct = handler({ userId: ct6a[0].user_id, name: u.name, perms: await loadPermissionSet(tx, schoolId, ct6a[0].user_id, sessionId) }, "teacher");
    const q = await raise(await anyChildIn("6-A", 1), { kind: "query", message: "Will the bus timings change in winter? My son waits at the stop from 6:50 am." }, addDays(today, -4));
    await stamp(q.id, at(addDays(today, -4), "07:02"));
    await decide(tx, ct, q.id, { decision: "resolve", note: "Yes. From this week, buses come 45 minutes later because of the fog. The driver will call you the day before." }, addDays(today, -4));
    await stamp(q.id, at(addDays(today, -4), "12:40"));
  }

  // 7 · A 4-B parent's leave in exam week, declined
  const exam = await raise(await anyChildIn("4-B", 4), { kind: "leave", fromDate: addDays(today, 3), toDate: addDays(today, 5), reason: "Out of town" }, addDays(today, -2));
  const ct4b = await tx.execute<{ user_id: string }>(sql`
    select st.user_id from teacher_assignments ta join staff st on st.id = ta.staff_id
    where ta.section_id = ${school.sectionsByLabel.get("4-B")!.id} and ta.subject_id is null and ta.status = 'active' limit 1`);
  if (ct4b[0]) {
    const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, ct4b[0].user_id));
    const ct = handler({ userId: ct4b[0].user_id, name: u.name, perms: await loadPermissionSet(tx, schoolId, ct4b[0].user_id, sessionId) }, "teacher");
    await stamp(exam.id, at(addDays(today, -2), "09:30"));
    await startReview(tx, ct, exam.id);
    await stamp(exam.id, at(addDays(today, -2), "13:00"));
    await decide(tx, ct, exam.id, { decision: "reject", note: "The class tests are on these days. Could you travel after Saturday instead?" }, addDays(today, -2));
    await stamp(exam.id, at(addDays(today, -2), "13:05"));
  }

  return { requestIds: [leave.id, fix.id, wedding.id, meet.id, cert.id, exam.id] };
}

/**
 * After the outbox has run: give the alerts the seed set off the times their stories
 * happened at, and mark read what the person has already seen, so inboxes look lived-in.
 */
export async function settleCommunicationAlerts(tx: Tx) {
  await tx.execute(sql`
    update notifications n set created_at = a.published_at
    from announcements a where n.data->>'announcementId' = a.id::text and a.published_at is not null`);
  await tx.execute(sql`
    update notifications n set read_at = r.read_at
    from announcement_reads r
    where n.data->>'announcementId' = r.announcement_id::text and n.user_id = r.user_id and r.read_at is not null`);
  // request alerts: dated at the request's latest step; anything older than a day is read
  await tx.execute(sql`
    update notifications n set created_at = r.last_activity_at,
      read_at = case when r.last_activity_at < now() - interval '1 day' then r.last_activity_at + interval '1 hour' else n.read_at end
    from requests r where n.data->>'requestId' = r.id::text`);
  // no push or SMS should be pretending to go out for the seeded past
  await tx.execute(sql`update notification_deliveries set status = 'skipped' where status = 'queued'`);
}

