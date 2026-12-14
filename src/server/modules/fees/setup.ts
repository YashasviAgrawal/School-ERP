import { and, asc, count, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { notify } from "@/server/core/notifications";
import { isISODate } from "@/lib/dates";
import { feeAudit, need, rupees, type FeeActor } from "./common";
import {
  feeAmounts,
  feeConcessions,
  feeHeads,
  feeInstalments,
  feePaymentLines,
  feePayments,
  feeStructures,
  feeStudentConcessions,
  feeStudentHeads,
  FEE_HEAD_APPLIES,
  FEE_HEAD_KINDS,
} from "./schema";

const MAX_AMOUNT = 10_000_000;

/* ------------------------------------------------------------------ heads */

/** Doc: "fee heads (tuition, transport, admission, exam, late fine)". A school starts with these. */
export const DEFAULT_HEADS = [
  { name: "Tuition fee", kind: "tuition", applies: "all" },
  { name: "Admission fee", kind: "admission", applies: "new_admissions" },
  { name: "Exam fee", kind: "exam", applies: "all" },
  { name: "Transport fee", kind: "transport", applies: "opted" },
  { name: "Late fine", kind: "late_fine", applies: "all" },
] as const;

export async function listHeads(tx: Tx, schoolId: string, opts: { withArchived?: boolean } = {}) {
  const read = () => tx.select().from(feeHeads).where(eq(feeHeads.schoolId, schoolId)).orderBy(asc(feeHeads.sortOrder), asc(feeHeads.name));
  let rows = await read();
  if (!rows.length) {
    await tx
      .insert(feeHeads)
      .values(DEFAULT_HEADS.map((h, i) => ({ schoolId, ...h, sortOrder: (i + 1) * 10 })))
      .onConflictDoNothing();
    rows = await read();
  }
  return opts.withArchived ? rows : rows.filter((h) => !h.archivedAt);
}
export type FeeHead = Awaited<ReturnType<typeof listHeads>>[number];

/** The school's late-fine head (receipts put fines under it). */
export async function fineHeadId(tx: Tx, schoolId: string) {
  const heads = await listHeads(tx, schoolId, { withArchived: true });
  const h = heads.find((x) => x.kind === "late_fine");
  if (h) return h.id;
  const [row] = await tx.insert(feeHeads).values({ schoolId, name: "Late fine", kind: "late_fine", applies: "all", sortOrder: 1000 }).returning();
  return row.id;
}

export const headInput = z.object({
  name: z.string().trim().min(2, "Name the fee head.").max(60),
  kind: z.enum(FEE_HEAD_KINDS).refine((k) => k !== "late_fine", "The late fine is worked out by the system."),
  applies: z.enum(FEE_HEAD_APPLIES),
});
export type HeadInput = z.input<typeof headInput>;

export async function saveHead(tx: Tx, a: FeeActor, id: string | null, raw: HeadInput) {
  need(a, "fees.manage", "change fee heads");
  const input = parseInput(headInput, raw);
  const [dup] = await tx
    .select({ id: feeHeads.id })
    .from(feeHeads)
    .where(and(eq(feeHeads.schoolId, a.schoolId), sql`lower(${feeHeads.name}) = lower(${input.name})`, id ? ne(feeHeads.id, id) : undefined));
  if (dup) throw Errors.conflict("NAME_TAKEN", `There is already a fee head called ${input.name}.`);
  if (id) {
    const [before] = await tx.select().from(feeHeads).where(and(eq(feeHeads.schoolId, a.schoolId), eq(feeHeads.id, id)));
    if (!before) throw Errors.notFound("Fee head");
    if (before.kind === "late_fine") throw Errors.validation("The late fine is set under Settings.");
    const [row] = await tx.update(feeHeads).set(input).where(eq(feeHeads.id, id)).returning();
    await feeAudit(tx, a, "admin", "fees.head_updated", "fee_head", id, `Changed fee head ${row.name}`, { before: { name: before.name, kind: before.kind, applies: before.applies }, after: input });
    return row;
  }
  const [{ top }] = await tx.select({ top: max(feeHeads.sortOrder) }).from(feeHeads).where(eq(feeHeads.schoolId, a.schoolId));
  const [row] = await tx
    .insert(feeHeads)
    .values({ schoolId: a.schoolId, ...input, sortOrder: (top ?? 0) + 10 })
    .returning();
  await feeAudit(tx, a, "admin", "fees.head_created", "fee_head", row.id, `Added fee head ${row.name}`, { after: input });
  return row;
}

export async function archiveHead(tx: Tx, a: FeeActor, id: string, archived: boolean) {
  need(a, "fees.manage", "change fee heads");
  const [h] = await tx.select().from(feeHeads).where(and(eq(feeHeads.schoolId, a.schoolId), eq(feeHeads.id, id)));
  if (!h) throw Errors.notFound("Fee head");
  if (h.kind === "late_fine") throw Errors.validation("The late fine can be turned off under Settings instead.");
  await tx.update(feeHeads).set({ archivedAt: archived ? new Date() : null }).where(eq(feeHeads.id, id));
  await feeAudit(tx, a, "admin", archived ? "fees.head_archived" : "fees.head_restored", "fee_head", id, `${archived ? "Retired" : "Brought back"} fee head ${h.name}`);
  return { ok: true };
}

/* ------------------------------------------------------------- structures */

async function sessionOf(tx: Tx, schoolId: string, sessionId: string) {
  const [s] = await tx.select().from(academicSessions).where(and(eq(academicSessions.schoolId, schoolId), eq(academicSessions.id, sessionId)));
  if (!s) throw Errors.notFound("Session");
  return s;
}

async function classOf(tx: Tx, schoolId: string, classId: string) {
  const [c] = await tx.select().from(classes).where(and(eq(classes.schoolId, schoolId), eq(classes.id, classId)));
  if (!c) throw Errors.notFound("Class");
  return c;
}

/** Every class with its structure for the session, and what a regular student pays in the year. */
export async function listStructures(tx: Tx, schoolId: string, sessionId: string) {
  const [cls, structs, heads] = await Promise.all([
    tx.select().from(classes).where(eq(classes.schoolId, schoolId)).orderBy(asc(classes.displayOrder), asc(classes.name)),
    tx.select().from(feeStructures).where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.sessionId, sessionId))),
    listHeads(tx, schoolId, { withArchived: true }),
  ]);
  const ids = structs.map((s) => s.id);
  const [insts, amounts, pupils] = await Promise.all([
    ids.length ? tx.select({ structureId: feeInstalments.structureId, n: count() }).from(feeInstalments).where(inArray(feeInstalments.structureId, ids)).groupBy(feeInstalments.structureId) : [],
    ids.length ? tx.select().from(feeAmounts).where(inArray(feeAmounts.structureId, ids)) : [],
    tx
      .select({ classId: sections.classId, n: count() })
      .from(enrollments)
      .innerJoin(sections, eq(sections.id, enrollments.sectionId))
      .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")))
      .groupBy(sections.classId),
  ]);
  const headBy = new Map(heads.map((h) => [h.id, h]));
  const byClass = new Map(structs.map((s) => [s.classId, s]));
  const nInst = new Map(insts.map((i) => [i.structureId, i.n]));
  const nPupils = new Map(pupils.map((p) => [p.classId, p.n]));
  return cls.map((c) => {
    const s = byClass.get(c.id) ?? null;
    const mine = s ? amounts.filter((a) => a.structureId === s.id) : [];
    // a returning student's year: heads for everyone (not admission, not added-on heads)
    const year = mine.filter((a) => headBy.get(a.headId)?.applies === "all").reduce((t, a) => t + a.amount, 0);
    return {
      classId: c.id,
      className: c.name,
      students: nPupils.get(c.id) ?? 0,
      structure: s ? { id: s.id, status: s.status, publishedAt: s.publishedAt, instalments: nInst.get(s.id) ?? 0, yearTotal: year, updatedAt: s.updatedAt } : null,
    };
  });
}

/** What students have paid against each cell of a structure (the most any one student paid). */
async function paidCells(tx: Tx, structureId: string) {
  const rows = await tx.execute<{ instalment_id: string; head_id: string; most: number }>(sql`
    select t.instalment_id, t.head_id, max(t.total)::int as most
    from (
      select l.instalment_id, l.head_id, p.student_id, sum(l.amount) as total
      from fee_payment_lines l
      join fee_payments p on p.id = l.payment_id and p.status = 'paid'
      join fee_instalments i on i.id = l.instalment_id
      where i.structure_id = ${structureId}
      group by l.instalment_id, l.head_id, p.student_id
    ) t
    group by t.instalment_id, t.head_id`);
  return new Map(rows.map((r) => [`${r.instalment_id}:${r.head_id}`, Number(r.most)]));
}

async function paidInstalments(tx: Tx, structureId: string) {
  const rows = await tx
    .selectDistinct({ id: feePaymentLines.instalmentId })
    .from(feePaymentLines)
    .innerJoin(feeInstalments, eq(feeInstalments.id, feePaymentLines.instalmentId))
    .where(eq(feeInstalments.structureId, structureId));
  return new Set(rows.map((r) => r.id));
}

export async function getStructure(tx: Tx, schoolId: string, sessionId: string, classId: string) {
  const [session, klass, heads] = await Promise.all([sessionOf(tx, schoolId, sessionId), classOf(tx, schoolId, classId), listHeads(tx, schoolId, { withArchived: true })]);
  const [structure] = await tx.select().from(feeStructures).where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.sessionId, sessionId), eq(feeStructures.classId, classId)));
  const insts = structure ? await tx.select().from(feeInstalments).where(eq(feeInstalments.structureId, structure.id)).orderBy(asc(feeInstalments.dueDate), asc(feeInstalments.sortOrder)) : [];
  const amounts = structure ? await tx.select().from(feeAmounts).where(eq(feeAmounts.structureId, structure.id)) : [];
  const paid = structure ? await paidCells(tx, structure.id) : new Map<string, number>();
  const used = new Set(amounts.map((a) => a.headId));
  return {
    session,
    klass,
    structure: structure ?? null,
    instalments: insts,
    amounts,
    // heads in use stay on the grid even after they are retired
    heads: heads.filter((h) => h.kind !== "late_fine" && (!h.archivedAt || used.has(h.id))),
    paid: Object.fromEntries(paid),
  };
}

const structureInput = z.object({
  instalments: z
    .array(
      z.object({
        id: z.string().uuid().nullish(),
        key: z.string().min(1).max(40),
        name: z.string().trim().min(1, "Name each instalment.").max(40),
        dueDate: z.string().refine((v) => isISODate(v), "Pick a due date for each instalment."),
      }),
    )
    .min(1, "Add at least one instalment.")
    .max(24, "At most 24 instalments."),
  amounts: z
    .array(z.object({ key: z.string().min(1).max(40), headId: z.string().uuid(), amount: z.number().int("Amounts are in whole rupees.").min(0).max(MAX_AMOUNT) }))
    .max(24 * 40),
  note: z.string().trim().max(500).nullish(),
});
export type StructureInput = z.input<typeof structureInput>;

/** Save the grid. A published structure can still change, but never below what a student has already paid. */
export async function saveStructure(tx: Tx, a: FeeActor, sessionId: string, classId: string, raw: StructureInput) {
  need(a, "fees.manage", "change fee structures");
  const input = parseInput(structureInput, raw);
  const session = await sessionOf(tx, a.schoolId, sessionId);
  const klass = await classOf(tx, a.schoolId, classId);
  const names = new Set<string>();
  for (const i of input.instalments) {
    const k = i.name.toLowerCase();
    if (names.has(k)) throw Errors.validation(`Two instalments are called ${i.name}.`);
    names.add(k);
    if (i.dueDate < session.startDate || i.dueDate > session.endDate) throw Errors.validation(`${i.name} is due outside the ${session.name} session.`);
  }
  const heads = await listHeads(tx, a.schoolId, { withArchived: true });
  const headBy = new Map(heads.map((h) => [h.id, h]));
  const keys = new Set(input.instalments.map((i) => i.key));
  for (const x of input.amounts) {
    const h = headBy.get(x.headId);
    if (!h || h.kind === "late_fine") throw Errors.validation("Pick a fee head for every row.");
    if (!keys.has(x.key)) throw Errors.validation("An amount belongs to an instalment that is not there.");
  }

  let [structure] = await tx.select().from(feeStructures).where(and(eq(feeStructures.schoolId, a.schoolId), eq(feeStructures.sessionId, sessionId), eq(feeStructures.classId, classId)));
  const before = structure ? await getStructure(tx, a.schoolId, sessionId, classId) : null;
  if (!structure) [structure] = await tx.insert(feeStructures).values({ schoolId: a.schoolId, sessionId, classId, note: input.note ?? null }).returning();
  else await tx.update(feeStructures).set({ note: input.note ?? null, updatedAt: new Date() }).where(eq(feeStructures.id, structure.id));

  const existing = await tx.select().from(feeInstalments).where(eq(feeInstalments.structureId, structure.id));
  const existingIds = new Set(existing.map((i) => i.id));
  const keep = new Set(input.instalments.map((i) => i.id).filter((x): x is string => !!x && existingIds.has(x)));
  const withPayments = await paidInstalments(tx, structure.id);
  for (const i of existing) {
    if (!keep.has(i.id) && withPayments.has(i.id)) throw Errors.conflict("INSTALMENT_PAID", `${i.name} already has payments, so it can't be removed. Rename it or change its date instead.`);
  }
  // amounts may not drop below what a student has already paid for that cell
  const paid = await paidCells(tx, structure.id);
  const idByKey = new Map<string, string>();
  for (const [n, i] of input.instalments.entries()) {
    if (i.id && keep.has(i.id)) {
      await tx.update(feeInstalments).set({ name: i.name, dueDate: i.dueDate, sortOrder: n }).where(eq(feeInstalments.id, i.id));
      idByKey.set(i.key, i.id);
    } else {
      const [row] = await tx.insert(feeInstalments).values({ schoolId: a.schoolId, structureId: structure.id, name: i.name, dueDate: i.dueDate, sortOrder: n }).returning();
      idByKey.set(i.key, row.id);
    }
  }
  const cells = new Map<string, number>();
  for (const x of input.amounts) {
    const instId = idByKey.get(x.key)!;
    if (x.amount > 0) cells.set(`${instId}:${x.headId}`, x.amount);
  }
  for (const [cell, most] of paid) {
    const now = cells.get(cell) ?? 0;
    const [instId, headId] = cell.split(":");
    const h = headBy.get(headId);
    // an added-on head (transport) can be priced per student, so its cell is not the ceiling
    if (h?.applies === "opted") continue;
    if (now < most) {
      const inst = input.instalments.find((i) => idByKey.get(i.key) === instId);
      throw Errors.conflict("AMOUNT_BELOW_PAID", `${h?.name ?? "A fee"} in ${inst?.name ?? "an instalment"} can't go below ${rupees(most)}: a student has already paid that much.`);
    }
  }
  const drop = existing.filter((i) => !keep.has(i.id)).map((i) => i.id);
  await tx.delete(feeAmounts).where(eq(feeAmounts.structureId, structure.id));
  if (drop.length) await tx.delete(feeInstalments).where(inArray(feeInstalments.id, drop));
  if (cells.size)
    await tx.insert(feeAmounts).values(
      [...cells].map(([cell, amount]) => {
        const [instalmentId, headId] = cell.split(":");
        return { schoolId: a.schoolId, structureId: structure.id, instalmentId, headId, amount };
      }),
    );
  const total = [...cells.values()].reduce((s, n) => s + n, 0);
  await feeAudit(tx, a, "admin", "fees.structure_saved", "fee_structure", structure.id, `Saved the ${klass.name} fee structure for ${session.name} (${input.instalments.length} instalments, ${rupees(total)} in all)`, {
    before: before ? { instalments: before.instalments.map((i) => ({ name: i.name, dueDate: i.dueDate })), total: before.amounts.reduce((s, x) => s + x.amount, 0) } : undefined,
    after: { instalments: input.instalments.map((i) => ({ name: i.name, dueDate: i.dueDate })), total },
  });
  return { id: structure.id, status: structure.status };
}

/** Parents see a class's fees once its structure is published; the first time, they are told. */
export async function publishStructure(tx: Tx, a: FeeActor, sessionId: string, classId: string) {
  need(a, "fees.manage", "publish fee structures");
  const s = await getStructure(tx, a.schoolId, sessionId, classId);
  if (!s.structure) throw Errors.notFound("Fee structure");
  if (s.structure.status === "published") return { ok: true, told: 0 };
  if (!s.amounts.length) throw Errors.validation("Put in at least one amount before publishing.");
  const first = !s.structure.publishedAt;
  await tx.update(feeStructures).set({ status: "published", publishedAt: s.structure.publishedAt ?? new Date(), publishedBy: a.userId, updatedAt: new Date() }).where(eq(feeStructures.id, s.structure.id));
  await feeAudit(tx, a, "admin", "fees.structure_published", "fee_structure", s.structure.id, `Published the ${s.klass.name} fee structure for ${s.session.name}`);
  let told = 0;
  if (first && s.session.status !== "closed") {
    const parents = await tx
      .select({ userId: guardianLinks.userId, studentId: guardianLinks.studentId, firstName: students.firstName })
      .from(enrollments)
      .innerJoin(sections, eq(sections.id, enrollments.sectionId))
      .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, enrollments.studentId), eq(guardianLinks.active, true)))
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(eq(enrollments.schoolId, a.schoolId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active"), eq(sections.classId, classId), isNull(students.deletedAt)));
    if (parents.length) {
      await notify(tx, a.schoolId, parents.map((p) => ({ userId: p.userId, studentId: p.studentId })), {
        audience: "family",
        type: "fees.structure",
        title: `${s.klass.name} fees for ${s.session.name}`,
        body: `The instalments and due dates are in the app, under Fees.`,
        hi: { title: `${s.session.name} की फ़ीस: ${s.klass.name}`, body: "किस्तें और अंतिम तिथियाँ ऐप में फ़ीस के अंदर हैं।" },
        tone: "info",
        link: "/family/fees",
      });
      told = new Set(parents.map((p) => p.userId)).size;
    }
  }
  return { ok: true, told };
}

/** Back to draft, hidden from parents: only while nobody has paid against it. */
export async function unpublishStructure(tx: Tx, a: FeeActor, sessionId: string, classId: string) {
  need(a, "fees.manage", "change fee structures");
  const s = await getStructure(tx, a.schoolId, sessionId, classId);
  if (!s.structure) throw Errors.notFound("Fee structure");
  if ((await paidInstalments(tx, s.structure.id)).size) throw Errors.conflict("STRUCTURE_PAID", "Students have already paid against this structure, so it stays published. You can still change amounts and dates.");
  await tx.update(feeStructures).set({ status: "draft", updatedAt: new Date() }).where(eq(feeStructures.id, s.structure.id));
  await feeAudit(tx, a, "admin", "fees.structure_unpublished", "fee_structure", s.structure.id, `Took the ${s.klass.name} fee structure for ${s.session.name} back to draft`);
  return { ok: true };
}

/** Copy one class's instalments and amounts to other classes (as drafts). Classes with payments are left alone. */
export async function copyStructure(tx: Tx, a: FeeActor, sessionId: string, fromClassId: string, toClassIds: string[]) {
  need(a, "fees.manage", "change fee structures");
  const src = await getStructure(tx, a.schoolId, sessionId, fromClassId);
  if (!src.structure || !src.instalments.length) throw Errors.validation("That class has no structure to copy yet.");
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const classId of [...new Set(toClassIds)].filter((c) => c !== fromClassId)) {
    const dst = await getStructure(tx, a.schoolId, sessionId, classId);
    if (dst.structure && ((await paidInstalments(tx, dst.structure.id)).size || dst.structure.status === "published")) {
      skipped.push(dst.klass.name);
      continue;
    }
    const keyOf = new Map(src.instalments.map((i, n) => [i.id, `i${n}`]));
    await saveStructure(tx, a, sessionId, classId, {
      instalments: src.instalments.map((i, n) => ({ key: `i${n}`, name: i.name, dueDate: i.dueDate })),
      amounts: src.amounts.map((x) => ({ key: keyOf.get(x.instalmentId)!, headId: x.headId, amount: x.amount })),
      note: src.structure.note,
    });
    copied.push(dst.klass.name);
  }
  return { copied, skipped };
}

/* ------------------------------------------------------------- concessions */

export async function listConcessions(tx: Tx, schoolId: string, sessionId: string | null) {
  const rows = await tx.select().from(feeConcessions).where(eq(feeConcessions.schoolId, schoolId)).orderBy(asc(feeConcessions.name));
  const used = sessionId
    ? await tx
        .select({ id: feeStudentConcessions.concessionId, n: count() })
        .from(feeStudentConcessions)
        .where(and(eq(feeStudentConcessions.schoolId, schoolId), eq(feeStudentConcessions.sessionId, sessionId)))
        .groupBy(feeStudentConcessions.concessionId)
    : [];
  const n = new Map(used.map((u) => [u.id, u.n]));
  return rows.map((r) => ({ ...r, students: n.get(r.id) ?? 0 }));
}
export type ConcessionRow = Awaited<ReturnType<typeof listConcessions>>[number];

export const concessionInput = z
  .object({
    name: z.string().trim().min(2, "Name the concession.").max(60),
    mode: z.enum(["percent", "amount"]),
    value: z.number().int("Use a whole number.").min(1, "Give a value above zero.").max(MAX_AMOUNT),
    headIds: z.array(z.string().uuid()).max(40),
  })
  .refine((c) => c.mode === "amount" || c.value <= 100, { message: "A percentage can't be more than 100.", path: ["value"] });
export type ConcessionInput = z.input<typeof concessionInput>;

export async function saveConcession(tx: Tx, a: FeeActor, id: string | null, raw: ConcessionInput) {
  need(a, "fees.manage", "change concessions");
  const input = parseInput(concessionInput, raw);
  const heads = await listHeads(tx, a.schoolId, { withArchived: true });
  if (input.headIds.some((h) => !heads.some((x) => x.id === h && x.kind !== "late_fine"))) throw Errors.validation("Pick fee heads from the list.");
  const [dup] = await tx
    .select({ id: feeConcessions.id })
    .from(feeConcessions)
    .where(and(eq(feeConcessions.schoolId, a.schoolId), sql`lower(${feeConcessions.name}) = lower(${input.name})`, id ? ne(feeConcessions.id, id) : undefined));
  if (dup) throw Errors.conflict("NAME_TAKEN", `There is already a concession called ${input.name}.`);
  if (id) {
    const [before] = await tx.select().from(feeConcessions).where(and(eq(feeConcessions.schoolId, a.schoolId), eq(feeConcessions.id, id)));
    if (!before) throw Errors.notFound("Concession");
    const [row] = await tx.update(feeConcessions).set(input).where(eq(feeConcessions.id, id)).returning();
    await feeAudit(tx, a, "admin", "fees.concession_updated", "fee_concession", id, `Changed concession ${row.name}`, { before: { name: before.name, mode: before.mode, value: before.value, headIds: before.headIds }, after: input });
    return row;
  }
  const [row] = await tx
    .insert(feeConcessions)
    .values({ schoolId: a.schoolId, ...input })
    .returning();
  await feeAudit(tx, a, "admin", "fees.concession_created", "fee_concession", row.id, `Added concession ${row.name}`, { after: input });
  return row;
}

export async function archiveConcession(tx: Tx, a: FeeActor, id: string, archived: boolean) {
  need(a, "fees.manage", "change concessions");
  const [c] = await tx.select().from(feeConcessions).where(and(eq(feeConcessions.schoolId, a.schoolId), eq(feeConcessions.id, id)));
  if (!c) throw Errors.notFound("Concession");
  await tx.update(feeConcessions).set({ archivedAt: archived ? new Date() : null }).where(eq(feeConcessions.id, id));
  await feeAudit(tx, a, "admin", archived ? "fees.concession_archived" : "fees.concession_restored", "fee_concession", id, `${archived ? "Retired" : "Brought back"} concession ${c.name} (students who have it keep it)`);
  return { ok: true };
}

/* --------------------------------------------------- one student's options */

async function studentOf(tx: Tx, schoolId: string, studentId: string) {
  const [s] = await tx.select().from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, studentId), isNull(students.deletedAt)));
  if (!s) throw Errors.notFound("Student");
  return { ...s, name: [s.firstName, s.lastName].filter(Boolean).join(" ") };
}

/** The heads the office added for a student, and their concessions, for one session. */
export async function studentOptions(tx: Tx, schoolId: string, sessionId: string, studentId: string) {
  const [heads, conc] = await Promise.all([
    tx
      .select({ headId: feeStudentHeads.headId, name: feeHeads.name, kind: feeHeads.kind, amount: feeStudentHeads.amount, note: feeStudentHeads.note })
      .from(feeStudentHeads)
      .innerJoin(feeHeads, eq(feeHeads.id, feeStudentHeads.headId))
      .where(and(eq(feeStudentHeads.schoolId, schoolId), eq(feeStudentHeads.sessionId, sessionId), eq(feeStudentHeads.studentId, studentId))),
    tx
      .select({ concessionId: feeStudentConcessions.concessionId, name: feeConcessions.name, mode: feeConcessions.mode, value: feeConcessions.value, headIds: feeConcessions.headIds, note: feeStudentConcessions.note, grantedByName: feeStudentConcessions.grantedByName, createdAt: feeStudentConcessions.createdAt })
      .from(feeStudentConcessions)
      .innerJoin(feeConcessions, eq(feeConcessions.id, feeStudentConcessions.concessionId))
      .where(and(eq(feeStudentConcessions.schoolId, schoolId), eq(feeStudentConcessions.sessionId, sessionId), eq(feeStudentConcessions.studentId, studentId))),
  ]);
  return { heads, concessions: conc };
}

const optionInput = z.object({
  on: z.boolean(),
  amount: z.number().int("Use whole rupees.").min(0).max(MAX_AMOUNT).nullish(),
  note: z.string().trim().max(200).nullish(),
});

/** Add (or take off) a head such as transport for one student, at the structure's amount or their own. */
export async function setStudentHead(tx: Tx, a: FeeActor, sessionId: string, studentId: string, headId: string, raw: z.input<typeof optionInput>) {
  need(a, "fees.manage", "change a student's fees");
  const input = parseInput(optionInput, raw);
  const [student, session] = await Promise.all([studentOf(tx, a.schoolId, studentId), sessionOf(tx, a.schoolId, sessionId)]);
  const [h] = await tx.select().from(feeHeads).where(and(eq(feeHeads.schoolId, a.schoolId), eq(feeHeads.id, headId)));
  if (!h || h.applies !== "opted") throw Errors.validation("Only heads charged to chosen students can be added here.");
  if (!input.on) {
    const paid = await tx
      .select({ n: count() })
      .from(feePaymentLines)
      .innerJoin(feePayments, eq(feePayments.id, feePaymentLines.paymentId))
      .where(and(eq(feePayments.schoolId, a.schoolId), eq(feePayments.studentId, studentId), eq(feePayments.sessionId, sessionId), eq(feePayments.status, "paid"), eq(feePaymentLines.headId, headId)));
    if (paid[0].n) throw Errors.conflict("HEAD_PAID", `${student.firstName} has already paid ${h.name.toLowerCase()} this session. Give a concession instead of taking it off.`);
    await tx.delete(feeStudentHeads).where(and(eq(feeStudentHeads.sessionId, sessionId), eq(feeStudentHeads.studentId, studentId), eq(feeStudentHeads.headId, headId)));
    await feeAudit(tx, a, "admin", "fees.head_removed_for_student", "student", studentId, `Took ${h.name} off ${student.name}'s fees for ${session.name}`);
    return { ok: true };
  }
  await tx
    .insert(feeStudentHeads)
    .values({ schoolId: a.schoolId, sessionId, studentId, headId, amount: input.amount ?? null, note: input.note ?? null, addedBy: a.userId })
    .onConflictDoUpdate({ target: [feeStudentHeads.sessionId, feeStudentHeads.studentId, feeStudentHeads.headId], set: { amount: input.amount ?? null, note: input.note ?? null } });
  await feeAudit(tx, a, "admin", "fees.head_added_for_student", "student", studentId, `${h.name} for ${student.name} in ${session.name}${input.amount != null ? ` at ${rupees(input.amount)} per instalment` : ""}`);
  return { ok: true };
}

export async function grantConcession(tx: Tx, a: FeeActor, sessionId: string, studentId: string, concessionId: string, note: string | null) {
  need(a, "fees.concession", "give concessions");
  const [student, session] = await Promise.all([studentOf(tx, a.schoolId, studentId), sessionOf(tx, a.schoolId, sessionId)]);
  const [c] = await tx.select().from(feeConcessions).where(and(eq(feeConcessions.schoolId, a.schoolId), eq(feeConcessions.id, concessionId), isNull(feeConcessions.archivedAt)));
  if (!c) throw Errors.notFound("Concession");
  const clean = note?.trim().slice(0, 200) || null;
  const [row] = await tx
    .insert(feeStudentConcessions)
    .values({ schoolId: a.schoolId, sessionId, studentId, concessionId, note: clean, grantedBy: a.userId, grantedByName: a.name })
    .onConflictDoNothing()
    .returning();
  if (!row) throw Errors.conflict("ALREADY_GIVEN", `${student.firstName} already has the ${c.name} concession.`);
  await feeAudit(tx, a, "admin", "fees.concession_given", "student", studentId, `Gave ${student.name} the ${c.name} concession (${c.mode === "percent" ? `${c.value}%` : `${rupees(c.value)} per instalment`}) for ${session.name}`, { reason: clean ?? undefined });
  return { ok: true };
}

export async function removeConcession(tx: Tx, a: FeeActor, sessionId: string, studentId: string, concessionId: string) {
  need(a, "fees.concession", "change concessions");
  const student = await studentOf(tx, a.schoolId, studentId);
  const [c] = await tx.select().from(feeConcessions).where(and(eq(feeConcessions.schoolId, a.schoolId), eq(feeConcessions.id, concessionId)));
  const gone = await tx
    .delete(feeStudentConcessions)
    .where(and(eq(feeStudentConcessions.schoolId, a.schoolId), eq(feeStudentConcessions.sessionId, sessionId), eq(feeStudentConcessions.studentId, studentId), eq(feeStudentConcessions.concessionId, concessionId)))
    .returning();
  if (!gone.length) throw Errors.notFound("Concession");
  await feeAudit(tx, a, "admin", "fees.concession_removed", "student", studentId, `Took the ${c?.name ?? ""} concession off ${student.name}`);
  return { ok: true };
}
