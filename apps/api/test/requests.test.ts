import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { CertificatesService } from "../src/people/certificates.service";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { RequestsService } from "../src/requests/requests.service";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * Parent requests: leave, meetings and questions go to the class teacher,
 * certificates and corrections to the office (and to the office when a
 * section has no class teacher). Every change reaches the parent; approved
 * leave turns absences into Leave and starts later registers at Leave; an
 * approved correction changes the profile; requests left waiting remind
 * whoever handles them.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let svc: RequestsService;
let admin: string;
let teacher: string;
let teacherB: string;
let principal: string;
let clerk: string;
let parent: string;
let otherParent: string;
const sections: Record<string, string> = {};
const students: Record<string, string> = {};
const made: string[] = [];
const stamp = String(Date.now() % 100_000_000).padStart(8, "0");
const ishaanParent = `+9175${stamp}`;
const phones = { teacherB: `+9174${stamp}`, principal: `+9173${stamp}`, clerk: `+9172${stamp}` };

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

/** A workbook from an export route, as rows of cell text (header first). */
const sheet = async (path: string, token: string) => {
  const r = await api
    .get(path)
    .set(auth(token))
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  if (r.status !== 200) return { status: r.status, rows: [] as string[][], name: "" };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body as never);
  const ws = wb.worksheets[0]!;
  const rows: string[][] = [];
  ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1).map((v) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)))));
  return { status: r.status, rows, name: String(r.headers["content-disposition"] ?? "") };
};
const today = () => todayIn("Asia/Kolkata");
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const raise = (body: object, token = parent) => api.post("/api/v2/my/requests").set(auth(token)).send(body);
const act = (id: string, body: object, token = teacher) => api.patch(`/api/v2/requests/${id}`).set(auth(token)).send(body);
const inbox = (userPhone: string) =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, category: "requests", user: { phone: userPhone } },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true, data: true },
    }),
  );
const last = async (userPhone: string) => (await inbox(userPhone)).at(-1);

async function otp(phone: string) {
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  return (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken as string;
}

async function staff(name: string, phone: string, roleId: string) {
  const { hashPassword } = await import("@erp/db");
  const u = await w.db.platform(async (tx) => tx.user.create({ data: { name, phone, passwordHash: await hashPassword("Test@1234") } }));
  made.push(u.id);
  const m = await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId } }));
  return m.id;
}

let leave: { id: string };

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  svc = app.get(RequestsService);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B", "C"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const x of s.body.classes[0].sections) sections[`6 ${x.name}`] = x.id;
  const maths = s.body.subjects.find((x: { name: string }) => x.name === "Mathematics").id;
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Everyone", days: [1, 2, 3, 4, 5, 6, 7], rows: [{ kind: "period", starts: "08:00", ends: "08:40" }], classIds: [s.body.classes[0].id] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);

  // Teacher A: class teacher of 6 A and maths teacher of 6 B; another teacher has 6 B; 6 C has no class teacher
  const teacherBId = await staff("Teacher Six B", phones.teacherB, w.A.roles.teacher);
  await staff("The Principal", phones.principal, w.A.roles.principal);
  await staff("Office Clerk", phones.clerk, w.A.roles.front_office);
  const set = (path: string, body: object) => api.put(path).set(auth(admin)).send(body);
  expect((await set(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`, { membershipId: w.m.teacherA.id })).status).toBe(200);
  expect((await set(`/api/v2/academics/sections/${sections["6 B"]}/class-teacher`, { membershipId: teacherBId })).status).toBe(200);
  expect((await set(`/api/v2/academics/sections/${sections["6 B"]}/subjects/${maths}/teacher`, { membershipId: w.m.teacherA.id })).status).toBe(200);
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  teacherB = (await signIn(app, phones.teacherB)).accessToken;
  principal = (await signIn(app, phones.principal)).accessToken;
  clerk = (await signIn(app, phones.clerk)).accessToken;

  const admit = async (name: string, section: string, guardian: string, phone: string) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({
        name,
        sectionId: sections[section],
        admissionDate: year().from,
        guardians: [{ name: guardian, phone: phone.replace("+91", ""), relation: "father" }],
      });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    students[name] = r.body.id;
  };
  await admit("Aarav Gupta", "6 A", "Parent of two", w.people.parent.phone!);
  await admit("Riya Gupta", "6 B", "Parent of two", w.people.parent.phone!);
  await admit("Kabir Gupta", "6 C", "Parent of two", w.people.parent.phone!);
  await admit("Ishaan Rao", "6 A", "Ishaan's father", ishaanParent);
  parent = await otp(w.people.parent.phone!);
  otherParent = await otp(ishaanParent);
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: ishaanParent }] } }));
  await w?.cleanup();
  await app?.close();
});

describe("what a parent can ask for", () => {
  it("lists the kinds the school takes and who leave goes to, for each child", async () => {
    const r = await api.get(`/api/v2/my/requests?studentId=${students["Aarav Gupta"]}`).set(auth(parent));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ student: { name: "Aarav Gupta", section: "6 A" }, classTeacher: "Teacher A", items: [] });
    expect(r.body.kinds).toEqual(["leave", "meeting", "query", "certificate", "profile"]);
    expect((await api.get(`/api/v2/my/requests?studentId=${students["Kabir Gupta"]}`).set(auth(parent))).body.classTeacher).toBeNull();
  });

  it("is a parent's: staff find nothing there and a student's own sign-in is refused", async () => {
    expect((await api.get("/api/v2/my/requests").set(auth(teacher))).status).toBe(404);
    expect((await raise({ studentId: students["Aarav Gupta"], kind: "query", details: "Hello?" }, admin)).status).toBe(404);
    const student = await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: "Test@1234", client: "app" });
    expect((await api.get("/api/v2/my/requests").set(auth(student.body.tokens.accessToken))).status).toBe(403);
    // and parents don't see the school's list
    expect((await api.get("/api/v2/requests").set(auth(parent))).status).toBe(403);
  });

  it("only for their own children", async () => {
    expect((await api.get(`/api/v2/my/requests?studentId=${students["Aarav Gupta"]}`).set(auth(otherParent))).status).toBe(404);
    expect((await raise({ studentId: students["Aarav Gupta"], kind: "query", details: "Not mine" }, otherParent)).status).toBe(404);
  });
});

describe("leave", () => {
  it("is checked: the right order, this year, not too long ago, not too long", async () => {
    const base = { studentId: students["Aarav Gupta"], kind: "leave", details: "Fever" };
    expect((await raise({ ...base, from: addDays(today(), 2), to: today() })).status).toBe(422);
    expect((await raise({ ...base, from: addDays(today(), -20), to: today() })).status).toBe(422);
    expect((await raise({ ...base, from: today(), to: addDays(today(), 40) })).status).toBe(422);
    expect((await raise({ ...base, from: today(), to: today(), details: "" })).status).toBe(422);
  });

  it("goes to the class teacher, who hears of it; sending it again returns the same one", async () => {
    // Aarav was marked absent today before the parent wrote
    const mark = await api
      .put(`/api/v2/attendance/sections/${sections["6 A"]}/${today()}`)
      .set(auth(teacher))
      .send({ marks: [{ studentId: students["Aarav Gupta"], status: "absent" }] });
    expect(mark.status, JSON.stringify(mark.body)).toBe(200);

    const clientKey = randomUUID();
    const body = { studentId: students["Aarav Gupta"], kind: "leave", from: today(), to: addDays(today(), 1), details: "Fever since last night", clientKey };
    const r = await raise(body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      kind: "leave",
      status: "submitted",
      routedTo: "class_teacher",
      handler: "Teacher A",
      raisedBy: "Parent of two",
      days: 2,
      student: { name: "Aarav Gupta", section: "6 A" },
      can: { comment: true, withdraw: true, approve: false },
    });
    expect(r.body.thread).toHaveLength(1);
    expect(r.body.thread[0]).toMatchObject({ status: "submitted", fromSchool: false, body: null });
    leave = r.body;
    const again = await raise(body);
    expect(again.body.id).toBe(leave.id);
    expect(await last(w.people.teacherA.phone!)).toMatchObject({ title: "Leave application: Aarav Gupta (6 A)", data: { requestId: leave.id } });
    expect((await last(w.people.teacherA.phone!))!.body).toMatch(/: Fever since last night$/);
  });

  it("can't overlap another application for the same days", async () => {
    const r = await raise({ studentId: students["Aarav Gupta"], kind: "leave", from: addDays(today(), 1), to: addDays(today(), 3), details: "Wedding" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("LEAVE_OVERLAPS");
  });

  it("is seen by its class teacher and the office, not by another section's teacher or a subject teacher", async () => {
    const mine = await api.get("/api/v2/requests").set(auth(teacher));
    expect(mine.body.items.map((i: { id: string }) => i.id)).toEqual([leave.id]);
    expect(mine.body.counts).toEqual({ open: 1, overdue: 0 });
    expect(mine.body.items[0].can).toMatchObject({ review: true, approve: true, reject: true, resolve: false });
    expect((await api.get("/api/v2/requests").set(auth(teacherB))).body.items).toEqual([]);
    expect((await api.get(`/api/v2/requests/${leave.id}`).set(auth(teacherB))).status).toBe(404);
    expect((await act(leave.id, { action: "approve" }, teacherB)).status).toBe(404);
    // Riya is in 6 B, where Teacher A only teaches maths: her question goes to 6 B's class teacher
    const q = await raise({ studentId: students["Riya Gupta"], kind: "query", details: "Is the picnic on Friday?" });
    expect(q.body).toMatchObject({ routedTo: "class_teacher", handler: "Teacher Six B" });
    expect((await api.get(`/api/v2/requests/${q.body.id}`).set(auth(teacher))).status).toBe(404);
    const office = await api.get("/api/v2/requests").set(auth(clerk));
    expect(office.body.items.map((i: { id: string }) => i.id)).toEqual([leave.id, q.body.id]);
  });

  it("has a thread: the teacher's reply puts it in review, and each side hears of the other's", async () => {
    const r = await api.post(`/api/v2/requests/${leave.id}/comments`).set(auth(teacher)).send({ body: "Get well soon. Is a doctor's note coming?" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.status).toBe("in_review");
    expect(await last(w.people.parent.phone!)).toMatchObject({
      title: "Teacher A replied about Aarav's leave application",
      body: "Get well soon. Is a doctor's note coming?",
    });
    const p = await api.post(`/api/v2/my/requests/${leave.id}/comments`).set(auth(parent)).send({ body: "Yes, on Monday." });
    expect(p.status).toBe(201);
    expect(await last(w.people.teacherA.phone!)).toMatchObject({ title: "Parent of two wrote about Aarav's leave application", body: "Yes, on Monday." });
    const seen = await api.get(`/api/v2/my/requests/${leave.id}`).set(auth(parent));
    expect(seen.body.thread.map((t: { who: string; status: string | null; body: string | null }) => [t.who, t.status, t.body])).toEqual([
      ["Parent of two", "submitted", null],
      ["Teacher A", "in_review", "Get well soon. Is a doctor's note coming?"],
      ["Parent of two", null, "Yes, on Monday."],
    ]);
    // a leave isn't "resolved": it is approved or not
    expect((await act(leave.id, { action: "resolve" })).status).toBe(422);
  });

  it("approved, turns today's absence into Leave, starts tomorrow's register at Leave, and tells the parent", async () => {
    const r = await act(leave.id, { action: "approve", note: "Take care." });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "approved", decidedBy: "Teacher A", can: { approve: false, comment: false } });
    const day = await w.db.school(w.A.id, (tx) =>
      tx.attendanceDay.findFirst({
        where: { schoolId: w.A.id, sectionId: sections["6 A"] },
        include: { records: { where: { studentId: students["Aarav Gupta"] } } },
      }),
    );
    expect(day).toMatchObject({ absent: 0, leave: 1 });
    expect(day!.records[0]).toMatchObject({ status: "leave", note: "Fever since last night" });
    const tomorrow = await api.get(`/api/v2/attendance/sections/${sections["6 A"]}/${addDays(today(), 1)}`).set(auth(admin));
    const pupils = tomorrow.body.students as { name: string; onLeave: unknown; status: unknown }[];
    expect(pupils.find((p) => p.name === "Aarav Gupta")).toMatchObject({ status: null, onLeave: { reason: "Fever since last night" } });
    expect(pupils.find((p) => p.name === "Ishaan Rao")!.onLeave).toBeNull();
    const msg = await last(w.people.parent.phone!);
    expect(msg!.title).toBe("Leave approved for Aarav");
    expect(msg!.body).toMatch(/ to .+ \(2 school days\)\. Take care\.$/);
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "request.approve" } }));
    expect(log).toMatchObject({
      subject: "Leave application for Aarav Gupta (6 A)",
      // the teacher's reply had put it in review
      before: { status: "In review" },
      after: { status: "Approved", note: "Take care." },
    });
    expect((log!.after as Record<string, unknown>).absentToLeave).toBeTruthy();
  });

  it("once decided, is closed to further changes", async () => {
    expect((await act(leave.id, { action: "reject", note: "Changed my mind" })).body.error.code).toBe("REQUEST_CLOSED");
    expect((await api.post(`/api/v2/my/requests/${leave.id}/withdraw`).set(auth(parent))).status).toBe(409);
    expect((await api.post(`/api/v2/my/requests/${leave.id}/comments`).set(auth(parent)).send({ body: "Thanks" })).status).toBe(409);
  });

  it("in a section with no class teacher goes to the office", async () => {
    const r = await raise({
      studentId: students["Kabir Gupta"],
      kind: "leave",
      from: addDays(today(), 3),
      to: addDays(today(), 3),
      details: "Family function",
    });
    expect(r.body).toMatchObject({ routedTo: "office", handler: "The office", days: 1 });
    expect((await api.get(`/api/v2/requests/${r.body.id}`).set(auth(teacher))).status).toBe(404);
    expect((await last(phones.clerk))!.title).toBe("Leave application: Kabir Gupta (6 C)");
  });
});

describe("meetings and questions", () => {
  it("a meeting needs a time to approve, and the parent is told when to come", async () => {
    const r = await raise({ studentId: students["Aarav Gupta"], kind: "meeting", details: "About his maths marks; any morning" });
    expect(r.body.handler).toBe("Teacher A");
    expect((await act(r.body.id, { action: "approve" })).status).toBe(422);
    const at = `${addDays(today(), 2)}T10:30:00+05:30`;
    const ok = await act(r.body.id, { action: "approve", meetingAt: at });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.meetingAt).toBe(new Date(at).toISOString());
    expect((await last(w.people.parent.phone!))!.title).toMatch(/^Meeting with Teacher A: .+10:30 am$/);
  });

  it("a question is answered (resolved), and a refusal needs a reason", async () => {
    const list = await api.get("/api/v2/requests").set(auth(teacherB));
    const q = list.body.items.find((i: { kind: string }) => i.kind === "query");
    expect((await act(q.id, { action: "reject", note: "" }, teacherB)).status).toBe(422);
    expect((await act(q.id, { action: "approve" }, teacherB)).status).toBe(422);
    const r = await act(q.id, { action: "resolve", note: "Yes, Friday at 9." }, teacherB);
    expect(r.body.status).toBe("resolved");
    expect(await last(w.people.parent.phone!)).toMatchObject({ title: "Riya's question is answered", body: "Yes, Friday at 9." });
  });

  it("can be withdrawn by the parent who raised it while it is open; the teacher hears", async () => {
    const r = await raise({ studentId: students["Riya Gupta"], kind: "meeting", details: "Next week" });
    const w2 = await api.post(`/api/v2/my/requests/${r.body.id}/withdraw`).set(auth(parent));
    expect(w2.status, JSON.stringify(w2.body)).toBe(200);
    expect(w2.body.status).toBe("withdrawn");
    expect((await last(phones.teacherB))!.title).toBe("Parent of two withdrew Riya's meeting request");
  });
});

describe("certificates and corrections go to the office", () => {
  it("a certificate request reaches the office, not the class teacher, and is resolved when ready", async () => {
    const r = await raise({ studentId: students["Aarav Gupta"], kind: "certificate", certificate: "bonafide", details: "Passport application" });
    expect(r.body).toMatchObject({ routedTo: "office", handler: "The office", certificate: "bonafide" });
    expect((await api.get(`/api/v2/requests/${r.body.id}`).set(auth(teacher))).status).toBe(404);
    for (const p of [phones.clerk, phones.principal, w.people.adminA.phone!]) {
      expect(await last(p)).toMatchObject({ title: "Certificate: Aarav Gupta (6 A)", body: "Bonafide certificate: Passport application" });
    }
    const done = await act(r.body.id, { action: "resolve" }, clerk);
    expect(done.body.status).toBe("resolved");
    expect(await last(w.people.parent.phone!)).toMatchObject({ title: "Aarav's certificate request is done", body: "The certificate is ready at the office." });
  });

  it("issued from the request, the certificate resolves it and the parent downloads it in the app", async () => {
    const r = await raise({ studentId: students["Aarav Gupta"], kind: "certificate", certificate: "bonafide", details: "Bank account" });
    const issue = (studentId: string) =>
      api.post("/api/v2/certificates").set(auth(clerk)).send({ kind: "bonafide", studentId, purpose: "Bank account", requestId: r.body.id });
    // only for the child on the request
    const wrong = await issue(students["Kabir Gupta"]!);
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.message).toMatch(/another student/);
    const issued = await issue(students["Aarav Gupta"]!);
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    const { id, number } = issued.body as { id: string; number: string };

    // resolved with it; the parent is told and sees it on the request
    const mine = await api.get(`/api/v2/my/requests/${r.body.id}`).set(auth(parent));
    expect(mine.body).toMatchObject({ status: "resolved", decidedBy: "Office Clerk", issued: { id, number, kind: "bonafide", state: "making" } });
    expect(mine.body.thread.at(-1)).toMatchObject({
      status: "resolved",
      body: `Bonafide certificate ${number} is ready. Download it from this request in the app.`,
    });
    expect(await last(w.people.parent.phone!)).toMatchObject({ title: "Aarav's bonafide certificate is ready" });

    // the PDF once it is made, for this family only
    const early = await api.get(`/api/v2/my/requests/${r.body.id}/certificate`).set(auth(parent));
    expect(early.body.error.code).toBe("CERTIFICATE_NOT_READY");
    await app.get(CertificatesService).render(w.A.id, id);
    const link = await api.get(`/api/v2/my/requests/${r.body.id}/certificate`).set(auth(parent));
    expect(link.status).toBe(200);
    expect(link.body.url).toMatch(/^https?:/);
    expect((await api.get(`/api/v2/my/requests/${r.body.id}/certificate`).set(auth(otherParent))).status).toBe(404);
    expect((await api.get(`/api/v2/my/requests/${r.body.id}/certificate`).set(auth(clerk))).status).toBe(404);
    expect((await api.get(`/api/v2/requests/${r.body.id}`).set(auth(clerk))).body.issued).toMatchObject({ number, state: "ready" });

    // once: another certificate can't resolve it again
    const again = await issue(students["Aarav Gupta"]!);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("REQUEST_CLOSED");

    // cancelled by the school: the parent sees that, and gets no link
    expect((await api.post(`/api/v2/certificates/${id}/cancel`).set(auth(clerk)).send({ reason: "Issued for the wrong purpose" })).status).toBe(201);
    expect((await api.get(`/api/v2/my/requests/${r.body.id}`).set(auth(parent))).body.issued.state).toBe("cancelled");
    expect((await api.get(`/api/v2/my/requests/${r.body.id}/certificate`).set(auth(parent))).body.error.code).toBe("CERTIFICATE_CANCELLED");

    // a certificate can't resolve a request that isn't for a certificate
    const q = await raise({ studentId: students["Aarav Gupta"], kind: "query", details: "When is the PTM?" });
    expect(
      (
        await api
          .post("/api/v2/certificates")
          .set(auth(clerk))
          .send({ kind: "bonafide", studentId: students["Aarav Gupta"], purpose: "Bank", requestId: q.body.id })
      ).status,
    ).toBe(404);
  });

  it("a correction is checked, approved only by someone who may edit students, and changes the profile", async () => {
    const bad = await raise({ studentId: students["Aarav Gupta"], kind: "profile", field: "dateOfBirth", value: "12/03/2014" });
    expect(bad.status).toBe(422);
    const r = await raise({
      studentId: students["Aarav Gupta"],
      kind: "profile",
      field: "dateOfBirth",
      value: "2014-03-12",
      details: "As on his birth certificate",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // the principal acts on every request but doesn't edit students
    const seen = await api.get(`/api/v2/requests/${r.body.id}`).set(auth(principal));
    expect(seen.body).toMatchObject({ current: null, value: "2014-03-12", can: { approve: false, reject: true } });
    expect((await act(r.body.id, { action: "approve" }, principal)).status).toBe(403);
    // the office corrects the parent's slip while approving
    const ok = await act(r.body.id, { action: "approve", value: "2014-03-13" }, clerk);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ status: "approved", value: "2014-03-13" });
    const s = await w.db.school(w.A.id, (tx) => tx.student.findFirst({ where: { id: students["Aarav Gupta"] }, select: { dateOfBirth: true } }));
    expect(s!.dateOfBirth!.toISOString().slice(0, 10)).toBe("2014-03-13");
    expect(await last(w.people.parent.phone!)).toMatchObject({ title: "Aarav's date of birth is corrected", body: "It now reads: 13 Mar 2014." });
    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "student.update", entityId: students["Aarav Gupta"] } }),
    );
    expect(log).toMatchObject({ before: { dateOfBirth: null }, after: { dateOfBirth: "2014-03-13", via: "Parent's correction request" } });
  });
});

describe("the requests list as Excel", () => {
  it("has the same requests as the list, one row each, for whoever handles them", async () => {
    const listed = (await api.get("/api/v2/requests?status=all&limit=200").set(auth(admin))).body.items as { kind: string; student: { name: string } }[];
    const x = await sheet("/api/v2/requests/export?status=all", admin);
    expect(x.status).toBe(200);
    expect(x.name).toContain("Parent requests.xlsx");
    expect(x.rows[0]!.slice(0, 7)).toEqual(["Raised", "Request", "Student", "Admission no.", "Section", "Raised by", "Details"]);
    const body = x.rows.slice(1, 1 + listed.length);
    expect(body.map((r) => r[2])).toEqual(listed.map((r) => r.student.name));
    expect(x.rows.at(-1)![0]).toBe(`${listed.length} requests: open and closed.`);
    // a leave row carries its days and its outcome
    const leaveRow = body.find((r) => r[1] === "Leave application" && r[11] === "Approved")!;
    expect(leaveRow[7]).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(Number(leaveRow[9])).toBeGreaterThan(0);
    expect(leaveRow[13]).not.toBe("");

    // filters as the list's; a teacher sees only what reaches them
    const open = await sheet("/api/v2/requests/export?kind=certificate&status=all", admin);
    expect(open.rows.slice(1, -1).every((r) => r[1] === "Certificate")).toBe(true);
    expect(open.rows.length).toBeGreaterThan(2);
    const mine = (await api.get("/api/v2/requests?status=all&limit=200").set(auth(teacher))).body.items as unknown[];
    const t = await sheet("/api/v2/requests/export?status=all", teacher);
    // header, the requests, the note (the blank row above it isn't read back)
    expect(t.rows.length - 2).toBe(mine.length);
    expect((await sheet("/api/v2/requests/export", parent)).status).toBe(403);
  });
});

describe("the school's settings", () => {
  it("whoever manages settings chooses the kinds and the reminder; families see only those kinds", async () => {
    expect((await api.get("/api/v2/requests/settings").set(auth(teacher))).body).toEqual({
      kinds: ["leave", "meeting", "query", "certificate", "profile"],
      remindAfterHours: 48,
    });
    expect(
      (
        await api
          .put("/api/v2/requests/settings")
          .set(auth(teacher))
          .send({ kinds: ["leave"], remindAfterHours: null })
      ).status,
    ).toBe(403);
    expect((await api.put("/api/v2/requests/settings").set(auth(admin)).send({ kinds: [], remindAfterHours: null })).status).toBe(422);
    const r = await api
      .put("/api/v2/requests/settings")
      .set(auth(admin))
      .send({ kinds: ["query", "leave"], remindAfterHours: 24 });
    expect(r.body).toEqual({ kinds: ["leave", "query"], remindAfterHours: 24 });
    expect((await api.get(`/api/v2/my/requests?studentId=${students["Aarav Gupta"]}`).set(auth(parent))).body.kinds).toEqual(["leave", "query"]);
    const no = await raise({ studentId: students["Aarav Gupta"], kind: "certificate", certificate: "character", details: "Admission elsewhere" });
    expect(no.status).toBe(422);
    expect(no.body.error.message).toMatch(/doesn't take certificate requests/);
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "requests.settings" } }));
    expect(log).toMatchObject({ before: { remindAfterHours: 48 }, after: { kinds: "Leave application, General query", remindAfterHours: 24 } });
  });

  it("a request left waiting past the limit reminds whoever handles it, once", async () => {
    const open = await api.get("/api/v2/requests").set(auth(admin));
    const kabir = open.body.items.find((i: { student: { name: string } }) => i.student.name === "Kabir Gupta");
    expect(kabir.overdue).toBe(false);
    const later = new Date(Date.now() + 26 * 3600_000);
    expect(await svc.remindSchool(w.A.id, later)).toBeGreaterThan(0);
    expect((await last(phones.clerk))!.title).toMatch(/^Waiting (25|26) hours: leave application for Kabir Gupta \(6 C\)$/);
    expect(await svc.remindSchool(w.A.id, later)).toBe(0);
  });

  it("needs the module in the school's plan", async () => {
    const b = (await signIn(app, w.people.adminB.email!)).accessToken;
    expect((await api.get("/api/v2/requests").set(auth(b))).status).toBe(403);
  });
});
