import type { INestApplication } from "@nestjs/common";
import ExcelJS from "exceljs";
import type { Redis } from "ioredis";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * "Excel import and export on every list": the certificate register, notices
 * (with how many read and acknowledged), the diary and the academic calendar
 * download as Excel, with the list's filters, for whoever may see the list,
 * and every download is written to the audit log.
 */
let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let parent: string;
let classId: string;
const sections: Record<string, string> = {};
const subjects: Record<string, string> = {};
const students: Record<string, string> = {};
const stamp = String(Date.now() % 100_000_000).padStart(8, "0");
const otherParent = `+9175${stamp}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31`, name: `${y}-${String(y + 1).slice(2)}` };
};

/** An Excel download, read back: every row as text, and the file's name. */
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
  if (r.status !== 200) return { status: r.status, rows: [] as string[][], name: "", body: [] as string[][], note: "" };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body as never);
  const ws = wb.worksheets[0]!;
  const rows: string[][] = [];
  // a row with blank cells comes back as a sparse array: fill the gaps
  ws.eachRow((row) => rows.push(Array.from((row.values as unknown[]).slice(1), (v) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)))));
  // the header, the rows, then a note under a blank row (the blank row isn't read back)
  return { status: r.status, rows, name: String(r.headers["content-disposition"] ?? ""), body: rows.slice(1, -1), note: rows.at(-1)![0]! };
};

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B"], subjects: ["English", "Mathematics"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const x of k.sections) sections[`6 ${x.name}`] = x.id;
  for (const x of s.body.subjects) subjects[x.name] = x.id;
  classId = s.body.classes[0].id;
  const bells = await api
    .post("/api/v2/timetable/bells")
    .set(auth(admin))
    .send({ name: "Everyone", days: [1, 2, 3, 4, 5, 6, 7], rows: [{ kind: "period", starts: "08:00", ends: "08:40" }], classIds: [classId] });
  expect(bells.status, JSON.stringify(bells.body)).toBe(201);
  // Teacher A: class teacher of 6 A
  expect((await api.put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id })).status).toBe(
    200,
  );
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;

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
  await admit("Aarav Gupta", "6 A", "Aarav's father", w.people.parent.phone!);
  await admit("Riya Sen", "6 B", "Riya's father", otherParent);

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const phone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});
afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: otherParent } }));
  await w?.cleanup();
  await app?.close();
});

describe("the certificate register as Excel", () => {
  it("lists every certificate with its number and state, with the list's filters, for whoever issues them", async () => {
    const issue = (kind: string, studentId: string, purpose: string, more: object = {}) =>
      api
        .post("/api/v2/certificates")
        .set(auth(admin))
        .send({ kind, studentId, purpose, ...more });
    const bona = await issue("bonafide", students["Aarav Gupta"]!, "Passport application");
    expect(bona.status, JSON.stringify(bona.body)).toBe(201);
    const char = await issue("character", students["Riya Sen"]!, "Scholarship", { conduct: "Good" });
    expect(char.status, JSON.stringify(char.body)).toBe(201);
    expect((await api.post(`/api/v2/certificates/${char.body.id}/cancel`).set(auth(admin)).send({ reason: "Issued by mistake" })).status).toBe(201);

    const x = await sheet("/api/v2/certificates/export", admin);
    expect(x.status).toBe(200);
    expect(x.name).toContain("Certificates.xlsx");
    expect(x.rows[0]).toEqual([
      "Issued",
      "Number",
      "Certificate",
      "Student",
      "Admission no.",
      "Class",
      "For",
      "Issued by",
      "Status",
      "Cancelled",
      "Why cancelled",
    ]);
    // newest first
    expect(x.body.map((r) => r[3])).toEqual(["Riya Sen", "Aarav Gupta"]);
    expect(x.body[0]!.slice(1, 4)).toEqual([char.body.number, "Character certificate", "Riya Sen"]);
    expect(x.body[0]![8]).toBe("Cancelled");
    expect(x.body[0]![10]).toBe("Issued by mistake");
    expect(x.body[1]![6]).toBe("Passport application");
    expect(x.body[1]![8]).not.toBe("Cancelled");
    expect(x.note).toBe("2 certificates.");

    const bonafide = await sheet("/api/v2/certificates/export?kind=bonafide", admin);
    expect(bonafide.body.map((r) => r[1])).toEqual([bona.body.number]);
    expect(bonafide.note).toBe("1 certificate, bonafide certificates only.");
    const found = await sheet("/api/v2/certificates/export?q=riya", admin);
    expect(found.body.map((r) => r[3])).toEqual(["Riya Sen"]);
    expect(found.note).toBe('1 certificate, matching "riya".');

    expect((await sheet("/api/v2/certificates/export", teacher)).status).toBe(403);
    expect((await sheet("/api/v2/certificates/export", parent)).status).toBe(403);
  });
});

describe("notices as Excel", () => {
  it("has each notice with whom it went to and how many read and acknowledged it; the sender's own for a teacher", async () => {
    const write = (body: object, token = admin) => api.post("/api/v2/notices").set(auth(token)).send(body);
    const sent = await write({
      title: "Annual Day on Saturday",
      body: "Children come in uniform.",
      tag: "event",
      needsAck: true,
      audience: { to: ["parents"], classIds: [classId] },
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect((await api.post(`/api/v2/notices/${sent.body.id}/send`).set(auth(admin)).send({})).status).toBe(200);
    const draft = await write({ title: "Winter timings", body: "School starts at 8:30 from Monday.", audience: { to: ["parents"] } });
    expect(draft.status).toBe(201);
    // a parent reads and acknowledges the sent one
    expect((await api.post(`/api/v2/my/notices/${sent.body.id}/acknowledge`).set(auth(parent)).send({})).status).toBeLessThan(300);

    const x = await sheet("/api/v2/notices/export", admin);
    expect(x.status).toBe(200);
    expect(x.name).toContain("Notices.xlsx");
    expect(x.rows[0]).toEqual([
      "Title",
      "Kind",
      "Status",
      "Sent to",
      "Sent or due",
      "Urgent",
      "Asks to acknowledge",
      "People",
      "Read",
      "Read %",
      "Acknowledged",
      "Acknowledged %",
      "Attachments",
      "Written by",
    ]);
    expect(x.body.map((r) => r[0])).toEqual(["Winter timings", "Annual Day on Saturday"]);
    const [w0, a] = x.body as [string[], string[]];
    expect(w0.slice(1, 4)).toEqual(["General", "Draft", "Parents of the whole school"]);
    expect(w0.slice(7, 12)).toEqual(["", "", "", "", ""]);
    expect(a.slice(1, 4)).toEqual(["Event", "Sent", "Parents of Class 6"]);
    expect(a[6]).toBe("Yes");
    // two families in Class 6; one read and acknowledged
    expect(a.slice(7, 12)).toEqual(["2", "1", "50", "1", "50"]);
    expect(a[13]).toBe(w.people.adminA.name);
    expect(x.note).toMatch(/^2 notices\. People: everyone it was sent to/);

    const drafts = await sheet("/api/v2/notices/export?status=draft", admin);
    expect(drafts.body.map((r) => r[0])).toEqual(["Winter timings"]);
    expect(drafts.note).toMatch(/^1 notice, draft\./);
    // a teacher sends to their own sections: only what they wrote
    const own = await write(
      { title: "6 A: bring your atlas", body: "For Geography on Friday.", audience: { to: ["parents"], sectionIds: [sections["6 A"]] } },
      teacher,
    );
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    expect((await sheet("/api/v2/notices/export", teacher)).body.map((r) => r[0])).toEqual(["6 A: bring your atlas"]);
    expect((await sheet("/api/v2/notices/export", parent)).status).toBe(403);
  });
});

describe("the diary as Excel", () => {
  it("has each post with its kind, section, subject and due day; a section's file is named for it; a teacher's has their sections", async () => {
    const post = (token: string, body: object) => api.post("/api/v2/homework").set(auth(token)).send(body);
    const hw = await post(admin, {
      sectionId: sections["6 B"],
      subjectId: subjects.Mathematics,
      title: "Exercise 4.2",
      details: "Questions 1 to 6",
      dueOn: addDays(today(), 2),
    });
    expect(hw.status, JSON.stringify(hw.body)).toBe(201);
    const note = await post(teacher, { kind: "note", sectionId: sections["6 A"], title: "Picnic forms by Friday" });
    expect(note.status, JSON.stringify(note.body)).toBe(201);

    const x = await sheet(`/api/v2/homework/export?from=${addDays(today(), -7)}`, admin);
    expect(x.status).toBe(200);
    expect(x.name).toContain("Diary.xlsx");
    expect(x.rows[0]).toEqual(["Date", "Kind", "Section", "Subject", "Title", "Details", "Due", "Posted by", "Files", "Seen by families"]);
    const byTitle = new Map(x.body.map((r) => [r[4], r]));
    expect(byTitle.get("Exercise 4.2")!.slice(1, 6)).toEqual(["Homework", "6 B", "Mathematics", "Exercise 4.2", "Questions 1 to 6"]);
    expect(byTitle.get("Exercise 4.2")![6]).toMatch(new RegExp(`^${addDays(today(), 2)}`));
    expect(byTitle.get("Picnic forms by Friday")!.slice(1, 4)).toEqual(["Note", "6 A", "Whole section"]);
    expect(byTitle.get("Picnic forms by Friday")![7]).toBe(w.people.teacherA.name);
    expect(x.note).toMatch(/^2 posts from \d+ \w{3} \d{4}\.$/);

    const one = await sheet(`/api/v2/homework/export?sectionId=${sections["6 A"]}`, admin);
    expect(one.name).toContain("Diary 6 A.xlsx");
    expect(one.body.map((r) => r[4])).toEqual(["Picnic forms by Friday"]);
    expect(one.note).toBe("1 post for 6 A.");
    // the class teacher of 6 A: 6 A only
    expect((await sheet("/api/v2/homework/export", teacher)).body.map((r) => r[4])).toEqual(["Picnic forms by Friday"]);
    expect((await sheet("/api/v2/homework/export", parent)).status).toBe(403);
  });
});

describe("the academic calendar as Excel", () => {
  it("has the whole year in date order, for the school or one class", async () => {
    const add = (body: object) => api.post("/api/v2/calendar/events").set(auth(admin)).send(body);
    const later = addDays(today(), 40) <= year().to ? addDays(today(), 40) : year().to;
    const sports = await add({
      kind: "event",
      title: "Annual sports day",
      startsOn: later,
      endsOn: later,
      startsAt: "09:00",
      endsAt: "13:00",
      place: "the sports ground",
    });
    expect(sports.status, JSON.stringify(sports.body)).toBe(201);
    const soon = addDays(today(), 3);
    const ptm = await add({
      kind: "ptm",
      title: "Parent-teacher meeting",
      startsOn: soon,
      endsOn: soon,
      startsAt: "10:00",
      audience: "classes",
      classIds: [classId],
    });
    expect(ptm.status, JSON.stringify(ptm.body)).toBe(201);

    const x = await sheet("/api/v2/calendar/export", admin);
    expect(x.status).toBe(200);
    expect(x.name).toContain(`Academic calendar ${year().name}.xlsx`);
    expect(x.rows[0]).toEqual(["From", "To", "Time", "What", "Title", "For", "Place", "Details", "Added by"]);
    const titles = x.body.map((r) => r[4]);
    expect(titles.indexOf("Parent-teacher meeting")).toBeLessThan(titles.indexOf("Annual sports day"));
    const starts = x.body.map((r) => r[0]);
    expect([...starts].sort()).toEqual(starts);
    const day = x.body.find((r) => r[4] === "Annual sports day")!;
    expect(day.slice(2, 7)).toEqual(["9:00 am to 1:00 pm", "Event", "Annual sports day", "Whole school", "the sports ground"]);
    expect(day[8]).toBe(w.people.adminA.name);
    const meeting = x.body.find((r) => r[4] === "Parent-teacher meeting")!;
    expect(meeting.slice(2, 4)).toEqual(["From 10:00 am", "Parent-teacher meeting"]);
    expect(x.note).toBe(
      `${x.body.length} entries in ${year().name} for the whole school: holidays, events, parent-teacher meetings, exam days and class tests.`,
    );
    // an entry is listed once, however the year is read
    expect(new Set(x.body.map((r) => `${r[0]}|${r[4]}`)).size).toBe(x.body.length);

    const cls = await sheet(`/api/v2/calendar/export?classId=${classId}`, admin);
    expect(cls.name).toContain(`Academic calendar ${year().name} Class 6.xlsx`);
    expect(cls.note).toContain("for Class 6:");
    expect(cls.body.map((r) => r[4])).toEqual(expect.arrayContaining(["Parent-teacher meeting", "Annual sports day"]));
    // a teacher sees the calendar too; parents read theirs in the app
    expect((await sheet("/api/v2/calendar/export", teacher)).status).toBe(200);
    expect((await sheet("/api/v2/calendar/export", parent)).status).toBe(403);
  });
});

describe("downloads in the audit log", () => {
  it("records each download: which list, the file, the rows and the filters", async () => {
    const logs = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "data.export" }, orderBy: { createdAt: "asc" }, select: { subject: true, after: true } }),
    );
    const lists = new Set(logs.map((l) => l.subject));
    for (const list of ["Certificates", "Notices", "Diary", "Academic calendar"]) expect(lists, list).toContain(list);
    const filtered = logs.find((l) => l.subject === "Certificates" && (l.after as { filters: unknown }).filters !== null)!;
    expect(filtered.after).toMatchObject({ list: "Certificates", file: "Certificates.xlsx", rows: 1 });
  });
});
