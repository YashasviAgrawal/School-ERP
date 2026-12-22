import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { todayIn } from "@erp/contracts";
import { createDb } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/people/leavers";
import { LeaversService } from "../src/people/leavers.service";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { client, signIn, world, type World } from "./world";

// Leavers (the design's edge case): "The guardian link is closed. The parent
// keeps read-only access to past sessions for a period the school sets, and
// sees no new data." The school picks the period; within it a child who left
// is still in the family's app for past records only; after it, a parent with
// no other child here loses their sign-in. Families can also look back at
// earlier years.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
const sections: Record<string, string> = {};
const kids: Record<string, string> = {};
const phones: Record<string, string> = {};
const made: string[] = [];
let n = 0;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const daysAgo = (d: number) => addDays(today(), -d);
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { start: `${y}-04-01`, last: `${y - 1}-${String(y).slice(2)}`, lastStart: `${y - 1}-04-01`, lastEnd: `${y}-03-31` };
};
const fresh = () => {
  const p = `74${String((Date.now() + n++) % 100_000_000).padStart(8, "0")}`;
  made.push(`+91${p}`);
  return p;
};

/** A parent signs in to the app with an SMS code. */
const appSignIn = async (phone: string) => {
  const full = `+91${phone}`;
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${full}`, `erp:auth:otp:hour:${full}`);
  await api.post("/api/v2/auth/otp/request").send({ phone: full });
  const code = /(\d{6})/.exec(sms.lastTo(full)!.text)![1];
  const res = await api.post("/api/v2/auth/otp/verify").send({ phone: full, code, client: "app", school: w.A.code });
  expect(res.body.status, JSON.stringify(res.body)).toBe("signed_in");
  return res.body.tokens as { accessToken: string; refreshToken: string };
};
const membership = (name: string) =>
  w.db.school(w.A.id, async (tx) => {
    const u = await tx.user.findFirstOrThrow({ where: { phone: `+91${phones[name]}` } });
    return tx.membership.findFirst({ where: { schoolId: w.A.id, userId: u.id, role: { key: "parent" } } });
  });
const leave = (child: string, leftOn: string, reason = "Family moved") =>
  api.put(`/api/v2/students/${kids[child]}/status`).set(auth(admin)).send({ status: "left", leftOn, reason });
const setLeftOn = (child: string, leftOn: string) =>
  w.db.school(w.A.id, (tx) => tx.student.update({ where: { id: kids[child] }, data: { leftOn: new Date(`${leftOn}T00:00:00Z`) } }));
const settings = (days: number) => api.put("/api/v2/parents/leavers").set(auth(admin)).send({ days });

type Child = {
  id: string;
  name: string;
  classLabel: string | null;
  left: { on: string; until: string } | null;
  years: { name: string; classLabel: string; current: boolean }[];
};

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 5", "Class 6"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  for (const k of s.body.classes) for (const sec of k.sections) sections[`${k.name.replace("Class ", "")} ${sec.name}`] = sec.id;
  const admit = async (name: string, section: string, parent: string, relation = "mother") => {
    phones[parent] ??= fresh();
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId: sections[section], admissionDate: year().start, guardians: [{ name: parent, phone: phones[parent], relation }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    kids[name.split(" ")[0]!] = r.body.id;
  };
  await admit("Meera Iyer", "6 A", "Lata Iyer");
  await admit("Kiran Das", "6 A", "Vikram Das", "father");
  await admit("Tara Das", "5 A", "Vikram Das", "father");
  await admit("Ravi Sen", "6 A", "Amit Sen", "father");
});

afterAll(async () => {
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await db.disconnect();
  await app?.close();
});

describe("leavers' parents", () => {
  it("the school chooses how long they keep access: 90 days unless it says otherwise", async () => {
    expect((await api.get("/api/v2/parents/leavers").set(auth(admin))).body).toEqual({ days: 90, inWindow: 0 });
    // a teacher can see it (they see parents) but not change it
    expect((await api.get("/api/v2/parents/leavers").set(auth(teacher))).status).toBe(200);
    expect((await api.put("/api/v2/parents/leavers").set(auth(teacher)).send({ days: 30 })).status).toBe(403);
    const odd = await settings(45);
    expect(odd.status).toBe(422);
    expect(odd.body.error.message).toBe("days: Pick how long parents keep access.");
    expect((await settings(180)).body).toEqual({ days: 180, inWindow: 0 });
    const log = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findFirstOrThrow({ where: { schoolId: w.A.id, action: "guardian.leavers" }, orderBy: { createdAt: "desc" } }),
    );
    expect([log.before, log.after]).toEqual([{ days: 90 }, { days: 180 }]);
    expect((await settings(90)).body.days).toBe(90);
  });

  it("a child who leaves stays in the family's app, for past records only", async () => {
    const left = await leave("Meera", daysAgo(5), "Moved to Chennai");
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    expect(left.body.parentsSeeUntil).toBe(addDays(daysAgo(5), 90));
    expect((await membership("Lata Iyer"))?.status).toBe("active");
    expect((await api.get("/api/v2/parents/leavers").set(auth(admin))).body.inWindow).toBe(1);

    // the parent can still sign in, and sees Meera as a leaver
    const lata = (await appSignIn(phones["Lata Iyer"]!)).accessToken;
    const children = (await api.get("/api/v2/my/children").set(auth(lata))).body as Child[];
    expect(children.map((c) => [c.name, c.classLabel, c.left])).toEqual([["Meera Iyer", "6 A", { on: daysAgo(5), until: addDays(daysAgo(5), 90) }]]);
    expect(children[0]!.years.map((y) => [y.classLabel, y.current])).toEqual([["6 A", true]]);

    // past records: attendance, exams and tests with marks out, fees (paid at the office now)
    const att = await api.get("/api/v2/my/attendance").set(auth(lata));
    expect(att.status, JSON.stringify(att.body)).toBe(200);
    expect(att.body).toMatchObject({ student: { name: "Meera Iyer", section: "6 A" }, leftOn: daysAgo(5), session: { current: true } });
    const exams = await api.get("/api/v2/my/exams").set(auth(lata));
    expect(exams.body).toMatchObject({ leftOn: daysAgo(5), exams: [], tests: [] });
    const fees = await api.get("/api/v2/my/fees").set(auth(lata));
    expect(fees.status, JSON.stringify(fees.body)).toBe(200);
    expect(fees.body).toMatchObject({ leftOn: daysAgo(5), online: { enabled: false } });

    // nothing new: the timetable, homework, the calendar, requests
    for (const path of [
      "/api/v2/my/timetable",
      "/api/v2/my/homework",
      `/api/v2/my/calendar?from=${today()}&to=${addDays(today(), 30)}`,
      "/api/v2/my/requests",
    ]) {
      const res = await api.get(path).set(auth(lata));
      expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(409);
      expect(res.body.error).toMatchObject({ code: "STUDENT_LEFT", message: "Meera Iyer has left the school. The app shows their past records only." });
    }
    const ask = await api.post("/api/v2/my/requests").set(auth(lata)).send({ studentId: kids.Meera, kind: "query", details: "Can we have the TC?" });
    expect(ask.status).toBe(409);
  });

  it("studying children come first, and a leaver's brother keeps the app as before", async () => {
    expect((await leave("Tara", daysAgo(2))).status).toBe(200);
    const vikram = (await appSignIn(phones["Vikram Das"]!)).accessToken;
    const children = (await api.get("/api/v2/my/children").set(auth(vikram))).body as Child[];
    expect(children.map((c) => [c.name, !!c.left])).toEqual([
      ["Kiran Das", false],
      ["Tara Das", true],
    ]);
    // the first child (Kiran) when none is named
    expect((await api.get("/api/v2/my/timetable").set(auth(vikram))).status).toBe(200);
    expect((await api.get(`/api/v2/my/timetable?studentId=${kids.Tara}`).set(auth(vikram))).status).toBe(409);
    expect((await api.get(`/api/v2/my/attendance?studentId=${kids.Tara}`).set(auth(vikram))).body.student.section).toBe("5 A");
  });

  it("when the window passes, the hourly check signs out a parent with no other child here", async () => {
    const lata = await appSignIn(phones["Lata Iyer"]!);
    await setLeftOn("Meera", daysAgo(91));
    await setLeftOn("Tara", daysAgo(91));
    await app.get(LeaversService).sweep();
    expect((await membership("Lata Iyer"))?.status).toBe("suspended");
    expect((await api.get("/api/v2/my/children").set(auth(lata.accessToken))).status).toBe(401);
    expect((await api.post("/api/v2/auth/refresh").send({ refreshToken: lata.refreshToken })).status).toBe(401);
    // Kiran still studies: his father keeps the app, without Tara
    expect((await membership("Vikram Das"))?.status).toBe("active");
    const vikram = (await appSignIn(phones["Vikram Das"]!)).accessToken;
    expect(((await api.get("/api/v2/my/children").set(auth(vikram))).body as Child[]).map((c) => c.name)).toEqual(["Kiran Das"]);
    expect((await api.get(`/api/v2/my/attendance?studentId=${kids.Tara}`).set(auth(vikram))).status).toBe(404);
    expect((await api.get(`/api/v2/students/${kids.Meera}`).set(auth(admin))).body.parentsSeeUntil).toBeNull();

    // a longer window opens it again at once
    expect((await settings(180)).body).toEqual({ days: 180, inWindow: 2 });
    expect((await membership("Lata Iyer"))?.status).toBe("active");
    const again = (await appSignIn(phones["Lata Iyer"]!)).accessToken;
    expect(((await api.get("/api/v2/my/children").set(auth(again))).body as Child[])[0]!.left).toEqual({ on: daysAgo(91), until: addDays(daysAgo(91), 180) });
  });

  it("with no window, leaving ends access at once", async () => {
    expect((await settings(0)).body).toEqual({ days: 0, inWindow: 0 });
    expect((await membership("Lata Iyer"))?.status).toBe("suspended");
    expect((await membership("Amit Sen"))?.status).toBe("active");
    const left = await leave("Ravi", today());
    expect(left.body.parentsSeeUntil).toBeNull();
    expect((await membership("Amit Sen"))?.status).toBe("suspended");
    expect((await settings(90)).body.days).toBe(90);
  });

  it("families look back at a year the child was here before", async () => {
    const y = year();
    const past = await w.db.school(w.A.id, async (tx) => {
      const session = await tx.academicSession.create({
        data: { schoolId: w.A.id, name: y.last, startsOn: new Date(`${y.lastStart}T00:00:00Z`), endsOn: new Date(`${y.lastEnd}T00:00:00Z`), status: "closed" },
      });
      const k = await tx.schoolClass.create({ data: { schoolId: w.A.id, sessionId: session.id, name: "Class 5" } });
      const sec = await tx.section.create({ data: { schoolId: w.A.id, classId: k.id, name: "A" } });
      await tx.enrolment.create({
        data: { schoolId: w.A.id, studentId: kids.Kiran!, sessionId: session.id, sectionId: sec.id, rollNo: 3, status: "promoted" },
      });
      const date = new Date(`${y.lastEnd.slice(0, 7)}-10T00:00:00Z`);
      const day = await tx.attendanceDay.create({ data: { schoolId: w.A.id, sectionId: sec.id, date, present: 0, absent: 1 } });
      await tx.attendanceRecord.create({
        data: { schoolId: w.A.id, dayId: day.id, sectionId: sec.id, studentId: kids.Kiran!, date, status: "absent", note: "Fever" },
      });
      return session;
    });
    const vikram = (await appSignIn(phones["Vikram Das"]!)).accessToken;
    const kiran = ((await api.get("/api/v2/my/children").set(auth(vikram))).body as Child[]).find((c) => c.name === "Kiran Das")!;
    expect(kiran.years.map((x) => [x.name, x.classLabel, x.current])).toEqual([
      [expect.any(String), "6 A", true],
      [y.last, "5 A", false],
    ]);
    const then = await api.get(`/api/v2/my/attendance?studentId=${kids.Kiran}&year=${past.id}`).set(auth(vikram));
    expect(then.status, JSON.stringify(then.body)).toBe(200);
    expect(then.body).toMatchObject({ session: { id: past.id, name: y.last, current: false }, student: { section: "5 A" }, month: y.lastEnd.slice(0, 7) });
    expect(then.body.days.find((d: { date: string }) => d.date === `${y.lastEnd.slice(0, 7)}-10`)).toMatchObject({ status: "absent", note: "Fever" });
    // a year the child wasn't here, or one that isn't a year at all
    expect((await api.get(`/api/v2/my/attendance?studentId=${kids.Kiran}&year=${w.A.id}`).set(auth(vikram))).status).toBe(404);
    expect((await api.get(`/api/v2/my/exams?studentId=${kids.Kiran}&year=${past.id}`).set(auth(vikram))).body).toMatchObject({
      session: { name: y.last, current: false },
      student: { section: "5 A" },
    });
    const fees = await api.get(`/api/v2/my/fees?studentId=${kids.Kiran}&year=${past.id}`).set(auth(vikram));
    expect(fees.body.session).toMatchObject({ id: past.id });
    expect(fees.body.online.enabled).toBe(false);
  });
});
