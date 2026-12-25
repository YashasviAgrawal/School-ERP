import type { INestApplication } from "@nestjs/common";
import type { AttendanceToday, DashboardView, RequestList } from "@erp/contracts";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

// docs/simple-panel.md: the principal opens the panel and sees the school's
// day in one place: attendance, fees, students, teachers, parents' requests,
// notices and what is coming up. Each block is there only for someone whose
// role opens the page behind it, and its numbers agree with that page.

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let student: string;
let adminB: string;
const sections: Record<string, string> = {};
const kids: Record<string, string> = {};

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const dashboard = async (who: string) => {
  const res = await api.get("/api/v2/dashboard").set(auth(who));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as DashboardView;
};

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  adminB = (await signIn(app, w.people.adminB.email!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: "Test@1234", client: "app" })).body.tokens
    ?.accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const cls = s.body.classes[0];
  for (const sec of cls.sections) sections[sec.name] = sec.id;
  // every day of the week is a school day here, so today always is one
  const rows = [{ kind: "period", starts: "08:00", ends: "08:40" }];
  expect(
    (
      await api
        .post("/api/v2/timetable/bells")
        .set(auth(admin))
        .send({ name: "All week", days: [1, 2, 3, 4, 5, 6, 7], rows, classIds: [cls.id] })
    ).status,
  ).toBe(201);
  expect((await api.put(`/api/v2/academics/sections/${sections.A}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id })).status).toBe(200);

  const t = today();
  const yearStart = `${Number(t.slice(5, 7)) >= 4 ? t.slice(0, 4) : Number(t.slice(0, 4)) - 1}-04-01`;
  const family = [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }];
  const admit = async (name: string, section: string, admissionDate: string) => {
    const r = await api.post("/api/v2/students").set(auth(admin)).send({ name, sectionId: sections[section], admissionDate, guardians: family });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    kids[name.split(" ")[0]!] = r.body.id;
  };
  await admit("Aarav Gupta", "A", yearStart);
  await admit("Riya Gupta", "A", yearStart);
  await admit("Kabir Singh", "A", t);
  await admit("Ishaan Rao", "B", yearStart);
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("the dashboard", () => {
  it("shows the school's day to the admin, with each figure as the page behind it has it", async () => {
    // 6 A marked: Kabir is away; 6 B not yet
    const marked = await api
      .put(`/api/v2/attendance/sections/${sections.A}/${today()}`)
      .set(auth(admin))
      .send({ marks: [{ studentId: kids.Kabir, status: "absent" }] });
    expect(marked.status, JSON.stringify(marked.body)).toBe(200);

    const d = await dashboard(admin);
    expect(d.today).toBe(today());
    expect(d.day).toEqual({ kind: "school", reason: null });

    const page = (await api.get("/api/v2/attendance/today").set(auth(admin))).body as AttendanceToday;
    expect(d.attendance).toMatchObject({ present: page.totals.present, absent: page.totals.absent, late: 0, leave: 0, sections: 2, marked: 1 });
    expect(d.attendance!.present).toBe(2);
    expect(d.attendance!.percent).toBe(66.7);
    expect(d.attendance!.waiting.map((x) => x.label)).toEqual(["6 B"]);
    // the bars end with today, the same figure
    expect(d.attendance!.week.at(-1)).toEqual({ date: today(), percent: 66.7 });
    expect(d.attendance!.week.length).toBeGreaterThan(1);

    expect(d.students).toEqual({ total: 4, newThisMonth: 1, classes: 1, sections: 2 });
    expect(d.staff).toMatchObject({ total: 2, teachers: 1, away: [] });

    const reqs = (await api.get("/api/v2/requests").set(auth(admin))).body as RequestList;
    expect(d.requests).toMatchObject({ open: reqs.counts.open, overdue: reqs.counts.overdue });
    expect(d.notices).toMatchObject({ scheduled: 0, drafts: 0, latest: [] });
    expect(Array.isArray(d.comingUp)).toBe(true);
  });

  it("adds up today's fees and the month's, leaving out cancelled receipts", async () => {
    const before = (await dashboard(admin)).fees!;
    const session = (await dashboard(admin)).session.id;
    const receipt = (n: number, amount: number, mode: "cash" | "online", status: "paid" | "cancelled" = "paid") => ({
      schoolId: w.A.id,
      sessionId: session,
      studentId: kids.Aarav!,
      number: `T/${w.tag}/${n}`,
      amount,
      mode,
      paidOn: new Date(`${today()}T00:00:00Z`),
      collectedByName: "Test",
      status,
      fileStatus: "ready",
      ...(status === "cancelled" ? { cancelledAt: new Date(), cancelledByName: "Test", cancelReason: "Entered twice" } : {}),
    });
    await w.db.school(w.A.id, (tx) =>
      tx.feeReceipt.createMany({ data: [receipt(1, 1500, "cash"), receipt(2, 700, "online"), receipt(3, 900, "cash", "cancelled")] }),
    );
    const after = (await dashboard(admin)).fees!;
    expect(after.today - before.today).toBe(2200);
    expect(after.receiptsToday - before.receiptsToday).toBe(2);
    expect(after.month - before.month).toBe(2200);
    expect(after.onlineMonth - before.onlineMonth).toBe(700);
  });

  it("shows a teacher only their own classes, and nothing of fees, the staff or the whole school", async () => {
    const d = await dashboard(teacher);
    expect(d.attendance).toMatchObject({ sections: 1, marked: 1, present: 2, absent: 1 });
    expect(d.attendance!.week).toEqual([]);
    expect(d.fees).toBeNull();
    expect(d.students).toBeNull();
    expect(d.staff).toBeNull();
    expect(d.notices).toBeNull();
    expect(d.requests).not.toBeNull();
  });

  it("leaves out what the school's plan doesn't include", async () => {
    const d = await dashboard(adminB);
    expect(d.attendance).toBeNull();
    expect(d.fees).toBeNull();
    expect(d.requests).toBeNull();
    expect(d.students).toMatchObject({ total: 0 });
  });

  it("is for the school's staff only", async () => {
    expect((await api.get("/api/v2/dashboard").set(auth(student))).status).toBe(403);
    expect((await api.get("/api/v2/dashboard")).status).toBe(401);
  });
});
