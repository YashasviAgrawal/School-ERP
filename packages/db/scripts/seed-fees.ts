import { randomBytes } from "node:crypto";
import { DEFAULT_NOTIFY_SETTINGS, DEFAULT_REMINDERS, type LateFineRule, type PayLine, type PaymentMode, fineFor } from "@erp/contracts";
import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Module 10's demo data for St. Anthony's: a year of fees part-way through.
 *
 *   Heads         Tuition fee, Annual charges, Exam fee, and Transport for
 *                 the families who take the bus
 *   Concessions   Sibling (10% of tuition), Staff ward (50%), Merit
 *                 scholarship (Rs 1,500 off each quarter's tuition)
 *   Plans         every class with students: four quarters, due on the 10th
 *                 of April, July, October and January, published
 *   Settings      Rs 10 a day after 5 days (at most Rs 500), reminders 3 days
 *                 before and weekly while overdue, the test gateway on, and
 *                 fee reminders and receipts going by WhatsApp too
 *
 * Most families paid each quarter on time; a few paid the year up front,
 * some paid late with the fine, some are a quarter behind or paid part of
 * it, and a few are far behind (the recovery dashboard's defaulters). Aarav
 * Gupta (the demo parent's son) owes the last quarter that fell due, so his
 * father can pay it in the app; his history has a bounced cheque, a cash
 * receipt and an online payment. In 6 A, Kavya Choudhary is far behind,
 * Kunal Jain a quarter behind (his father promised to pay next week) and
 * Dhruv Rathore paid part of the last quarter. Reminders already sent and
 * a few call notes are there too. Receipts are written without their PDFs: the worker's
 * reconcile job makes them a few minutes after it starts. A school that
 * already has fee heads is left as it is.
 */

const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const at = (d: string, hhmm: string) => new Date(`${d}T${hhmm}:00+05:30`);

/** A steady number in [0, 1) for a key: the same demo every run. */
function steady(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** A time-ordered id for a row written at `ms`, like the database's own. */
function uuid7(ms: number) {
  const b = randomBytes(16);
  b.writeUIntBE(ms, 0, 6);
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const LATE_FINE: LateFineRule = { mode: "per_day", amount: 10, graceDays: 5, max: 500 };
const HEADS = [
  { key: "tuition", name: "Tuition fee", kind: "tuition", applies: "all" },
  { key: "annual", name: "Annual charges", kind: "activity", applies: "all" },
  { key: "exam", name: "Exam fee", kind: "exam", applies: "all" },
  { key: "transport", name: "Transport", kind: "transport", applies: "opted" },
] as const;
type HeadKey = (typeof HEADS)[number]["key"];
const CONCESSIONS = [
  { key: "sibling", name: "Sibling", mode: "percent", value: 10 },
  { key: "staff", name: "Staff ward", mode: "percent", value: 50 },
  { key: "merit", name: "Merit scholarship", mode: "amount", value: 1500 },
] as const;
type ConcessionKey = (typeof CONCESSIONS)[number]["key"];
type Style = "year" | "regular" | "late" | "behind" | "part" | "far";
/** The demo's known families, by admission number. */
const STYLE: Record<string, Style> = { "SA-2026-001": "behind", "SA-2026-003": "far", "SA-2026-004": "behind", "SA-2026-008": "part" };

/** A quarter's heads and amounts for a class; tuition rises with the class. */
function quarters(startYear: number, className: string) {
  const n = Number(className.replace(/\D/g, "")) || 6;
  const tuition = n <= 5 ? 8000 : n <= 8 ? 9000 : n <= 10 ? 10500 : 12000;
  const exam = n >= 9 ? 1500 : 1200;
  const bus = 2500;
  return [
    { name: "April–June", dueOn: `${startYear}-04-10`, amounts: { tuition, annual: 4500, transport: bus } },
    { name: "July–September", dueOn: `${startYear}-07-10`, amounts: { tuition, exam, transport: bus } },
    { name: "October–December", dueOn: `${startYear}-10-10`, amounts: { tuition, transport: bus } },
    { name: "January–March", dueOn: `${startYear + 1}-01-10`, amounts: { tuition, exam, transport: bus } },
  ] satisfies { name: string; dueOn: string; amounts: Partial<Record<HeadKey, number>> }[];
}

type Inst = { id: string; name: string; dueOn: string; lines: { headId: string; amount: number }[] };
type Payer = { userId: string; name: string };
type Receipt = {
  id: string;
  studentId: string;
  paidOn: string;
  time: string;
  mode: PaymentMode;
  lines: PayLine[];
  payer: Payer | null;
  cancel?: { on: string; reason: string };
};

export async function seedFees() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true, notify: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.feeHead.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const startYear = Number(year.startsOn.toISOString().slice(0, 4));
        const startsOn = year.startsOn.toISOString().slice(0, 10);

        const member = async (email: string) => {
          const m = await tx.membership.findFirst({ where: { schoolId, user: { email } }, select: { id: true, user: { select: { name: true } } } });
          return m ? { id: m.id, name: m.user.name } : null;
        };
        const admin = await member("admin@stanthony.test");
        const accounts = (await member("accounts@stanthony.test")) ?? admin;
        const principal = await member("principal@stanthony.test");
        if (!admin || !accounts || !principal) return null;

        // ---- settings: the late fine, reminders, the test gateway, WhatsApp for fees
        await tx.feeSettings.upsert({
          where: { schoolId },
          create: { schoolId, lateFine: LATE_FINE, reminders: DEFAULT_REMINDERS, gateway: "test", updatedByName: admin.name },
          update: { lateFine: LATE_FINE, reminders: DEFAULT_REMINDERS, gateway: "test", updatedByName: admin.name },
        });

        // ---- heads and concessions
        const heads = {} as Record<HeadKey, string>;
        for (const [position, h] of HEADS.entries()) {
          const row = await tx.feeHead.create({ data: { schoolId, name: h.name, kind: h.kind, applies: h.applies, position }, select: { id: true } });
          heads[h.key] = row.id;
        }
        const concessions = {} as Record<ConcessionKey, { id: string; mode: "percent" | "amount"; value: number }>;
        for (const c of CONCESSIONS) {
          const row = await tx.feeConcession.create({
            data: { schoolId, name: c.name, mode: c.mode, value: c.value, headIds: [heads.tuition] },
            select: { id: true },
          });
          concessions[c.key] = { id: row.id, mode: c.mode, value: c.value };
        }

        // ---- the students this year, their classes and parents
        const enrolments = await tx.enrolment.findMany({
          where: { schoolId, sessionId: year.id, status: { not: "left" }, student: { status: "active" } },
          orderBy: { student: { admissionNo: "asc" } },
          select: {
            section: { select: { classId: true, class: { select: { name: true } } } },
            student: {
              select: {
                id: true,
                name: true,
                admissionNo: true,
                admissionDate: true,
                guardians: { orderBy: { primary: "desc" }, select: { userId: true, user: { select: { name: true, phone: true } } } },
              },
            },
          },
        });
        const classes = new Map<string, string>();
        for (const e of enrolments) classes.set(e.section.classId, e.section.class.name);

        // ---- a published plan for each class
        const plans = new Map<string, Inst[]>();
        for (const [classId, className] of classes) {
          const plan = await tx.feePlan.create({
            data: { schoolId, classId, status: "published", publishedAt: at(`${startYear}-03-20`, "11:00"), publishedByName: admin.name },
            select: { id: true },
          });
          const list: Inst[] = [];
          for (const [position, q] of quarters(startYear, className).entries()) {
            const inst = await tx.feeInstalment.create({
              data: { schoolId, planId: plan.id, name: q.name, dueOn: day(q.dueOn), position },
              select: { id: true },
            });
            const lines = Object.entries(q.amounts).map(([k, amount]) => ({ headId: heads[k as HeadKey], amount }));
            await tx.feeAmount.createMany({ data: lines.map((l) => ({ schoolId, instalmentId: inst.id, ...l })) });
            list.push({ id: inst.id, name: q.name, dueOn: q.dueOn, lines });
          }
          plans.set(classId, list);
        }

        // ---- each family: the bus, a concession, and how they pay
        const receipts: Receipt[] = [];
        const owing: { studentId: string; admissionNo: string; guardians: number; insts: Inst[]; payable: (i: Inst) => number }[] = [];
        const waivers: { studentId: string; instalmentId: string; amount: number }[] = [];
        let opted = 0;
        let granted = 0;
        for (const e of enrolments) {
          const s = e.student;
          const insts = plans.get(e.section.classId) ?? [];
          const key = s.admissionNo;
          const aarav = key === "SA-2026-001";
          const bus = aarav || steady(`${key}:bus`) < 0.4;
          if (bus) {
            await tx.feeStudentHead.create({ data: { schoolId, sessionId: year.id, studentId: s.id, headId: heads.transport, addedByName: admin.name } });
            opted += 1;
          }
          const c = steady(`${key}:concession`);
          const concession = aarav ? null : c < 0.07 ? concessions.sibling : c < 0.1 ? concessions.staff : c < 0.14 ? concessions.merit : null;
          if (concession) {
            await tx.feeStudentConcession.create({
              data: { schoolId, sessionId: year.id, studentId: s.id, concessionId: concession.id, grantedByName: principal.name },
            });
            granted += 1;
          }
          // what they owe on an instalment, head by head, after the concession (as the dues engine works it out)
          const linesOf = (i: Inst): PayLine[] =>
            i.lines
              .filter((l) => l.headId !== heads.transport || bus)
              .map((l) => {
                let off = 0;
                if (concession && l.headId === heads.tuition)
                  off = Math.min(l.amount, concession.mode === "percent" ? Math.round((l.amount * concession.value) / 100) : concession.value);
                return { instalmentId: i.id, headId: l.headId, amount: l.amount - off };
              })
              .filter((l) => l.amount > 0);
          const payable = (i: Inst) => linesOf(i).reduce((n, l) => n + l.amount, 0);
          // someone who joined during the year: left to the office
          const joined = s.admissionDate?.toISOString().slice(0, 10) ?? null;
          if (joined && joined > startsOn) continue;

          const parent = s.guardians[0] ? { userId: s.guardians[0].userId, name: s.guardians[0].user.name } : null;
          const pick = (n: number): PaymentMode => {
            const r = steady(`${key}:mode:${n}`);
            if (parent && r < 0.25) return "online";
            return r < 0.55 ? "cash" : r < 0.75 ? "upi" : r < 0.9 ? "cheque" : "card";
          };
          const pay = (paidOn: string, lines: PayLine[], n: number, mode = pick(n)) => {
            if (paidOn > today || !lines.length) return;
            const minute = 10 + Math.floor(steady(`${key}:t:${n}`) * 300);
            let time = `${String(9 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
            if (paidOn === today) {
              // a payment today came in before now (none at all very early in the day)
              const latest = new Date(Date.now() - 10 * 60_000);
              if (at(paidOn, time) > latest) {
                const ist = new Date(latest.getTime() + IST_MS).toISOString();
                if (ist.slice(0, 10) !== today) return;
                time = ist.slice(11, 16);
              }
            }
            receipts.push({ id: "", studentId: s.id, paidOn, time, mode, lines, payer: mode === "online" ? parent : null });
          };
          const withFine = (i: Inst, paidOn: string) => {
            const f = fineFor(LATE_FINE, i.dueOn, paidOn).amount;
            return f > 0 ? [...linesOf(i), { instalmentId: i.id, headId: null, amount: f }] : linesOf(i);
          };
          const past = insts.filter((i) => i.dueOn <= today);
          const b = steady(`${key}:pays`);
          const style: Style = STYLE[key] ?? (b < 0.12 ? "year" : b < 0.55 ? "regular" : b < 0.65 ? "late" : b < 0.8 ? "behind" : b < 0.88 ? "part" : "far");

          if (aarav && past.length >= 1) {
            // a bounced cheque for the first quarter, paid again in cash with the fine; then online
            const q1 = past[0]!;
            const cheque = { id: "", studentId: s.id, paidOn: addDays(q1.dueOn, -2), time: "11:20", mode: "cheque" as const, lines: linesOf(q1), payer: null };
            receipts.push({ ...cheque, cancel: { on: addDays(q1.dueOn, 6), reason: "Cheque returned unpaid by the bank" } });
            pay(addDays(q1.dueOn, 7), withFine(q1, addDays(q1.dueOn, 7)), 1, "cash");
            past.slice(1, -1).forEach((i, n) => pay(addDays(i.dueOn, -3), linesOf(i), n + 2, "online"));
          } else if (style === "year" && insts.length) {
            const on = addDays(insts[0]!.dueOn, -5);
            pay(on, insts.flatMap(linesOf), 0, pick(0) === "online" ? "online" : "cheque");
          } else {
            const paid = style === "regular" || style === "late" ? past : style === "far" ? (b < 0.96 ? past.slice(0, 1) : []) : past.slice(0, -1);
            paid.forEach((i, n) => {
              const early = Math.floor(steady(`${key}:early:${n}`) * 9) - 4; // 4 days late (within the grace) to 4 days early
              if (style === "late" && n === 1) {
                const on = addDays(i.dueOn, 9 + Math.floor(steady(`${key}:late`) * 14));
                pay(on, withFine(i, on), n);
              } else pay(addDays(i.dueOn, -early), linesOf(i), n);
            });
            if (style === "part" && past.length) {
              // half the last quarter's tuition, the rest still to come
              const last = past[past.length - 1]!;
              const tuition = linesOf(last).find((l) => l.headId === heads.tuition);
              if (tuition) pay(addDays(last.dueOn, 3), [{ ...tuition, amount: Math.round(tuition.amount / 200) * 100 }], 9);
            }
            // a few careful families have paid the coming quarter already, some of them today
            const next = insts.find((i) => i.dueOn > today);
            if (style === "regular" && next && daysBetween(today, next.dueOn) <= 30 && steady(`${key}:ahead`) < 0.35) {
              pay(steady(`${key}:today`) < 0.4 ? today : addDays(today, -1 - Math.floor(steady(`${key}:ago`) * 12)), linesOf(next), 8);
            }
          }
          const behind = style === "behind" || style === "part" || style === "far";
          if (behind) owing.push({ studentId: s.id, admissionNo: key, guardians: s.guardians.filter((g) => g.user.phone).length, insts: past, payable });
          // the principal let one family's fine go
          if (style === "behind" && !aarav && !waivers.length && past.length)
            waivers.push({ studentId: s.id, instalmentId: past[past.length - 1]!.id, amount: 500 });
        }

        // ---- receipts, numbered in the order they came in
        receipts.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.time.localeCompare(b.time));
        const prefix = `R/${year.name}/`;
        let total = 0;
        for (const [n, r] of receipts.entries()) {
          const when = at(r.paidOn, r.time);
          r.id = uuid7(when.getTime());
          const amount = r.lines.reduce((x, l) => x + l.amount, 0);
          const online = r.mode === "online" && r.payer;
          const paymentId = `test_pay_${randomBytes(9).toString("base64url")}`;
          await tx.feeReceipt.create({
            data: {
              id: r.id,
              schoolId,
              sessionId: year.id,
              studentId: r.studentId,
              number: `${prefix}${String(n + 1).padStart(5, "0")}`,
              amount,
              mode: r.mode,
              reference: online
                ? paymentId
                : r.mode === "cheque"
                  ? `${String(400000 + Math.floor(steady(`${r.id}:c`) * 99999))}, ${["SBI", "HDFC Bank", "ICICI Bank", "Bank of Baroda"][n % 4]}`
                  : r.mode === "upi"
                    ? `${String(Math.floor(steady(`${r.id}:u`) * 1e12)).padStart(12, "6")}`
                    : r.mode === "card"
                      ? `XXXX-${String(1000 + Math.floor(steady(`${r.id}:k`) * 8999))}`
                      : null,
              paidOn: day(r.paidOn),
              source: online ? "online" : "counter",
              collectedBy: online ? null : accounts.id,
              collectedByName: online ? r.payer!.name : accounts.name,
              status: r.cancel ? "cancelled" : "paid",
              cancelledAt: r.cancel ? at(r.cancel.on, "12:15") : null,
              cancelledByName: r.cancel ? accounts.name : null,
              cancelReason: r.cancel?.reason ?? null,
              createdAt: when,
            },
          });
          await tx.feeReceiptLine.createMany({ data: r.lines.map((l) => ({ schoolId, receiptId: r.id, ...l })) });
          if (online) {
            const opened = new Date(when.getTime() - 4 * 60_000);
            await tx.feeOrder.create({
              data: {
                id: uuid7(opened.getTime()),
                schoolId,
                sessionId: year.id,
                studentId: r.studentId,
                userId: r.payer!.userId,
                userName: r.payer!.name,
                amount,
                lines: r.lines,
                provider: "test",
                providerOrderId: `test_order_${randomBytes(9).toString("base64url")}`,
                providerPaymentId: paymentId,
                status: "paid",
                receiptId: r.id,
                expiresAt: new Date(opened.getTime() + 30 * 60_000),
                paidAt: when,
                createdAt: opened,
              },
            });
          }
          if (!r.cancel) total += amount;
        }
        await tx.numberSeries.upsert({
          where: { schoolId_key: { schoolId, key: `receipt:${year.name}` } },
          create: { schoolId, key: `receipt:${year.name}`, next: receipts.length + 1 },
          update: { next: receipts.length + 1 },
        });
        for (const w of waivers)
          await tx.feeWaiver.create({
            data: {
              schoolId,
              ...w,
              reason: "Father in hospital this month; the principal agreed",
              waivedByName: principal.name,
              createdAt: at(addDays(today, -6), "13:05"),
            },
          });

        // ---- the reminders the worker already sent (overdue: day 1, 8 and 15), a few by hand, and call notes
        let reminders = 0;
        const owed = new Map<string, number>();
        for (const o of owing) {
          const paidFor = new Map<string, number>();
          for (const r of receipts)
            if (r.studentId === o.studentId && !r.cancel)
              for (const l of r.lines) if (l.headId) paidFor.set(l.instalmentId, (paidFor.get(l.instalmentId) ?? 0) + l.amount);
          for (const i of o.insts) {
            const balance = o.payable(i) - (paidFor.get(i.id) ?? 0);
            if (balance <= 0 || i.dueOn >= today) continue;
            owed.set(o.studentId, (owed.get(o.studentId) ?? 0) + balance);
            const late = daysBetween(i.dueOn, today);
            const stages = Math.min(DEFAULT_REMINDERS.overdueMax, 1 + Math.floor((late - 1) / DEFAULT_REMINDERS.overdueEvery));
            for (let stage = 1; stage <= stages; stage++) {
              await tx.feeReminder.create({
                data: {
                  schoolId,
                  studentId: o.studentId,
                  instalmentId: i.id,
                  kind: "overdue",
                  stage,
                  amount: balance,
                  sentTo: o.guardians,
                  createdAt: at(addDays(i.dueOn, 1 + (stage - 1) * DEFAULT_REMINDERS.overdueEvery), "10:00"),
                },
              });
              reminders += 1;
            }
          }
        }
        const family = (admissionNo: string) => owing.find((o) => o.admissionNo === admissionNo && owed.has(o.studentId));
        for (const admissionNo of ["SA-2026-003", "SA-2026-004"]) {
          const o = family(admissionNo);
          if (!o) continue;
          await tx.feeReminder.create({
            data: {
              schoolId,
              studentId: o.studentId,
              kind: "manual",
              amount: owed.get(o.studentId)!,
              sentTo: o.guardians,
              sentByName: accounts.name,
              createdAt: at(addDays(today, -2), "16:40"),
            },
          });
          reminders += 1;
        }
        const monthEnd = addDays(`${addDays(`${today.slice(0, 8)}01`, 32).slice(0, 8)}01`, -1);
        const notes: [string, string, string | null, number][] = [
          ["SA-2026-004", "Spoke to his father. He will pay the October quarter once his salary comes in.", addDays(today, 7), 1],
          ["SA-2026-003", "Called twice, no answer. Will try the mother's number tomorrow.", null, 3],
          ["SA-2026-008", "Mother came to the office and asked for time till the month end.", monthEnd, 5],
        ];
        let calls = 0;
        for (const [admissionNo, note, promisedOn, ago] of notes) {
          const o = family(admissionNo);
          if (!o) continue;
          await tx.feeFollowUp.create({
            data: {
              schoolId,
              studentId: o.studentId,
              note,
              promisedOn: promisedOn ? day(promisedOn) : null,
              byName: accounts.name,
              createdAt: at(addDays(today, -ago), "15:20"),
            },
          });
          calls += 1;
        }
        return { plans: plans.size, receipts: receipts.length, total, behind: owing.length, opted, granted, reminders, calls };
      },
      { timeoutMs: 120_000 },
    );
    if (made) {
      // fee reminders and receipts go by WhatsApp too
      const notify = { ...DEFAULT_NOTIFY_SETTINGS, ...((school.notify ?? {}) as object) };
      await db.platform((tx) =>
        tx.school.update({
          where: { id: schoolId },
          data: { notify: { ...notify, fees: { sms: "no_app", whatsapp: "always" }, receipt: { sms: "never", whatsapp: "always" } } },
        }),
      );
    }
    console.log(
      made === null
        ? "STANTHONY: fees already set up, left as they are"
        : `STANTHONY: fees for ${made.plans} classes; ${made.receipts} receipts (Rs ${made.total.toLocaleString("en-IN")}), ${made.behind} families behind, ${made.opted} on the bus, ${made.granted} concessions, ${made.reminders} reminders and ${made.calls} call notes`,
    );
  } finally {
    await db.disconnect();
  }
}
