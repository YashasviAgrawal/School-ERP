import type { INestApplication } from "@nestjs/common";
import { todayIn } from "@erp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "../src/timetable/calendar";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/*
 * Money paid beyond a year's fees: it first pays what is still owed that
 * year; what is left beyond the whole year can be refunded or carried into
 * the next year, where it pays the first instalments.
 */

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let meera = "";
let year = "";
let yearName = "";
let nextYear = "";
let nextName = "";
const receipts: Record<string, string> = {};

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const today = () => todayIn("Asia/Kolkata");
const span = () => {
  const t = today();
  const y = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
  return {
    from: `${y}-04-01`,
    to: `${y + 1}-03-31`,
    next: { from: `${y + 1}-04-01`, to: `${y + 2}-03-31`, name: `${y + 1}-${String((y + 2) % 100).padStart(2, "0")}` },
  };
};
const day = (n: number) => {
  const d = addDays(today(), n);
  return d < span().from ? span().from : d > span().to ? span().to : d;
};

type Credit = {
  paidAhead: number;
  broughtForward: number;
  used: number;
  refunded: number;
  carriedForward: number;
  left: number;
  overdrawn: number;
  from: string[];
};
type Page = {
  dues: { instalments: { id: string; name: string; payable: number; paid: number; credit: number; balance: number }[]; credit: Credit };
  credit: {
    years: { session: { id: string; name: string }; credit: Credit; carryTo: { id: string; name: string } | null }[];
    history: { id: string; kind: string; amount: number; session: string; toSession: string | null; mode: string | null; cancelled: object | null }[];
  };
  can: Record<string, boolean>;
};
const page = async (id = meera): Promise<Page> => {
  const r = await api.get(`/api/v2/fees/students/${id}`).set(auth(admin));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as Page;
};
const yearOf = (p: Page, id: string) => p.credit.years.find((y) => y.session.id === id);
const refund = (body: object, who = admin) =>
  api
    .post(`/api/v2/fees/students/${meera}/refunds`)
    .set(auth(who))
    .send({ sessionId: year, mode: "cash", refundedOn: today(), reason: "Concession given after payment", ...body });
const carry = (body: object) =>
  api
    .post(`/api/v2/fees/students/${meera}/carry`)
    .set(auth(admin))
    .send({ sessionId: year, ...body });
const inbox = () =>
  w.db.school(w.A.id, (tx) =>
    tx.notification.findMany({
      where: { schoolId: w.A.id, userId: w.people.parent.id, category: "fees", data: { path: ["kind"], equals: "fee_credit" } },
      orderBy: { createdAt: "asc" },
      select: { title: true },
    }),
  );

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const six = s.body.classes[0];
  year = s.body.session.id;
  yearName = s.body.session.name;
  const head = await api.post("/api/v2/fees/heads").set(auth(admin)).send({ name: "Tuition" });
  expect(head.status, JSON.stringify(head.body)).toBe(201);
  const tuition = (head.body as { id: string; name: string }[]).find((h) => h.name === "Tuition")!.id;
  const plan = await api
    .put(`/api/v2/fees/plans/${six.id}`)
    .set(auth(admin))
    .send({
      instalments: [
        { name: "Term 1", dueOn: day(-20), amounts: { [tuition]: 10000 } },
        { name: "Term 2", dueOn: day(40), amounts: { [tuition]: 10000 } },
      ],
    });
  expect(plan.status, JSON.stringify(plan.body)).toBe(200);
  expect((await api.post(`/api/v2/fees/plans/${six.id}/publish`).set(auth(admin))).status).toBe(201);
  const st = await api
    .post("/api/v2/students")
    .set(auth(admin))
    .send({
      name: "Meera Joshi",
      sectionId: six.sections[0].id,
      admissionDate: span().from,
      guardians: [{ name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "mother" }],
    });
  expect(st.status, JSON.stringify(st.body)).toBe(201);
  meera = st.body.id;

  // both terms paid in full, then a 20% merit concession on tuition: ₹2,000 paid beyond each term
  const p = await page();
  for (const i of p.dues.instalments) {
    const r = await api
      .post("/api/v2/fees/receipts")
      .set(auth(admin))
      .send({ studentId: meera, instalmentIds: [i.id], amount: 10000, mode: "cash", paidOn: today() });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    receipts[i.name] = r.body.id;
  }
  const merit = await api
    .post("/api/v2/fees/concessions")
    .set(auth(admin))
    .send({ name: "Merit", mode: "percent", value: 20, headIds: [tuition] });
  expect(merit.status, JSON.stringify(merit.body)).toBe(201);
  const meritId = (merit.body as { id: string; name: string }[]).find((c) => c.name === "Merit")!.id;
  const given = await api
    .put(`/api/v2/fees/students/${meera}/concessions`)
    .set(auth(admin))
    .send({ concessionIds: [meritId] });
  expect(given.status, JSON.stringify(given.body)).toBe(200);
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("money paid beyond a year's fees", () => {
  it("shows on the student's fee page as left to refund or carry", async () => {
    const p = await page();
    expect(p.dues.instalments.map((i) => [i.name, i.payable, i.paid, i.balance])).toEqual([
      ["Term 1", 8000, 10000, 0],
      ["Term 2", 8000, 10000, 0],
    ]);
    expect(p.dues.credit).toMatchObject({ left: 4000, refunded: 0, carriedForward: 0, overdrawn: 0 });
    expect(yearOf(p, year)).toMatchObject({ session: { name: yearName }, credit: { paidAhead: 4000, used: 0, left: 4000 }, carryTo: null });
    expect(p.can.refund).toBe(true);
  });

  it("is refunded only by those allowed, never beyond what is left, with the date and cheque checked", async () => {
    expect((await refund({ amount: 500 }, teacher)).status).toBe(403);
    const much = await refund({ amount: 5000 });
    expect(much.status).toBe(422);
    expect(JSON.stringify(much.body)).toContain(`Only ₹4,000 is paid beyond the ${yearName} fees.`);
    expect((await refund({ amount: 500, refundedOn: addDays(today(), 1) })).status).toBe(422);
    expect((await refund({ amount: 500, mode: "cheque" })).status).toBe(422);
    expect((await refund({ amount: 500, reason: "" })).status).toBe(422);
  });

  it("refunds part of it, audited, and tells the family", async () => {
    const r = await refund({ amount: 1500, mode: "upi", reference: "UPI-778812" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const p = r.body as Page;
    expect(yearOf(p, year)?.credit).toMatchObject({ refunded: 1500, left: 2500 });
    expect(p.credit.history[0]).toMatchObject({ kind: "refund", amount: 1500, session: yearName, toSession: null, mode: "upi", cancelled: null });
    // the year's fees stay paid
    expect(p.dues.instalments.every((i) => i.balance === 0)).toBe(true);
    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "fees.refund" }, select: { after: true } }));
    expect(audit?.after).toMatchObject({ amount: 1500, year: yearName, mode: "UPI", reason: "Concession given after payment" });
    expect((await inbox()).map((n) => n.title)).toEqual(["Refund: ₹1,500 for Meera"]);
  });

  it("carries into the next year only once there is one, and the money pays its first instalments", async () => {
    const none = await carry({ amount: 1000 });
    expect(none.status).toBe(422);
    expect(JSON.stringify(none.body)).toContain(`There is no year after ${yearName} yet`);

    // next year, with Meera admitted into it and its fees published: ₹1,200 for Term 1
    const n = span().next;
    await w.db.school(w.A.id, async (tx) => {
      const s = await tx.academicSession.create({
        data: { schoolId: w.A.id, name: n.name, startsOn: new Date(`${n.from}T00:00:00Z`), endsOn: new Date(`${n.to}T00:00:00Z`), status: "upcoming" },
      });
      nextYear = s.id;
      nextName = s.name;
      const k = await tx.schoolClass.create({ data: { schoolId: w.A.id, sessionId: s.id, name: "Class 7", position: 2 } });
      const sec = await tx.section.create({ data: { schoolId: w.A.id, classId: k.id, name: "A" } });
      await tx.enrolment.create({ data: { schoolId: w.A.id, studentId: meera, sessionId: s.id, sectionId: sec.id } });
      const head = await tx.feeHead.findFirstOrThrow({ where: { schoolId: w.A.id, name: "Tuition" } });
      const plan = await tx.feePlan.create({ data: { schoolId: w.A.id, classId: k.id, status: "published", publishedAt: new Date() } });
      const t1 = await tx.feeInstalment.create({
        data: { schoolId: w.A.id, planId: plan.id, name: "Term 1", dueOn: new Date(`${n.from.slice(0, 5)}04-10T00:00:00Z`) },
      });
      await tx.feeAmount.create({ data: { schoolId: w.A.id, instalmentId: t1.id, headId: head.id, amount: 1200 } });
    });

    expect((await carry({ amount: 3000 })).status).toBe(422);
    const r = await carry({ amount: 2000, note: "Into next year's fees" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const p = r.body as Page;
    expect(yearOf(p, year)).toMatchObject({ carryTo: { id: nextYear, name: nextName }, credit: { refunded: 1500, carriedForward: 2000, left: 500 } });
    // in next year: ₹1,200 pays Term 1, ₹800 is left there
    expect(yearOf(p, nextYear)?.credit).toMatchObject({ broughtForward: 2000, used: 1200, left: 800, from: [yearName] });
    expect(p.credit.history[0]).toMatchObject({ kind: "carry", amount: 2000, session: yearName, toSession: nextName });
    const audit = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirst({ where: { schoolId: w.A.id, action: "fees.carry" }, select: { after: true } }));
    expect(audit?.after).toMatchObject({ amount: 2000, from: yearName, to: nextName });
    expect((await inbox()).map((n) => n.title)).toEqual(["Refund: ₹1,500 for Meera", `₹2,000 carried into ${nextName} for Meera`]);
  });

  it("refuses to cancel a receipt whose money was already refunded or carried", async () => {
    const r = await api.post(`/api/v2/fees/receipts/${receipts["Term 2"]}/cancel`).set(auth(admin)).send({ reason: "Cheque bounced" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("CREDIT_SPENT");
    const receipt = await api.get(`/api/v2/fees/receipts/${receipts["Term 2"]}`).set(auth(admin));
    expect(receipt.body.status).toBe("paid");
  });

  it("undoes a carry-over only when the money wasn't used on in the next year", async () => {
    // ₹600 of what reached next year is refunded from there
    const there = await refund({ sessionId: nextYear, amount: 600 });
    expect(there.status, JSON.stringify(there.body)).toBe(201);
    const p = there.body as Page;
    const carryRow = p.credit.history.find((h) => h.kind === "carry")!;
    const refundThere = p.credit.history.find((h) => h.kind === "refund" && h.session === nextName)!;
    const blocked = await api.post(`/api/v2/fees/credits/${carryRow.id}/cancel`).set(auth(admin)).send({ reason: "Family wants it back instead" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain(`of it was refunded or carried on from ${nextName}. Undo that first.`);
    expect((await api.post(`/api/v2/fees/credits/${carryRow.id}/cancel`).set(auth(teacher)).send({ reason: "No" })).status).toBe(403);

    // undo next year's refund first, then the carry-over: the money is back in this year
    expect((await api.post(`/api/v2/fees/credits/${refundThere.id}/cancel`).set(auth(admin)).send({ reason: "Recorded by mistake" })).status).toBe(201);
    const undone = await api.post(`/api/v2/fees/credits/${carryRow.id}/cancel`).set(auth(admin)).send({ reason: "Family wants it back instead" });
    expect(undone.status, JSON.stringify(undone.body)).toBe(201);
    const after = undone.body as Page;
    expect(yearOf(after, year)?.credit).toMatchObject({ carriedForward: 0, left: 2500 });
    expect(after.credit.history.find((h) => h.id === carryRow.id)?.cancelled).toMatchObject({ reason: "Family wants it back instead" });
    expect((await api.post(`/api/v2/fees/credits/${carryRow.id}/cancel`).set(auth(admin)).send({ reason: "Again" })).body.error.code).toBe("ALREADY_CANCELLED");
    const audit = await w.db.school(w.A.id, (tx) =>
      tx.auditLog.findMany({ where: { schoolId: w.A.id, action: "fees.credit_cancel" }, orderBy: { createdAt: "asc" }, select: { after: true } }),
    );
    expect(audit.map((a) => (a.after as { kind: string }).kind)).toEqual(["refund", "carry"]);
  });

  it("lists refunds and carry-overs for the office's books", async () => {
    const all = await api.get(`/api/v2/fees/refunds?from=${today()}&to=${today()}`).set(auth(admin));
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.items.map((i: { kind: string; amount: number; cancelled: object | null }) => [i.kind, i.amount, i.cancelled !== null])).toEqual(
      expect.arrayContaining([
        ["refund", 1500, false],
        ["carry", 2000, true],
        ["refund", 600, true],
      ]),
    );
    expect(all.body.totals).toEqual({ refunded: 1500, carried: 0 });
    expect(all.body.items[0].student).toMatchObject({ id: meera, name: "Meera Joshi" });
    const carries = await api.get("/api/v2/fees/refunds?kind=carry").set(auth(admin));
    expect(carries.body.items.every((i: { kind: string }) => i.kind === "carry")).toBe(true);
    expect((await api.get("/api/v2/fees/refunds").set(auth(teacher))).status).toBe(403);
  });
});
