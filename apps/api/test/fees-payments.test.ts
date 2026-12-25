import { createHmac } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import request from "supertest";
import { todayIn } from "@erp/contracts";
import { createDb } from "@erp/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { FeesService } from "../src/fees/fees.service";
import { PaymentsService } from "../src/fees/payments.service";
import { RecoveryService } from "../src/fees/recovery.service";
import { WHATSAPP_SENDER, type ConsoleWhatsAppSender } from "../src/notify/channels";
import { type DeliverJob, NotifyService } from "../src/notify/notify.service";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { ownerUrl } from "./schools";
import { PASSWORD, client, signIn, world, type World } from "./world";

// Razorpay's API is a stand-in on this machine; WhatsApp goes to the console driver
const stub = vi.hoisted(() => {
  const port = 41_000 + (process.pid % 9_000);
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${port}`;
  process.env.WHATSAPP_DRIVER = "console";
  return { port };
});

const KEY_ID = "rzp_test_Abc123Def456";
const KEY_SECRET = "school-a-key-secret";
const HOOK_SECRET = "school-a-webhook-secret";
const rzp = {
  orders: [] as { id: string; amount: number; auth: string }[],
  /** provider order id → payment id, once "captured" */
  captured: new Map<string, string>(),
};
let server: http.Server;

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let principal: string;
let parent: string;
let student: string;
const made: string[] = [];
let aarav = "";
let kavya = "";
let ishaan = "";
const terms: Record<string, string> = {};
const kavyaGuardian = `+9171${String(Date.now() % 100_000_000).padStart(8, "0")}`;
const ishaanGuardian = `+9170${String(Date.now() % 100_000_000).padStart(8, "0")}`;
const queued: DeliverJob[] = [];

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const year = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const day = (n: number) => {
  const d = addDays(today(), n);
  return d < year().from ? year().from : d > year().to ? year().to : d;
};
const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");
const tokenOf = (payUrl: string) => payUrl.split("/pay/")[1]!;
const order = (who: string, ids: string[]) => api.post("/api/v2/my/fees/orders").set(auth(who)).send({ studentId: aarav, instalmentIds: ids });
const onlineReceipts = () => w.db.school(w.A.id, (tx) => tx.feeReceipt.findMany({ where: { schoolId: w.A.id, source: "online" }, orderBy: { id: "asc" } }));
const statusOf = (id: string) => w.db.school(w.A.id, (tx) => tx.feeOrder.findUniqueOrThrow({ where: { id } }));

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const auth = req.headers.authorization ?? "";
      res.setHeader("content-type", "application/json");
      if (auth !== `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}`) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: { description: "Authentication failed" } }));
      }
      if (req.method === "POST" && req.url === "/v1/orders") {
        const body = JSON.parse(Buffer.concat(chunks).toString()) as { amount: number };
        const o = { id: `order_${rzp.orders.length + 1}${Date.now()}`, amount: body.amount, auth };
        rzp.orders.push(o);
        return res.end(JSON.stringify({ id: o.id, amount: o.amount, currency: "INR", status: "created" }));
      }
      const m = /^\/v1\/orders\/([^/]+)\/payments$/.exec(req.url ?? "");
      if (req.method === "GET" && m) {
        const o = rzp.orders.find((x) => x.id === m[1]);
        const pay = rzp.captured.get(m[1]!);
        return res.end(JSON.stringify({ items: pay && o ? [{ id: pay, status: "captured", amount: o.amount }] : [] }));
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(stub.port, "127.0.0.1", resolve));
  expect((server.address() as AddressInfo).port).toBe(stub.port);

  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" })).body.tokens
    ?.accessToken;
  vi.spyOn(app.get(NotifyService), "queue").mockImplementation((job: DeliverJob) => {
    queued.push(job);
    return Promise.resolve();
  });

  // the principal (recovery view, no reminders)
  const { hashPassword } = await import("@erp/db");
  const phone = `+9169${String(Date.now() % 100_000_000).padStart(8, "0")}`;
  const u = await w.db.platform(async (tx) => tx.user.create({ data: { name: "The Principal", phone, passwordHash: await hashPassword(PASSWORD) } }));
  made.push(u.id);
  await w.db.school(w.A.id, (tx) => tx.membership.create({ data: { schoolId: w.A.id, userId: u.id, roleId: w.A.roles.principal! } }));
  principal = (await signIn(app, phone)).accessToken;

  // one class, three children, a published plan of four instalments
  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const sectionId = s.body.classes[0].sections[0].id;
  const classId = s.body.classes[0].id;
  const admit = async (name: string, guardian: { name: string; phone: string; relation: string }, extra: object = {}) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId, admissionDate: year().from, guardians: [guardian], ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body;
  };
  const a = await admit(
    "Aarav Gupta",
    { name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" },
    { admissionNo: w.admissionNo },
  );
  aarav = a.id;
  await w.db.school(w.A.id, (tx) =>
    tx.studentLogin.updateMany({ where: { schoolId: w.A.id, admissionNo: w.admissionNo }, data: { admissionNo: a.admissionNo } }),
  );
  kavya = (await admit("Kavya Singh", { name: "Mother of Kavya", phone: kavyaGuardian.replace("+91", ""), relation: "mother" })).id;
  ishaan = (await admit("Ishaan Rao", { name: "Father of Ishaan", phone: ishaanGuardian.replace("+91", ""), relation: "father" })).id;

  const tuition = (await api.post("/api/v2/fees/heads").set(auth(admin)).send({ name: "Tuition" })).body.find((h: { name: string }) => h.name === "Tuition").id;
  const plan = await api
    .put(`/api/v2/fees/plans/${classId}`)
    .set(auth(admin))
    .send({
      instalments: [
        { name: "Term 1", dueOn: day(-20), amounts: { [tuition]: 10000 } },
        { name: "Term 2", dueOn: day(-10), amounts: { [tuition]: 10000 } },
        { name: "Term 3", dueOn: day(2), amounts: { [tuition]: 10000 } },
        { name: "Term 4", dueOn: day(40), amounts: { [tuition]: 10000 } },
      ],
    });
  expect(plan.status, JSON.stringify(plan.body)).toBe(200);
  for (const i of plan.body.instalments) terms[i.name] = i.id;
  expect((await api.post(`/api/v2/fees/plans/${classId}/publish`).set(auth(admin))).status).toBe(201);

  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  const pphone = w.people.parent.phone!;
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${pphone}`, `erp:auth:otp:hour:${pphone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone: pphone });
  const code = /(\d{6})/.exec(sms.lastTo(pphone)!.text)![1];
  parent = (await api.post("/api/v2/auth/otp/verify").send({ phone: pphone, code, client: "app", school: w.A.code })).body.tokens.accessToken;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await w?.cleanup();
  const db = createDb(ownerUrl(), { max: 1 });
  await db.platform((tx) => tx.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: { in: [kavyaGuardian, ishaanGuardian] } }] } }));
  await db.disconnect();
  await app?.close();
  await new Promise((resolve) => server?.close(resolve));
});

describe("the school's own gateway", () => {
  it("is off until the school sets it up; Razorpay keys are sealed and never shown again", async () => {
    const off = await api.get("/api/v2/my/fees").set(auth(parent));
    expect(off.body.online).toEqual({ enabled: false, provider: "off" });
    expect((await order(parent, [terms["Term 1"]!])).body.error.code).toBe("ONLINE_PAYMENT_OFF");

    const g = (body: object) => api.put("/api/v2/fees/settings/gateway").set(auth(admin)).send(body);
    expect((await g({ provider: "razorpay", keyId: "not-a-key" })).status).toBe(422);
    expect((await g({ provider: "razorpay", keyId: KEY_ID })).status).toBe(422);
    const rz = await g({ provider: "razorpay", keyId: KEY_ID, keySecret: KEY_SECRET, webhookSecret: HOOK_SECRET });
    expect(rz.status, JSON.stringify(rz.body)).toBe(200);
    expect(rz.body.gateway).toMatchObject({ provider: "razorpay", keyId: KEY_ID, secretSet: true, webhookSet: true, testAllowed: true });
    expect(rz.body.gateway.webhookUrl).toMatch(new RegExp(`/api/v2/webhooks/razorpay/${w.A.id}$`));
    expect(JSON.stringify(rz.body)).not.toContain(KEY_SECRET);
    const stored = await w.db.school(w.A.id, (tx) => tx.feeSettings.findUniqueOrThrow({ where: { schoolId: w.A.id } }));
    expect(stored.gatewaySecretEnc).not.toContain(KEY_SECRET);
    // the same key again without the secret keeps the saved one
    expect((await g({ provider: "razorpay", keyId: KEY_ID })).body.gateway.secretSet).toBe(true);
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "fees.gateway" } }));
    expect(JSON.stringify(log)).not.toContain(KEY_SECRET);
    // back to the test gateway for the first payments
    expect((await g({ provider: "test" })).body.gateway.provider).toBe("test");
  });
});

describe("paying with the test gateway", () => {
  let payUrl = "";
  let orderId = "";

  it("is for parents: a student's sign-in can't pay, staff and other families get 404", async () => {
    expect((await order(student, [terms["Term 1"]!])).status).toBe(403);
    expect((await order(teacher, [terms["Term 1"]!])).status).toBe(404);
    const other = await api
      .post("/api/v2/my/fees/orders")
      .set(auth(parent))
      .send({ studentId: kavya, instalmentIds: [terms["Term 1"]] });
    expect(other.status).toBe(404);
  });

  it("opens a payment for what is due and gives a payment page; tapping again picks it up", async () => {
    const r = await order(parent, [terms["Term 1"]!]);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ amount: 10000, status: "created", provider: "test", receipt: null });
    payUrl = r.body.payUrl;
    orderId = r.body.id;
    expect((await order(parent, [terms["Term 1"]!])).body.id).toBe(orderId);
    expect((await api.get("/api/v2/my/fees").set(auth(parent))).body.pending).toMatchObject({ id: orderId, amount: 10000 });

    const page = await request(app.getHttpServer()).get(`/api/v2/pay/${tokenOf(payUrl)}?back=${encodeURIComponent("https://evil.example/x")}`);
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["content-security-policy"]).toMatch(/script-src 'nonce-[^']+' https:\/\/checkout\.razorpay\.com/);
    expect(page.text).toContain("Pay ₹10,000");
    expect(page.text).toContain("Aarav Gupta");
    expect(page.text).toContain("Test payment");
    // an address that isn't the school's apps is never offered as the way back
    expect(page.text).not.toContain("evil.example");
    const forged = await request(app.getHttpServer()).get(`/api/v2/pay/${tokenOf(payUrl).slice(0, -2)}xx`);
    expect(forged.status).toBe(404);
    expect(forged.text).toContain("This payment link has expired");
  });

  it("records the payment once, with an online receipt and a message to the family", async () => {
    const token = tokenOf(payUrl);
    const done = await request(app.getHttpServer()).post(`/api/v2/pay/${token}/test`).type("form").send({ outcome: "success" });
    expect(done.status).toBe(303);
    expect(done.headers.location).toContain(`/api/v2/pay/${token}`);
    const o = await api.get(`/api/v2/my/fees/orders/${orderId}`).set(auth(parent));
    expect(o.body).toMatchObject({ status: "paid", payUrl: null, receipt: { number: expect.stringMatching(/^R\/.+\/00001$/) } });
    // pressing it again changes nothing
    await request(app.getHttpServer()).post(`/api/v2/pay/${token}/test`).type("form").send({ outcome: "success" });
    const rows = await onlineReceipts();
    expect(rows.map((r) => [r.amount, r.mode, r.source, r.collectedByName, r.collectedBy])).toEqual([[10000, "online", "online", "Parent of two", null]]);
    expect(rows[0]!.reference).toMatch(/^test_pay_/);
    const page = await request(app.getHttpServer()).get(`/api/v2/pay/${token}`);
    expect(page.text).toContain("Payment received");
    const mine = await api.get("/api/v2/my/fees").set(auth(parent));
    expect(mine.body.dues.instalments[0]).toMatchObject({ name: "Term 1", status: "paid" });
    expect(mine.body.receipts[0]).toMatchObject({ mode: "online", amount: 10000 });
    const inbox = await w.db.school(w.A.id, (tx) => tx.notification.findMany({ where: { schoolId: w.A.id, userId: w.people.parent.id, category: "fees" } }));
    expect(inbox.map((n) => n.title)).toEqual(["Fee received: ₹10,000 for Aarav"]);
    const a = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "fees.receipt" } }));
    expect(a).toMatchObject({ actorId: w.people.parent.id, subject: "Aarav Gupta" });
  });

  it("a declined payment takes no money and says so", async () => {
    const r = await order(parent, [terms["Term 2"]!]);
    await request(app.getHttpServer())
      .post(`/api/v2/pay/${tokenOf(r.body.payUrl)}/test`)
      .type("form")
      .send({ outcome: "fail" });
    const o = await api.get(`/api/v2/my/fees/orders/${r.body.id}`).set(auth(parent));
    expect(o.body).toMatchObject({ status: "failed", receipt: null, error: expect.stringMatching(/declined/) });
    expect((await api.get("/api/v2/my/fees").set(auth(parent))).body.pending).toBeNull();
    expect((await onlineReceipts()).length).toBe(1);
  });
});

describe("paying with Razorpay", () => {
  beforeAll(async () => {
    const r = await api.put("/api/v2/fees/settings/gateway").set(auth(admin)).send({ provider: "razorpay", keyId: KEY_ID });
    expect(r.body.gateway.provider).toBe("razorpay");
  });

  it("opens the order with the school's own keys and confirms the checkout's signature", async () => {
    const r = await order(parent, [terms["Term 2"]!]);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const sent = rzp.orders.at(-1)!;
    expect(sent.amount).toBe(1_000_000);
    const page = await request(app.getHttpServer()).get(`/api/v2/pay/${tokenOf(r.body.payUrl)}`);
    expect(page.text).toContain("https://checkout.razorpay.com/v1/checkout.js");
    expect(page.text).toContain(sent.id);
    expect(page.text).toContain(KEY_ID);
    expect(page.text).not.toContain(KEY_SECRET);

    const confirm = (sig: string) =>
      request(app.getHttpServer())
        .post(`/api/v2/pay/${tokenOf(r.body.payUrl)}/razorpay`)
        .send({ razorpay_order_id: sent.id, razorpay_payment_id: "pay_Term2", razorpay_signature: sig });
    const bad = await confirm(hmac("not-the-secret", `${sent.id}|pay_Term2`));
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("PAYMENT_UNCONFIRMED");
    const ok = await confirm(hmac(KEY_SECRET, `${sent.id}|pay_Term2`));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await statusOf(r.body.id)).status).toBe("paid");
    expect((await onlineReceipts()).map((x) => x.reference)).toEqual([expect.stringMatching(/^test_pay_/), "pay_Term2"]);
  });

  it("takes the gateway's webhook when it is signed with the school's webhook secret, once", async () => {
    const r = await order(parent, [terms["Term 3"]!]);
    const sent = rzp.orders.at(-1)!;
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_Term3", order_id: sent.id, amount: sent.amount } } } });
    const hook = (sig: string, school = w.A.id) =>
      request(app.getHttpServer())
        .post(`/api/v2/webhooks/razorpay/${school}`)
        .set("content-type", "application/json")
        .set("x-razorpay-signature", sig)
        .send(body);
    expect((await hook(hmac("wrong", body))).status).toBe(400);
    // another school's address doesn't take A's events
    expect((await hook(hmac(HOOK_SECRET, body), w.B.id)).status).toBe(400);
    const ok = await hook(hmac(HOOK_SECRET, body));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toEqual({ ok: true, handled: true });
    expect((await hook(hmac(HOOK_SECRET, body))).status).toBe(200);
    // the checkout's own confirmation arriving late doesn't make a second receipt
    await request(app.getHttpServer())
      .post(`/api/v2/pay/${tokenOf(r.body.payUrl)}/razorpay`)
      .send({ razorpay_order_id: sent.id, razorpay_payment_id: "pay_Term3", razorpay_signature: hmac(KEY_SECRET, `${sent.id}|pay_Term3`) });
    expect((await onlineReceipts()).map((x) => x.reference)).toEqual([expect.stringMatching(/^test_pay_/), "pay_Term2", "pay_Term3"]);
  });

  it("asks the gateway about a payment whose confirmation never came, and closes stale ones", async () => {
    const r = await order(parent, [terms["Term 4"]!]);
    const sent = rzp.orders.at(-1)!;
    rzp.captured.set(sent.id, "pay_Term4");
    // the app asks a little later: the API checks with Razorpay
    await w.db.school(w.A.id, (tx) => tx.feeOrder.update({ where: { id: r.body.id }, data: { createdAt: new Date(Date.now() - 60_000) } }));
    const o = await api.get(`/api/v2/my/fees/orders/${r.body.id}`).set(auth(parent));
    expect(o.body).toMatchObject({ status: "paid", receipt: { number: expect.stringMatching(/00004$/) } });
    // an open order past its time is closed by the reconcile job
    const stale = await w.db.school(w.A.id, async (tx) => {
      const sessionId = (await tx.academicSession.findFirstOrThrow({ where: { schoolId: w.A.id, status: "current" } })).id;
      return tx.feeOrder.create({
        data: {
          schoolId: w.A.id,
          sessionId,
          studentId: aarav,
          userId: w.people.parent.id,
          userName: "Parent of two",
          amount: 100,
          lines: [],
          provider: "test",
          providerOrderId: "test_order_stale",
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
    });
    // and a receipt still waiting for its PDF a while after it was written (its job was lost) is queued again
    const lost = await w.db.school(w.A.id, async (tx) => {
      const r = await tx.feeReceipt.findFirstOrThrow({ where: { schoolId: w.A.id, studentId: aarav, status: "paid" }, select: { id: true } });
      await tx.feeReceipt.update({ where: { id: r.id }, data: { fileStatus: "queued", createdAt: new Date(Date.now() - 10 * 60_000) } });
      return r.id;
    });
    const out = await app.get(PaymentsService).reconcile();
    expect(out.expired).toBeGreaterThanOrEqual(1);
    expect(out.receipts).toBeGreaterThanOrEqual(1);
    expect((await statusOf(stale.id)).status).toBe("expired");
    expect(await app.get(FeesService).render(w.A.id, lost)).toEqual({ ready: true });
    const mine = await api.get("/api/v2/my/fees").set(auth(parent));
    expect(mine.body.dues.totals).toMatchObject({ payable: 40000, paid: 40000, due: 0 });
  });
});

describe("fee recovery", () => {
  it("shows the principal collected against due, how old the dues are, by class and month", async () => {
    // Ishaan's family paid the first two terms at the counter
    const c = await api
      .post("/api/v2/fees/receipts")
      .set(auth(admin))
      .send({ studentId: ishaan, instalmentIds: [terms["Term 1"], terms["Term 2"]], amount: 20000, mode: "upi", reference: "UPI-1", paidOn: today() });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect((await api.get("/api/v2/fees/recovery").set(auth(teacher))).status).toBe(403);
    const r = await api.get("/api/v2/fees/recovery").set(auth(principal));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const late = day(-10) < today();
    // what fell due: Terms 1 and 2 for three children (and Term 3 if it is already today)
    const fell = [day(-20), day(-10), day(2)].filter((d) => d <= today()).length;
    expect(r.body.totals).toMatchObject({
      expected: fell * 3 * 10000,
      students: 3,
      yearPayable: 120000,
      yearPaid: 60000,
      defaulters: late ? 1 : 0,
    });
    expect(r.body.totals.outstanding).toBe(r.body.totals.expected - r.body.totals.collected);
    expect(r.body.money).toMatchObject({ today: 60000, receiptsToday: 5, onlineMonth: today() >= `${today().slice(0, 7)}-01` ? 40000 : 0 });
    expect(r.body.modes).toEqual([
      { mode: "upi", amount: 20000, count: 1 },
      { mode: "online", amount: 40000, count: 4 },
    ]);
    expect(r.body.classes).toEqual([expect.objectContaining({ class: expect.objectContaining({ name: "Class 6" }), students: 3 })]);
    expect(r.body.trend.at(-1)).toMatchObject({ month: today().slice(0, 7), collected: 60000 });
    if (late) {
      expect(r.body.ageing.find((b: { key: string }) => b.key === "1-30")).toMatchObject({ amount: 20000, students: 1 });
      expect(r.body.top.map((x: { student: { name: string } }) => x.student.name)).toEqual(["Kavya Singh"]);
    }
  });

  it("reminds families by hand and by the worker, by WhatsApp as the school chose, within the monthly limit", async () => {
    if (day(-10) >= today()) return; // early April: nothing is overdue yet
    await w.db.platform((tx) => tx.school.update({ where: { id: w.A.id }, data: { notify: { fees: { sms: "no_app", whatsapp: "always" } } } }));
    const set = await api
      .put("/api/v2/fees/settings")
      .set(auth(admin))
      .send({
        lateFine: { mode: "none", amount: 0, graceDays: 0, max: 0 },
        reminders: { beforeDays: 3, overdueEvery: 7, overdueMax: 3, perFamilyMonthly: 2 },
        receiptPrefix: "R",
      });
    expect(set.status).toBe(200);

    expect(
      (
        await api
          .post("/api/v2/fees/reminders")
          .set(auth(principal))
          .send({ studentIds: [kavya] })
      ).status,
    ).toBe(403);
    const r = await api
      .post("/api/v2/fees/reminders")
      .set(auth(admin))
      .send({ studentIds: [kavya, aarav] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toEqual({ sent: 1, families: 1, skipped: [{ student: { id: aarav, name: "Aarav Gupta" }, reason: "Nothing is due" }] });

    // the family's inbox, then WhatsApp through the worker's delivery
    const kavyaUser = await w.db.platform((tx) => tx.user.findFirstOrThrow({ where: { phone: kavyaGuardian } }));
    const inbox = await w.db.school(w.A.id, (tx) => tx.notification.findMany({ where: { schoolId: w.A.id, userId: kavyaUser.id, category: "fees" } }));
    expect(inbox.map((n) => [n.title, n.urgent])).toEqual([["Fees overdue: ₹20,000 for Kavya", true]]);
    const job = queued.find((j) => j.kind === "fees")!;
    expect(job.whatsapp).toMatchObject({
      template: "fee_reminder",
      params: ["Kavya Singh", "₹20,000", expect.stringMatching(/^overdue since /), expect.any(String)],
    });
    await app.get(NotifyService).deliver(job);
    const wa = app.get<ConsoleWhatsAppSender>(WHATSAPP_SENDER);
    expect(wa.outbox.filter((m) => m.to === kavyaGuardian).map((m) => m.template)).toEqual(["fee_reminder"]);

    // the morning run: Kavya's overdue stages (once), and Ishaan's Term 3 coming up
    const sent = await app.get(RecoveryService).remindSchool(w.A.id);
    expect(sent).toBe(day(2) > today() ? 2 : 1);
    expect(await app.get(RecoveryService).remindSchool(w.A.id)).toBe(0);
    const rows = await w.db.school(w.A.id, (tx) => tx.feeReminder.findMany({ where: { schoolId: w.A.id }, orderBy: { createdAt: "asc" } }));
    expect(rows.filter((x) => x.studentId === kavya).map((x) => x.kind)).toEqual(["manual", "overdue", "overdue"]);
    if (day(2) > today()) expect(rows.filter((x) => x.studentId === ishaan).map((x) => [x.kind, x.instalmentId])).toEqual([["before", terms["Term 3"]]]);

    // Kavya's family has had two this month: a third is held back
    const third = await api
      .post("/api/v2/fees/reminders")
      .set(auth(admin))
      .send({ studentIds: [kavya] });
    expect(third.body).toEqual({
      sent: 0,
      families: 0,
      skipped: [{ student: { id: kavya, name: "Kavya Singh" }, reason: "Already reminded 2 times in 30 days" }],
    });
    const dues = await api.get(`/api/v2/fees/dues?status=overdue`).set(auth(admin));
    expect(dues.body.rows[0]).toMatchObject({ student: { id: kavya }, lastReminderAt: expect.any(String) });
  });

  it("keeps the office's call notes, with the date promised", async () => {
    const bad = await api
      .post(`/api/v2/fees/students/${kavya}/follow-ups`)
      .set(auth(admin))
      .send({ note: "Will pay", promisedOn: addDays(today(), -1) });
    expect(bad.status).toBe(422);
    const ok = await api
      .post(`/api/v2/fees/students/${kavya}/follow-ups`)
      .set(auth(admin))
      .send({ note: "Mother will pay after the 25th", promisedOn: day(9) > today() ? day(9) : null });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ note: "Mother will pay after the 25th", byName: "Admin A" });
    const f = await api.get(`/api/v2/fees/students/${kavya}`).set(auth(admin));
    expect(f.body.followUps.map((x: { note: string }) => x.note)).toEqual(["Mother will pay after the 25th"]);
    expect((await api.get("/api/v2/fees/dues").set(auth(admin))).body.rows.find((x: { student: { id: string } }) => x.student.id === kavya).followUp.note).toBe(
      "Mother will pay after the 25th",
    );
  });
});
