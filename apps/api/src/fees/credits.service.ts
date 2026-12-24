import { Inject, Injectable } from "@nestjs/common";
import { type CarryBody, PAYMENT_MODE_LABEL, type RefundBody, paidBy, type RefundList, type RefundQuery, type StudentFees, rupees } from "@erp/contracts";
import type { z } from "zod";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { NotifyService } from "../notify/notify.service";
import { dayMonth, firstName, parentsOf, schoolToday } from "./common";
import { creditRow, creditSelect } from "./credits";
import { type SessionRow, studentDues } from "./dues";
import { FeesService } from "./fees.service";

/*
 * Money paid beyond a year's fees: handed back to the family (a refund) or
 * moved into the next year (a carry-over), where it pays that year's first
 * instalments. The dues engine works out what is left; a refund or carry-over
 * can never be for more than that. A wrong one is undone with a reason, and
 * an undo that would leave a later year short is refused.
 */

@Injectable()
export class CreditsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fees: FeesService,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private actor(c: SchoolCtx, tx: Tx) {
    return tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } }).then((u) => u.name);
  }

  private async student(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Student");
    const s = await tx.student.findFirst({ where: { id, schoolId }, select: { id: true, name: true } });
    if (!s) throw Errors.notFound("Student");
    return s;
  }

  private async year(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Year");
    const y = await tx.academicSession.findFirst({ where: { id, schoolId }, select: { id: true, name: true, startsOn: true, endsOn: true } });
    if (!y) throw Errors.notFound("Year");
    return y;
  }

  /** What is left of the money paid beyond a year's fees, for a refund or carry-over to come out of. */
  private async left(tx: Tx, schoolId: string, year: SessionRow, studentId: string, today: string) {
    const row = await studentDues(tx, schoolId, year, studentId, today);
    return row?.dues.credit.left ?? 0;
  }

  private tooMuch(left: number, year: string) {
    return Errors.validation(left > 0 ? `Only ${rupees(left)} is paid beyond the ${year} fees.` : `Nothing is paid beyond the ${year} fees.`);
  }

  private async tell(tx: Tx, schoolId: string, studentId: string, title: string, body: string, creditId: string) {
    const parents = (await parentsOf(tx, schoolId, [studentId])).get(studentId) ?? [];
    if (!parents.length) return;
    await this.notify.inbox(
      tx,
      schoolId,
      parents.map((userId) => ({ userId, category: "fees", title, body, data: { kind: "fee_credit", creditId, studentId } })),
    );
  }

  /** Hand money paid ahead back to the family. */
  async refund(c: SchoolCtx, studentId: string, b: z.output<typeof RefundBody>): Promise<StudentFees> {
    await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, studentId);
      const year = await this.year(tx, schoolId, b.sessionId);
      const today = await schoolToday(tx, schoolId);
      if (b.refundedOn > today) throw Errors.validation("The refund date can't be in the future.");
      const left = await this.left(tx, schoolId, year, st.id, today);
      if (b.amount > left) throw this.tooMuch(left, year.name);
      const r = await tx.feeCredit.create({
        data: {
          schoolId,
          studentId: st.id,
          sessionId: year.id,
          kind: "refund",
          amount: b.amount,
          mode: b.mode,
          reference: b.reference?.trim() || null,
          on: dayDate(b.refundedOn)!,
          reason: b.reason.trim(),
          byMembershipId: c.who.membershipId,
          byName: await this.actor(c, tx),
        },
        select: { id: true },
      });
      await auditBy(tx, c, {
        action: "fees.refund",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        after: { amount: b.amount, year: year.name, mode: PAYMENT_MODE_LABEL[b.mode], refundedOn: b.refundedOn, reason: b.reason.trim() },
      });
      await this.tell(
        tx,
        schoolId,
        st.id,
        `Refund: ${rupees(b.amount)} for ${firstName(st.name)}`,
        `Handed back ${paidBy(b.mode)} on ${dayMonth(b.refundedOn)}: money paid beyond the ${year.name} fees.`,
        r.id,
      );
    });
    return this.fees.studentFees(c, studentId);
  }

  /** Move money paid ahead into the next year, where it pays the first instalments. */
  async carry(c: SchoolCtx, studentId: string, b: z.output<typeof CarryBody>): Promise<StudentFees> {
    await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, studentId);
      const year = await this.year(tx, schoolId, b.sessionId);
      const next = await tx.academicSession.findFirst({
        where: { schoolId, startsOn: { gt: year.startsOn } },
        orderBy: { startsOn: "asc" },
        select: { id: true, name: true },
      });
      if (!next) throw Errors.validation(`There is no year after ${year.name} yet. Set it up under Students > Promote to next year first.`);
      const today = await schoolToday(tx, schoolId);
      const left = await this.left(tx, schoolId, year, st.id, today);
      if (b.amount > left) throw this.tooMuch(left, year.name);
      const r = await tx.feeCredit.create({
        data: {
          schoolId,
          studentId: st.id,
          sessionId: year.id,
          kind: "carry",
          amount: b.amount,
          toSessionId: next.id,
          on: dayDate(today)!,
          reason: b.note?.trim() || null,
          byMembershipId: c.who.membershipId,
          byName: await this.actor(c, tx),
        },
        select: { id: true },
      });
      await auditBy(tx, c, {
        action: "fees.carry",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        after: { amount: b.amount, from: year.name, to: next.name, note: b.note?.trim() || null },
      });
      await this.tell(
        tx,
        schoolId,
        st.id,
        `${rupees(b.amount)} carried into ${next.name} for ${firstName(st.name)}`,
        `Money paid beyond the ${year.name} fees will pay the first ${next.name} instalments.`,
        r.id,
      );
    });
    return this.fees.studentFees(c, studentId);
  }

  /** Undo a refund or carry-over recorded by mistake. */
  async cancel(c: SchoolCtx, id: string, reason: string): Promise<StudentFees> {
    const studentId = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if (!UUID.test(id)) throw Errors.notFound("Refund");
      const r = await tx.feeCredit.findFirst({
        where: { id, schoolId },
        select: { ...creditSelect, toSessionId: true },
      });
      if (!r) throw Errors.notFound("Refund");
      const what = r.kind === "refund" ? "refund" : "carry-over";
      if (r.cancelledAt) throw Errors.conflict("ALREADY_CANCELLED", `This ${what} is already undone.`);
      const today = await schoolToday(tx, schoolId);
      // money carried into a year may already be refunded or carried on from there
      const into = r.toSessionId ? await this.year(tx, schoolId, r.toSessionId) : null;
      const before = into ? ((await studentDues(tx, schoolId, into, r.student.id, today))?.dues.credit.overdrawn ?? 0) : 0;
      await tx.feeCredit.update({
        where: { id: r.id },
        data: { cancelledAt: new Date(), cancelledByName: await this.actor(c, tx), cancelReason: reason },
      });
      if (into) {
        const after = (await studentDues(tx, schoolId, into, r.student.id, today))?.dues.credit.overdrawn ?? 0;
        if (after > before)
          throw Errors.conflict("CREDIT_SPENT", `${rupees(after - before)} of it was refunded or carried on from ${into.name}. Undo that first.`);
      }
      await auditBy(tx, c, {
        action: "fees.credit_cancel",
        entity: "student",
        entityId: r.student.id,
        subject: r.student.name,
        after: { kind: r.kind, amount: r.amount, year: r.session.name, to: r.toSession?.name ?? null, reason },
      });
      return r.student.id;
    });
    return this.fees.studentFees(c, studentId);
  }

  /** Refunds and carry-overs between two days, for the office's books. */
  list(c: SchoolCtx, q: z.output<typeof RefundQuery>): Promise<RefundList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const rows = await tx.feeCredit.findMany({
        where: {
          schoolId,
          ...(q.kind ? { kind: q.kind } : {}),
          ...(q.from || q.to ? { on: { ...(q.from ? { gte: dayDate(q.from)! } : {}), ...(q.to ? { lte: dayDate(q.to)! } : {}) } } : {}),
        },
        orderBy: [{ on: "desc" }, { createdAt: "desc" }],
        take: 500,
        select: creditSelect,
      });
      const live = rows.filter((r) => !r.cancelledAt);
      return {
        items: rows.map(creditRow),
        totals: {
          refunded: live.filter((r) => r.kind === "refund").reduce((s, r) => s + r.amount, 0),
          carried: live.filter((r) => r.kind === "carry").reduce((s, r) => s + r.amount, 0),
        },
      };
    });
  }
}
