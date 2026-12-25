import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { NoticesService } from "../src/notices/notices.service";
import { ConsolePushSender, PUSH_SENDER } from "../src/notify/channels";
import { NotifyService } from "../src/notify/notify.service";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let sms: ConsoleSmsSender;
let push: ConsolePushSender;
let admin: string;
let teacher: string;
let parent: string;
let mother: string;
let motherPhone: string;
let student: string;
const sections: Record<string, string> = {};
let classId: string;
let aaravId: string;
let riyaId: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname;
const made: string[] = [];
let n = 0;
const mobile = () => {
  const m = `6${String(Date.now() % 1_000_000_000).padStart(9, "0")}`.slice(0, 7) + String(100 + n++).slice(-3);
  made.push(`+91${m}`);
  return m;
};

/** A parent's sign-in by SMS code, into School A. */
async function byCode(phone: string) {
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  const res = await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code });
  expect(res.body.status, JSON.stringify(res.body)).toBe("signed_in");
  return res.body.tokens.accessToken as string;
}

/** Runs the worker's delivery for everything queued since (the worker isn't running in tests). */
async function deliverAll() {
  const ids = await w.db.school(
    w.A.id,
    async (tx) => await tx.notification.findMany({ where: { schoolId: w.A.id, deliveries: { none: {} } }, select: { id: true, category: true, urgent: true } }),
  );
  const svc = app.get(NotifyService);
  for (const urgent of [false, true]) {
    const some = ids.filter((i) => i.urgent === urgent).map((i) => i.id);
    if (some.length)
      await svc.deliver({
        schoolId: w.A.id,
        notificationIds: some,
        kind: urgent ? "urgent" : "notice",
        sms: { text: "Notice from School A: test. Open the school app to read it.", dltTemplateId: "1107000000000000001" },
      });
  }
}

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  sms = app.get(SMS_SENDER);
  push = app.get(PUSH_SENDER);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: "Test@1234", client: "app" })).body.tokens
    ?.accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A", "B"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  classId = s.body.classes[0].id;
  for (const sec of s.body.classes[0].sections) sections[`6 ${sec.name}`] = sec.id;
  await api.put(`/api/v2/academics/sections/${sections["6 A"]}/class-teacher`).set(auth(admin)).send({ membershipId: w.m.teacherA.id });

  motherPhone = mobile();
  const admit = (name: string, section: string, guardians: object[], admissionNo?: string) =>
    api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, gender: "male", dateOfBirth: "2014-05-12", admissionNo, sectionId: sections[section], guardians });
  // Aarav (6 A): the world's parent and a mother; his admission number is the world's student sign-in
  const a = await admit(
    "Aarav Gupta",
    "6 A",
    [
      { name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" },
      { name: "Neha Gupta", phone: motherPhone, relation: "mother" },
    ],
    w.admissionNo,
  );
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  aaravId = a.body.id;
  // admission numbers are kept in capitals; the student's sign-in follows the record
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.body.admissionNo } }),
  );
  // Riya (6 B): the same father
  const r = await admit("Riya Gupta", "6 B", [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" }]);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  riyaId = r.body.id;
  parent = await byCode(w.people.parent.phone!);
  mother = await byCode(`+91${motherPhone}`);
});

afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { phone: { in: made } } }));
  await w?.cleanup();
  await app?.close();
});

let noticeId: string;

describe("the app's child switcher", () => {
  it("lists a parent's children here with this year's class, the student themselves, and no one for staff", async () => {
    const mine = await api.get("/api/v2/my/children").set(auth(parent));
    expect(mine.status).toBe(200);
    expect(mine.body.map((k: { name: string; classLabel: string; relation: string }) => [k.name, k.classLabel, k.relation])).toEqual([
      ["Aarav Gupta", "6 A", "Father"],
      ["Riya Gupta", "6 B", "Father"],
    ]);
    const self = await api.get("/api/v2/my/children").set(auth(student));
    expect(self.body).toHaveLength(1);
    expect(self.body[0]).toMatchObject({ name: "Aarav Gupta", relation: null, classLabel: "6 A" });
    const staff = await api.get("/api/v2/my/children").set(auth(admin));
    expect(staff.body).toEqual([]);
  });
});

describe("writing a notice", () => {
  it("offers the whole school to the office and only their own sections to a teacher", async () => {
    const office = await api.get("/api/v2/notices/options").set(auth(admin));
    expect(office.body.scope).toBe("school");
    expect(office.body.to).toEqual(["parents", "students", "staff"]);
    expect(office.body.classes[0].sections.map((s: { label: string }) => s.label)).toEqual(["6 A", "6 B"]);
    expect(office.body.roles.map((r: { name: string }) => r.name)).toContain("Teacher");

    const own = await api.get("/api/v2/notices/options").set(auth(teacher));
    expect(own.body).toMatchObject({ scope: "own", to: ["parents", "students"], roles: [] });
    expect(own.body.classes[0].sections.map((s: { label: string }) => s.label)).toEqual(["6 A"]);

    expect((await api.get("/api/v2/notices/options").set(auth(parent))).status).toBe(403);
  });

  it("counts who would get it: each parent once, with and without the app", async () => {
    const all = await api
      .post("/api/v2/notices/preview")
      .set(auth(admin))
      .send({ to: ["parents", "students", "staff"] });
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ label: "Everyone in the school", parents: 2, students: 1, staff: 2, total: 5, withoutApp: 5 });

    const sixB = await api
      .post("/api/v2/notices/preview")
      .set(auth(admin))
      .send({ to: ["parents"], sectionIds: [sections["6 B"]] });
    expect(sixB.body).toMatchObject({ label: "Parents of 6 B", parents: 1, total: 1 });
    const cls = await api
      .post("/api/v2/notices/preview")
      .set(auth(admin))
      .send({ to: ["parents", "students"], classIds: [classId], sectionIds: [sections["6 A"]] });
    expect(cls.body).toMatchObject({ label: "Parents and students of Class 6", parents: 2, students: 1 });
  });

  it("checks the form and saves a draft, audited", async () => {
    const bad = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "", body: "", audience: { to: [] } });
    expect(bad.status).toBe(422);
    const paths = bad.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(["title", "body", "audience.to"]));

    const res = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({
        title: "Annual Day on 20 December",
        body: "Dear parents,\nAnnual Day is on Saturday 20 December at 10 am. Children come in uniform.",
        tag: "event",
        needsAck: true,
        audience: { to: ["parents"], classIds: [classId] },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ status: "draft", audienceLabel: "Parents of Class 6", tag: "event", needsAck: true, canEdit: true, counts: { total: 0 } });
    noticeId = res.body.id;
    const log = await api.get("/api/v2/audit?action=notice.").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ action: "notice.create", subject: "Annual Day on 20 December" });
  });
});

describe("sending and reading", () => {
  it("sends now: a receipt and an inbox message for each parent, with whose notice it is", async () => {
    const res = await api.post(`/api/v2/notices/${noticeId}/send`).set(auth(admin)).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: "sent", counts: { total: 2, read: 0, acknowledged: 0 }, canEdit: false });
    expect(res.body.byGroup).toEqual([{ key: "parent", label: "Parents", total: 2, read: 0, acknowledged: 0 }]);
    expect(res.body.bySection.map((s: { label: string }) => s.label)).toEqual(["6 A"]);

    const inbox = await api.get("/api/v2/notifications").set(auth(parent));
    expect(inbox.body.unread).toBe(1);
    expect(inbox.body.items[0]).toMatchObject({ category: "notice", title: "Annual Day on 20 December", data: { noticeId } });

    const mine = await api.get("/api/v2/my/notices").set(auth(parent));
    expect(mine.body.items[0]).toMatchObject({ id: noticeId, about: "Aarav Gupta, 6 A; Riya Gupta, 6 B", needsAck: true, readAt: null, from: "Admin A" });

    const again = await api.post(`/api/v2/notices/${noticeId}/send`).set(auth(admin)).send({});
    expect(again.status).toBe(409);
    const edit = await api
      .put(`/api/v2/notices/${noticeId}`)
      .set(auth(admin))
      .send({ title: "Changed", body: "x", audience: { to: ["staff"] } });
    expect(edit.status).toBe(409);
  });

  it("opening marks it read (and its inbox message); acknowledging is recorded", async () => {
    const open = await api.get(`/api/v2/my/notices/${noticeId}`).set(auth(parent));
    expect(open.status).toBe(200);
    expect(open.body.body).toContain("Annual Day is on Saturday");
    expect(open.body.readAt).not.toBeNull();
    expect((await api.get("/api/v2/notifications").set(auth(parent))).body.unread).toBe(0);

    const ack = await api.post(`/api/v2/my/notices/${noticeId}/acknowledge`).set(auth(parent));
    expect(ack.body.acknowledgedAt).not.toBeNull();

    // the student wasn't in this audience
    expect((await api.get(`/api/v2/my/notices/${noticeId}`).set(auth(student))).status).toBe(404);

    const detail = await api.get(`/api/v2/notices/${noticeId}`).set(auth(admin));
    expect(detail.body.counts).toEqual({ total: 2, read: 1, acknowledged: 1 });
    const waiting = await api.get(`/api/v2/notices/${noticeId}/receipts?filter=unacknowledged`).set(auth(admin));
    expect(waiting.body.items).toEqual([expect.objectContaining({ name: "Neha Gupta", as: "parent", about: "Aarav Gupta, 6 A", readAt: null, hasApp: false })]);
    expect(waiting.body.items[0].phone).toBe(`+91${motherPhone}`);
  });

  it("delivers by push to phones with the app, and by SMS to people without it when the school says so", async () => {
    // the father installs the app on a phone; the mother has none
    const token = `ExponentPushToken[test-${w.tag}]`;
    const reg = await api.put("/api/v2/notifications/devices").set(auth(parent)).send({ token, platform: "android", locale: "en" });
    expect(reg.status).toBe(200);
    expect(reg.body.devices).toBe(1);
    const bad = await api.put("/api/v2/notifications/devices").set(auth(parent)).send({ token: "not-a-token", platform: "android" });
    expect(bad.status).toBe(422);

    await deliverAll();
    // on the common app (no school's own build), the push says which school it is from, and carries the school for the tap
    expect(push.lastTo(token)).toMatchObject({ title: "Annual Day on 20 December", data: { noticeId, schoolId: w.A.id } });
    expect(push.lastTo(token)!.body).toMatch(/^Test School A · Dear parents, Annual Day/);
    // the default rule: everyday notices go by app only, so no SMS for the mother
    expect(sms.lastTo(`+91${motherPhone}`)?.text ?? "").not.toContain("Notice from");

    const detail = await api.get(`/api/v2/notices/${noticeId}`).set(auth(admin));
    // the mother has no phone signed in yet
    expect(detail.body.deliveries).toEqual({ push: 1, sms: 0, whatsapp: 0, failed: 0, noApp: 1 });

    // running it again sends nothing twice
    const before = push.outbox.length;
    await deliverAll();
    expect(push.outbox.length).toBe(before);
  });

  it("an urgent notice rings even where notices are muted, and goes by SMS to people without the app", async () => {
    const prefs = await api
      .put("/api/v2/notifications/prefs")
      .set(auth(parent))
      .send({ muted: ["notice"] });
    expect(prefs.body).toMatchObject({ muted: ["notice"], devices: 1 });
    expect(prefs.body.categories.map((c: { key: string }) => c.key)).toContain("attendance");

    const everyday = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "Library week", body: "Bring a book.", audience: { to: ["parents"] } });
    await api.post(`/api/v2/notices/${everyday.body.id}/send`).set(auth(admin)).send({});
    const urgent = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "School closed tomorrow", body: "Heavy rain: the school is closed tomorrow.", urgent: true, audience: { to: ["parents"] } });
    await api.post(`/api/v2/notices/${urgent.body.id}/send`).set(auth(admin)).send({});
    const pushed = push.outbox.length;
    await deliverAll();

    const fresh = push.outbox.slice(pushed);
    expect(fresh.map((p) => p.title)).toEqual(["Urgent: School closed tomorrow"]);
    expect(fresh[0]!.priority).toBe("high");
    // urgent notices go by SMS to people without the app (the default rule)
    expect(sms.lastTo(`+91${motherPhone}`)).toMatchObject({ dltTemplateId: "1107000000000000001" });

    const libraryDetail = await api.get(`/api/v2/notices/${everyday.body.id}`).set(auth(admin));
    expect(libraryDetail.body.deliveries.push).toBe(0);
    const log = await w.db.school(w.A.id, (tx) =>
      tx.notificationDelivery.findMany({
        where: { schoolId: w.A.id, notification: { data: { path: ["noticeId"], equals: everyday.body.id } } },
        select: { channel: true, status: true, error: true },
      }),
    );
    expect(log).toEqual(
      expect.arrayContaining([
        { channel: "push", status: "skipped", error: "Muted by them" },
        { channel: "push", status: "skipped", error: "No app on a phone" },
      ]),
    );
    await api.put("/api/v2/notifications/prefs").set(auth(parent)).send({ muted: [] });
  });

  it("sends SMS to everyone when the school asks, within the plan's monthly allowance", async () => {
    const view = await api.get("/api/v2/notices/settings").set(auth(admin));
    expect(view.body).toMatchObject({
      settings: { notice: { sms: "never" }, urgent: { sms: "no_app" }, attendance: { sms: "no_app" } },
      available: { sms: true, whatsapp: false },
    });
    expect(view.body.smsThisMonth).toBeGreaterThan(0);

    const noWa = await api
      .put("/api/v2/notices/settings")
      .set(auth(admin))
      .send({ notice: { sms: "always", whatsapp: "never" }, urgent: { sms: "always", whatsapp: "never" }, attendance: { sms: "no_app", whatsapp: "always" } });
    expect(noWa.status).toBe(422);
    const saved = await api
      .put("/api/v2/notices/settings")
      .set(auth(admin))
      .send({ notice: { sms: "always", whatsapp: "never" }, urgent: { sms: "always", whatsapp: "never" }, attendance: { sms: "no_app", whatsapp: "never" } });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.notice.sms).toBe("always");
    expect((await api.put("/api/v2/notices/settings").set(auth(teacher)).send(saved.body.settings)).status).toBe(403);

    // a plan with 1 SMS left this month: one goes, the next is skipped
    const used = saved.body.smsThisMonth as number;
    await w.db.platform(async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id: w.A.id } });
      await tx.plan.update({ where: { id: s.planId! }, data: { limits: { smsPerMonth: used + 1 } } });
    });
    const n1 = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "Sports day", body: "Wear house colours.", audience: { to: ["parents"] } });
    await api.post(`/api/v2/notices/${n1.body.id}/send`).set(auth(admin)).send({});
    await deliverAll();
    const smsLog = await w.db.school(w.A.id, (tx) =>
      tx.notificationDelivery.findMany({
        where: { schoolId: w.A.id, channel: "sms", notification: { data: { path: ["noticeId"], equals: n1.body.id } } },
        select: { status: true, error: true, target: true },
      }),
    );
    expect(smsLog.filter((d) => d.status === "sent")).toHaveLength(1);
    expect(smsLog.filter((d) => d.status === "skipped")).toEqual([expect.objectContaining({ error: "The plan's SMS for this month are used up" })]);
    expect(smsLog.every((d) => !d.target || !d.target.includes(motherPhone))).toBe(true);

    await api
      .put("/api/v2/notices/settings")
      .set(auth(admin))
      .send({ notice: { sms: "never", whatsapp: "never" }, urgent: { sms: "no_app", whatsapp: "never" } });
    await w.db.platform(async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id: w.A.id } });
      await tx.plan.update({ where: { id: s.planId! }, data: { limits: {} } });
    });
  });
});

describe("scheduling", () => {
  it("schedules for later, sends at the time, and can be cancelled or copied", async () => {
    const draft = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "PTM on Saturday", body: "Meet the class teacher.", tag: "meeting", audience: { to: ["parents"], sectionIds: [sections["6 B"]] } });
    const later = new Date(Date.now() + 3 * 3600_000).toISOString();
    const sched = await api.post(`/api/v2/notices/${draft.body.id}/send`).set(auth(admin)).send({ sendAt: later });
    expect(sched.body).toMatchObject({ status: "scheduled", sendAt: later, canEdit: true });
    expect(
      (
        await api
          .post(`/api/v2/notices/${draft.body.id}/send`)
          .set(auth(admin))
          .send({ sendAt: new Date(Date.now() + 90 * 86_400_000).toISOString() })
      ).status,
    ).toBe(422);

    // the worker's job before its time does nothing
    const svc = app.get(NoticesService);
    expect(await svc.sendScheduled(w.A.id, draft.body.id)).toEqual({ sent: 0 });
    // at its time it goes out
    await w.db.school(w.A.id, (tx) => tx.notice.update({ where: { id: draft.body.id }, data: { sendAt: new Date(Date.now() - 1000) } }));
    expect(await svc.sendScheduled(w.A.id, draft.body.id)).toEqual({ sent: 1 });
    const sent = await api.get(`/api/v2/notices/${draft.body.id}`).set(auth(admin));
    expect(sent.body).toMatchObject({ status: "sent", counts: { total: 1 } });
    const log = await api.get("/api/v2/audit?action=notice.send").set(auth(admin));
    expect(log.body.items[0]).toMatchObject({ subject: "PTM on Saturday", actor: { type: "system" } });

    const another = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "Fee due", body: "Pay by the 10th.", tag: "fees", audience: { to: ["parents"] } });
    await api.post(`/api/v2/notices/${another.body.id}/send`).set(auth(admin)).send({ sendAt: later });
    const cancelled = await api.post(`/api/v2/notices/${another.body.id}/cancel`).set(auth(admin));
    expect(cancelled.body.status).toBe("cancelled");
    expect(await svc.sendScheduled(w.A.id, another.body.id)).toEqual({ sent: 0 });
    const copy = await api.post(`/api/v2/notices/${another.body.id}/duplicate`).set(auth(admin));
    expect(copy.status).toBe(201);
    expect(copy.body).toMatchObject({ status: "draft", title: "Fee due", tag: "fees" });
    expect((await api.delete(`/api/v2/notices/${copy.body.id}`).set(auth(admin))).status).toBe(204);
    expect((await api.delete(`/api/v2/notices/${draft.body.id}`).set(auth(admin))).status).toBe(409);

    const list = await api.get("/api/v2/notices?status=sent").set(auth(admin));
    expect(list.body.items.map((i: { title: string }) => i.title)).toContain("PTM on Saturday");
    expect(list.body.statusCounts).toMatchObject({ cancelled: 1, draft: 0 });
  });

  it("sends a notice whose job was lost, and only once when the job turns up as well", async () => {
    const svc = app.get(NoticesService);
    const make = async (title: string) => {
      const d = await api
        .post("/api/v2/notices")
        .set(auth(admin))
        .send({ title, body: "Bring a sweater.", audience: { to: ["parents"], sectionIds: [sections["6 B"]] } });
      await api
        .post(`/api/v2/notices/${d.body.id}/send`)
        .set(auth(admin))
        .send({ sendAt: new Date(Date.now() + 3600_000).toISOString() });
      // its time passed while the worker was down and Redis lost the job
      await w.db.school(w.A.id, (tx) => tx.notice.update({ where: { id: d.body.id }, data: { sendAt: new Date(Date.now() - 5 * 60_000) } }));
      return d.body.id as string;
    };
    const inbox = (id: string) => w.db.school(w.A.id, (tx) => tx.notification.count({ where: { schoolId: w.A.id, data: { path: ["noticeId"], equals: id } } }));

    const lost = await make("Winter uniform from Monday");
    expect((await svc.sendDue()).sent).toBeGreaterThanOrEqual(1);
    expect((await api.get(`/api/v2/notices/${lost}`).set(auth(admin))).body).toMatchObject({ status: "sent", counts: { total: 1 } });
    expect(await inbox(lost)).toBe(1);

    const both = await make("Sports day kit");
    await Promise.all([svc.sendScheduled(w.A.id, both), svc.sendDue()]);
    expect((await api.get(`/api/v2/notices/${both}`).set(auth(admin))).body).toMatchObject({ status: "sent", counts: { total: 1 } });
    expect(await inbox(both)).toBe(1);
    // nothing left waiting
    expect(await svc.sendDue()).toEqual({ due: 0, sent: 0 });
  });
});

describe("a teacher's notices", () => {
  it("go only to the families of their own sections, and they see only their own", async () => {
    const staff = await api
      .post("/api/v2/notices")
      .set(auth(teacher))
      .send({ title: "Staff meeting", body: "At 3 pm.", audience: { to: ["staff"] } });
    expect(staff.status).toBe(403);
    const other = await api
      .post("/api/v2/notices")
      .set(auth(teacher))
      .send({ title: "Trip", body: "To the zoo.", audience: { to: ["parents"], sectionIds: [sections["6 B"]] } });
    expect(other.status).toBe(403);

    const mine = await api
      .post("/api/v2/notices")
      .set(auth(teacher))
      .send({ title: "Bring crayons", body: "For art on Monday.", audience: { to: ["parents", "students"] } });
    expect(mine.status).toBe(201);
    expect(mine.body.audienceLabel).toBe("Parents and students of 6 A");
    const sent = await api.post(`/api/v2/notices/${mine.body.id}/send`).set(auth(teacher)).send({});
    expect(sent.body.counts.total).toBe(3);
    expect((await api.get("/api/v2/my/notices").set(auth(student))).body.items[0]).toMatchObject({
      title: "Bring crayons",
      about: "Aarav Gupta, 6 A",
      from: "Teacher A",
    });

    const list = await api.get("/api/v2/notices").set(auth(teacher));
    expect(list.body.items.map((i: { title: string }) => i.title)).toEqual(["Bring crayons"]);
    expect((await api.get(`/api/v2/notices/${noticeId}`).set(auth(teacher))).status).toBe(404);
  });
});

describe("attachments", () => {
  it("keeps files with a notice and gives readers a link", async () => {
    const pdf = Buffer.from("%PDF-1.4\n%test\n");
    const t = await api
      .post("/api/v2/uploads")
      .set(auth(admin))
      .send({ purpose: "notice-attachment", contentType: "application/pdf", size: pdf.length, name: "date-sheet.pdf" });
    expect(t.status).toBe(201);
    await request(app.getHttpServer()).put(pathOf(t.body.url)).set("content-type", "application/pdf").send(pdf).expect(201);
    const created = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({
        title: "Date sheet",
        body: "Attached.",
        tag: "exam",
        audience: { to: ["parents"] },
        attachments: [{ key: t.body.key, contentType: "application/pdf", size: pdf.length, name: "date-sheet.pdf" }],
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.files).toEqual([expect.objectContaining({ name: "date-sheet.pdf", url: expect.any(String) })]);

    // keep it when editing; a file id from elsewhere is refused
    const kept = await api
      .put(`/api/v2/notices/${created.body.id}`)
      .set(auth(admin))
      .send({
        title: "Date sheet (Term 2)",
        body: "Attached.",
        tag: "exam",
        audience: { to: ["parents"] },
        attachments: [{ fileId: created.body.files[0].id }],
      });
    expect(kept.body.files).toHaveLength(1);
    const foreign = await api
      .put(`/api/v2/notices/${created.body.id}`)
      .set(auth(admin))
      .send({ title: "x y z", body: "x", audience: { to: ["parents"] }, attachments: [{ fileId: "01a2748a-3937-75bf-b60d-5819e5c2c62e" }] });
    expect(foreign.status).toBe(404);

    await api.post(`/api/v2/notices/${created.body.id}/send`).set(auth(admin)).send({});
    const open = await api.get(`/api/v2/my/notices/${created.body.id}`).set(auth(mother));
    expect(open.body.files[0].name).toBe("date-sheet.pdf");
    const file = await request(app.getHttpServer()).get(pathOf(open.body.files[0].url));
    expect(file.status).toBe(200);
    expect(file.body.toString()).toContain("%PDF");
  });
});

describe("phones", () => {
  it("a phone signed in by someone else moves to them; forgetting it stops pushes", async () => {
    const token = `ExponentPushToken[shared-${w.tag}]`;
    await api.put("/api/v2/notifications/devices").set(auth(parent)).send({ token, platform: "ios" });
    const moved = await api.put("/api/v2/notifications/devices").set(auth(mother)).send({ token, platform: "ios", locale: "hi", brand: w.A.code });
    expect(moved.body.devices).toBe(1);
    const row = await w.db.platform((tx) => tx.pushDevice.findUniqueOrThrow({ where: { token } }));
    expect(row).toMatchObject({ locale: "hi", brandSchoolId: w.A.id });

    // a school's own app is that school: its pushes carry no tag
    const own = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "Sports day", body: "On Friday.", audience: { to: ["parents"], studentIds: [aaravId] } });
    await api.post(`/api/v2/notices/${own.body.id}/send`).set(auth(admin)).send({}).expect(200);
    await deliverAll();
    const mine = push.outbox.filter((m) => m.to === token && m.data?.noticeId === own.body.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: "Sports day", body: "On Friday.", data: { schoolId: w.A.id } });

    // only the owner can forget it
    await api.post("/api/v2/notifications/devices/forget").set(auth(parent)).send({ token }).expect(204);
    expect(await w.db.platform((tx) => tx.pushDevice.count({ where: { token } }))).toBe(1);
    await api.post("/api/v2/notifications/devices/forget").set(auth(mother)).send({ token }).expect(204);
    expect(await w.db.platform((tx) => tx.pushDevice.count({ where: { token } }))).toBe(0);

    const all = await api.post("/api/v2/notifications/read-all").set(auth(mother));
    expect(all.body.unread).toBe(0);
  });
});

describe("chosen students", () => {
  const preview = (body: object, token = admin) => api.post("/api/v2/notices/preview").set(auth(token)).send(body);

  it("are found by name or admission number, studying this year, by the school's senders only", async () => {
    const find = (q: string, token = admin) => api.get(`/api/v2/notices/students?q=${encodeURIComponent(q)}`).set(auth(token));
    const gupta = await find("gupta");
    expect(gupta.status, JSON.stringify(gupta.body)).toBe(200);
    expect(gupta.body.items.map((i: { name: string; classLabel: string }) => `${i.name}, ${i.classLabel}`)).toEqual(["Aarav Gupta, 6 A", "Riya Gupta, 6 B"]);
    expect((await find("riya  gup")).body.items.map((i: { id: string }) => i.id)).toEqual([riyaId]);
    expect((await find(w.admissionNo.toLowerCase())).body.items).toEqual([
      { id: aaravId, name: "Aarav Gupta", admissionNo: w.admissionNo.toUpperCase(), classLabel: "6 A" },
    ]);
    expect((await find("nobody")).body.items).toEqual([]);
    expect((await find(" ")).status).toBe(422);
    expect((await find("gupta", teacher)).status).toBe(403);
    expect((await find("gupta", parent)).status).toBe(403);
  });

  it("go to those children's parents (and the children with their own sign-in), named in the label", async () => {
    const riya = await preview({ to: ["parents"], studentIds: [riyaId] });
    expect(riya.status, JSON.stringify(riya.body)).toBe(200);
    expect(riya.body).toMatchObject({ label: "Parents of Riya Gupta", parents: 1, students: 0, total: 1 });

    // chosen students stand in place of classes, and are named in class order
    const both = await preview({ to: ["parents", "students"], classIds: [classId], studentIds: [riyaId, aaravId, aaravId] });
    expect(both.body).toMatchObject({ label: "Aarav Gupta and Riya Gupta, and their parents", parents: 2, students: 1, total: 3 });
    const kids = await preview({ to: ["students"], studentIds: [aaravId, riyaId] });
    expect(kids.body).toMatchObject({ label: "Aarav Gupta and Riya Gupta (students)", students: 1, parents: 0 });

    // with the staff too; for staff alone, the children are dropped
    const withStaff = await preview({ to: ["parents", "staff"], studentIds: [riyaId] });
    expect(withStaff.body).toMatchObject({ label: "Parents of Riya Gupta; All staff", parents: 1, staff: 2 });
    const staffOnly = await preview({ to: ["staff"], studentIds: [riyaId] });
    expect(staffOnly.body).toMatchObject({ label: "All staff", parents: 0 });
  });

  it("sends to those parents only, says whose notice it is, and shows the children on the notice", async () => {
    const made = await api
      .post("/api/v2/notices")
      .set(auth(admin))
      .send({ title: "Aarav's football kit", body: "Please send Aarav's kit on Friday.", audience: { to: ["parents"], studentIds: [aaravId] } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body).toMatchObject({
      audienceLabel: "Parents of Aarav Gupta",
      audience: { to: ["parents"], classIds: [], sectionIds: [], studentIds: [aaravId] },
      students: [{ id: aaravId, name: "Aarav Gupta", classLabel: "6 A" }],
    });
    const sent = await api.post(`/api/v2/notices/${made.body.id}/send`).set(auth(admin)).send({});
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.counts.total).toBe(2);
    expect(sent.body.bySection.map((x: { label: string }) => x.label)).toEqual(["6 A"]);
    // the father of both children hears about Aarav only
    const father = await api.get("/api/v2/my/notices").set(auth(parent));
    expect(father.body.items[0]).toMatchObject({ id: made.body.id, about: "Aarav Gupta, 6 A" });
    const mum = await api.get("/api/v2/my/notices").set(auth(mother));
    expect(mum.body.items[0]).toMatchObject({ id: made.body.id, about: "Aarav Gupta, 6 A" });
    // a notice without chosen students lists none
    expect((await api.get(`/api/v2/notices/${noticeId}`).set(auth(admin))).body.students).toEqual([]);
  });

  it("refuses a teacher, another school's child, a leaver and an unknown id", async () => {
    expect((await preview({ to: ["parents"], studentIds: [aaravId] }, teacher)).status).toBe(403);
    const mine = await api
      .post("/api/v2/notices")
      .set(auth(teacher))
      .send({ title: "Just Aarav", body: "x", audience: { to: ["parents"], studentIds: [aaravId] } });
    expect(mine.status).toBe(403);

    const bChild = await w.db.school(w.B.id, async (tx) => {
      const session = await tx.academicSession.create({
        data: { schoolId: w.B.id, name: "2026-27", startsOn: new Date("2026-04-01"), endsOn: new Date("2027-03-31"), status: "current" },
      });
      const k = await tx.schoolClass.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "Class 6", position: 1 } });
      const section = await tx.section.create({ data: { schoolId: w.B.id, classId: k.id, name: "A" } });
      const child = await tx.student.create({ data: { schoolId: w.B.id, admissionNo: `B-${w.tag}`, name: "B's Child" } });
      await tx.enrolment.create({ data: { schoolId: w.B.id, studentId: child.id, sessionId: session.id, sectionId: section.id, rollNo: 1 } });
      return child.id;
    });
    for (const ids of [[bChild], [aaravId, bChild], ["01a28043-0000-7000-8000-000000000000"]]) {
      const res = await preview({ to: ["parents"], studentIds: ids });
      expect(res.status, JSON.stringify(res.body)).toBe(404);
      expect(res.body.error.message).toMatch(/Student/);
    }
    expect((await preview({ to: ["parents"], studentIds: ["not-an-id"] })).status).toBe(422);

    const kabir = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({
        name: "Kabir Rao",
        gender: "male",
        dateOfBirth: "2014-02-02",
        sectionId: sections["6 B"],
        guardians: [{ name: "Rao", phone: mobile(), relation: "father" }],
      });
    expect(kabir.status, JSON.stringify(kabir.body)).toBe(201);
    expect((await preview({ to: ["parents"], studentIds: [kabir.body.id] })).body.parents).toBe(1);
    await api
      .put(`/api/v2/students/${kabir.body.id}/status`)
      .set(auth(admin))
      .send({ status: "left", leftOn: "2026-12-20", reason: "Moved to Pune" })
      .expect(200);
    expect((await preview({ to: ["parents"], studentIds: [kabir.body.id] })).status).toBe(404);
    expect((await api.get("/api/v2/notices/students?q=kabir").set(auth(admin))).body.items).toEqual([]);

    const many = await preview({ to: ["parents"], studentIds: Array.from({ length: 201 }, () => aaravId) });
    expect(many.status).toBe(422);
  });
});
