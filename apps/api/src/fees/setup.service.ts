import { Inject, Injectable } from "@nestjs/common";
import {
  type ConcessionBody,
  type ConcessionView,
  DEFAULT_REMINDERS,
  type FeeHeadBody,
  type FeeHeadView,
  type FeePlanBody,
  type FeePlanList,
  type FeePlanView,
  type FeeSettingsBody,
  type FeeSettingsView,
  type GatewayBody,
  GatewayProvider,
  LateFineRule,
  NO_LATE_FINE,
  ReminderSettings,
  concessionText,
  lateFineText,
} from "@erp/contracts";
import { encryptSecret } from "@erp/db";
import { currentSession } from "../academics/academics.service";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, type Tx } from "../db/db.module";
import { testGatewayAllowed } from "./gateway";

type PlanStatus = "none" | "draft" | "published";

/** Where Razorpay sends a school's payment events. */
export const webhookUrl = (schoolId: string) => `${env().PUBLIC_API_URL}/api/v2/webhooks/razorpay/${schoolId}`;

export function remindersOf(raw: unknown): ReminderSettings {
  const r = ReminderSettings.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_REMINDERS;
}

/**
 * Setting fees up (Module 10): the school's fee heads and concessions, each
 * class's plan for the year, the late fine, reminders, receipt numbers and
 * the school's own payment gateway account. A plan is a draft until it is
 * published; families see nothing owed before that. Instalments that money
 * was received against stay (their amounts can still change).
 */
@Injectable()
export class FeeSetupService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private actor(c: SchoolCtx, tx: Tx) {
    return tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } }).then((u) => u.name);
  }

  // -------------------------------------------------------------------------
  // Heads
  // -------------------------------------------------------------------------

  private async headsTx(tx: Tx, schoolId: string): Promise<FeeHeadView[]> {
    const rows = await tx.feeHead.findMany({
      where: { schoolId },
      orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true, applies: true, position: true, archivedAt: true, _count: { select: { amounts: true, lines: true } } },
    });
    return rows.map((h) => ({
      id: h.id,
      name: h.name,
      kind: h.kind,
      applies: h.applies,
      position: h.position,
      archived: h.archivedAt !== null,
      used: h._count.amounts + h._count.lines > 0,
    }));
  }

  heads(c: SchoolCtx) {
    return this.run(c, (tx) => this.headsTx(tx, c.who.schoolId));
  }

  private async head(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Fee head");
    const h = await tx.feeHead.findFirst({ where: { id, schoolId } });
    if (!h) throw Errors.notFound("Fee head");
    return h;
  }

  private async nameFree(tx: Tx, schoolId: string, name: string, except?: string) {
    const other = await tx.feeHead.findFirst({ where: { schoolId, name: { equals: name, mode: "insensitive" }, ...(except ? { id: { not: except } } : {}) } });
    if (other) throw Errors.conflict("NAME_TAKEN", `There is already a fee called "${other.name}".`);
  }

  createHead(c: SchoolCtx, b: FeeHeadBody & { name: string }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      await this.nameFree(tx, schoolId, b.name);
      const last = await tx.feeHead.aggregate({ where: { schoolId }, _max: { position: true } });
      const h = await tx.feeHead.create({
        data: { schoolId, name: b.name, kind: b.kind ?? "tuition", applies: b.applies ?? "all", position: (last._max.position ?? -1) + 1 },
      });
      await auditBy(tx, c, {
        action: "fees.head_create",
        entity: "fee_head",
        entityId: h.id,
        subject: h.name,
        after: { name: h.name, kind: h.kind, applies: h.applies },
      });
      return this.headsTx(tx, schoolId);
    });
  }

  updateHead(c: SchoolCtx, id: string, b: FeeHeadBody & { name: string }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const h = await this.head(tx, schoolId, id);
      await this.nameFree(tx, schoolId, b.name, h.id);
      const after = { name: b.name, kind: b.kind ?? h.kind, applies: b.applies ?? h.applies };
      await tx.feeHead.update({ where: { id: h.id }, data: after });
      await auditBy(tx, c, {
        action: "fees.head_update",
        entity: "fee_head",
        entityId: h.id,
        subject: b.name,
        before: { name: h.name, kind: h.kind, applies: h.applies },
        after,
      });
      return this.headsTx(tx, schoolId);
    });
  }

  reorderHeads(c: SchoolCtx, ids: string[]) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const rows = await tx.feeHead.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true } });
      if (rows.length !== new Set(ids).size) throw Errors.notFound("Fee head");
      for (const [i, id] of ids.entries()) await tx.feeHead.update({ where: { id }, data: { position: i } });
      return this.headsTx(tx, schoolId);
    });
  }

  /** Delete a head no plan or receipt uses; one in use is archived (kept on old receipts, not offered for new plans). */
  removeHead(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const h = await this.head(tx, schoolId, id);
      const [amounts, lines, opted] = await Promise.all([
        tx.feeAmount.count({ where: { schoolId, headId: h.id } }),
        tx.feeReceiptLine.count({ where: { schoolId, headId: h.id } }),
        tx.feeStudentHead.count({ where: { schoolId, headId: h.id } }),
      ]);
      if (amounts + lines + opted > 0) {
        await tx.feeHead.update({ where: { id: h.id }, data: { archivedAt: new Date() } });
        await auditBy(tx, c, { action: "fees.head_archive", entity: "fee_head", entityId: h.id, subject: h.name });
      } else {
        await tx.feeHead.delete({ where: { id: h.id } });
        await auditBy(tx, c, { action: "fees.head_delete", entity: "fee_head", entityId: h.id, subject: h.name });
      }
      return this.headsTx(tx, schoolId);
    });
  }

  restoreHead(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const h = await this.head(tx, c.who.schoolId, id);
      await tx.feeHead.update({ where: { id: h.id }, data: { archivedAt: null } });
      await auditBy(tx, c, { action: "fees.head_restore", entity: "fee_head", entityId: h.id, subject: h.name });
      return this.headsTx(tx, c.who.schoolId);
    });
  }

  // -------------------------------------------------------------------------
  // Concessions
  // -------------------------------------------------------------------------

  private async concessionsTx(tx: Tx, schoolId: string): Promise<ConcessionView[]> {
    const session = await currentSession(tx, schoolId);
    const rows = await tx.feeConcession.findMany({
      where: { schoolId },
      orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        mode: true,
        value: true,
        headIds: true,
        archivedAt: true,
        _count: { select: { students: { where: { sessionId: session.id } } } },
      },
    });
    const names = new Map((await tx.feeHead.findMany({ where: { schoolId }, select: { id: true, name: true } })).map((h) => [h.id, h.name]));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      mode: r.mode,
      value: r.value,
      headIds: r.headIds,
      text: concessionText(r, (id) => names.get(id)),
      archived: r.archivedAt !== null,
      students: r._count.students,
    }));
  }

  concessions(c: SchoolCtx) {
    return this.run(c, (tx) => this.concessionsTx(tx, c.who.schoolId));
  }

  private async checkHeads(tx: Tx, schoolId: string, headIds: string[]) {
    if (!headIds.length) return;
    const n = await tx.feeHead.count({ where: { schoolId, id: { in: headIds } } });
    if (n !== new Set(headIds).size) throw Errors.notFound("Fee head");
  }

  private async concession(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Concession");
    const r = await tx.feeConcession.findFirst({ where: { id, schoolId } });
    if (!r) throw Errors.notFound("Concession");
    return r;
  }

  saveConcession(c: SchoolCtx, id: string | null, b: ConcessionBody & { headIds: string[] }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      await this.checkHeads(tx, schoolId, b.headIds);
      const taken = await tx.feeConcession.findFirst({
        where: { schoolId, name: { equals: b.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
      });
      if (taken) throw Errors.conflict("NAME_TAKEN", `There is already a concession called "${taken.name}".`);
      const data = { name: b.name, mode: b.mode, value: b.value, headIds: [...new Set(b.headIds)] };
      if (id) {
        const was = await this.concession(tx, schoolId, id);
        await tx.feeConcession.update({ where: { id: was.id }, data });
        await auditBy(tx, c, {
          action: "fees.concession_update",
          entity: "fee_concession",
          entityId: was.id,
          subject: b.name,
          before: { name: was.name, mode: was.mode, value: was.value },
          after: { name: b.name, mode: b.mode, value: b.value },
        });
      } else {
        const r = await tx.feeConcession.create({ data: { schoolId, ...data } });
        await auditBy(tx, c, {
          action: "fees.concession_create",
          entity: "fee_concession",
          entityId: r.id,
          subject: r.name,
          after: { mode: r.mode, value: r.value },
        });
      }
      return this.concessionsTx(tx, schoolId);
    });
  }

  removeConcession(c: SchoolCtx, id: string) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const r = await this.concession(tx, schoolId, id);
      const given = await tx.feeStudentConcession.count({ where: { schoolId, concessionId: r.id } });
      if (given) await tx.feeConcession.update({ where: { id: r.id }, data: { archivedAt: new Date() } });
      else await tx.feeConcession.delete({ where: { id: r.id } });
      await auditBy(tx, c, { action: given ? "fees.concession_archive" : "fees.concession_delete", entity: "fee_concession", entityId: r.id, subject: r.name });
      return this.concessionsTx(tx, schoolId);
    });
  }

  // -------------------------------------------------------------------------
  // Plans
  // -------------------------------------------------------------------------

  plans(c: SchoolCtx): Promise<FeePlanList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const [classes, heads, counts] = await Promise.all([
        tx.schoolClass.findMany({
          where: { schoolId, sessionId: session.id },
          orderBy: [{ position: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            feePlan: {
              select: {
                status: true,
                publishedAt: true,
                instalments: { orderBy: { dueOn: "asc" }, select: { dueOn: true, amounts: { select: { amount: true, head: { select: { applies: true } } } } } },
              },
            },
          },
        }),
        tx.feeHead.count({ where: { schoolId, archivedAt: null } }),
        tx.enrolment.groupBy({ by: ["sectionId"], where: { schoolId, sessionId: session.id, status: { not: "left" } }, _count: { _all: true } }),
      ]);
      const sections = await tx.section.findMany({ where: { schoolId, id: { in: counts.map((x) => x.sectionId) } }, select: { id: true, classId: true } });
      const classOf = new Map(sections.map((s) => [s.id, s.classId]));
      const students = new Map<string, number>();
      for (const x of counts) {
        const k = classOf.get(x.sectionId);
        if (k) students.set(k, (students.get(k) ?? 0) + x._count._all);
      }
      return {
        session: { id: session.id, name: session.name },
        heads,
        plans: classes.map((k) => {
          const p = k.feePlan;
          return {
            class: { id: k.id, name: k.name },
            students: students.get(k.id) ?? 0,
            status: (p?.status ?? "none") as PlanStatus,
            instalments: p?.instalments.length ?? 0,
            total: p ? p.instalments.reduce((s, i) => s + i.amounts.filter((a) => a.head.applies === "all").reduce((t, a) => t + a.amount, 0), 0) : 0,
            firstDue: p?.instalments[0] ? isoDay(p.instalments[0].dueOn) : null,
            publishedAt: p?.publishedAt?.toISOString() ?? null,
          };
        }),
      };
    });
  }

  private async classOf(tx: Tx, schoolId: string, classId: string) {
    if (!UUID.test(classId)) throw Errors.notFound("Class");
    const session = await currentSession(tx, schoolId);
    const k = await tx.schoolClass.findFirst({ where: { id: classId, schoolId, sessionId: session.id }, select: { id: true, name: true } });
    if (!k) throw Errors.notFound("Class");
    return { k, session };
  }

  /** Instalments money was received against or a fine was let go on: they must stay. */
  private async lockedIds(tx: Tx, schoolId: string, instalmentIds: string[]) {
    if (!instalmentIds.length) return new Set<string>();
    const [lines, waivers] = await Promise.all([
      tx.feeReceiptLine.findMany({ where: { schoolId, instalmentId: { in: instalmentIds } }, select: { instalmentId: true }, distinct: ["instalmentId"] }),
      tx.feeWaiver.findMany({ where: { schoolId, instalmentId: { in: instalmentIds } }, select: { instalmentId: true }, distinct: ["instalmentId"] }),
    ]);
    return new Set([...lines, ...waivers].map((x) => x.instalmentId));
  }

  private async planTx(tx: Tx, schoolId: string, classId: string): Promise<FeePlanView> {
    const { k, session } = await this.classOf(tx, schoolId, classId);
    const [p, heads, classes, students] = await Promise.all([
      tx.feePlan.findFirst({
        where: { schoolId, classId: k.id },
        select: {
          status: true,
          note: true,
          publishedAt: true,
          publishedByName: true,
          instalments: {
            orderBy: [{ dueOn: "asc" }, { position: "asc" }],
            select: { id: true, name: true, dueOn: true, amounts: { select: { headId: true, amount: true } } },
          },
        },
      }),
      this.headsTx(tx, schoolId),
      tx.schoolClass.findMany({
        where: { schoolId, sessionId: session.id, id: { not: k.id } },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true, feePlan: { select: { status: true } } },
      }),
      tx.enrolment.count({ where: { schoolId, sessionId: session.id, status: { not: "left" }, section: { classId: k.id } } }),
    ]);
    const locked = await this.lockedIds(tx, schoolId, p?.instalments.map((i) => i.id) ?? []);
    const inPlan = new Set(p?.instalments.flatMap((i) => i.amounts.map((a) => a.headId)) ?? []);
    const shown = heads.filter((h) => !h.archived || inPlan.has(h.id));
    const all = new Set(shown.filter((h) => h.applies === "all").map((h) => h.id));
    return {
      class: k,
      session: { id: session.id, name: session.name, startsOn: isoDay(session.startsOn)!, endsOn: isoDay(session.endsOn)! },
      status: (p?.status ?? "none") as PlanStatus,
      note: p?.note ?? null,
      heads: shown,
      instalments: (p?.instalments ?? []).map((i) => ({
        id: i.id,
        name: i.name,
        dueOn: isoDay(i.dueOn)!,
        amounts: Object.fromEntries(i.amounts.map((a) => [a.headId, a.amount])),
        locked: locked.has(i.id),
      })),
      total: (p?.instalments ?? []).reduce((s, i) => s + i.amounts.filter((a) => all.has(a.headId)).reduce((t, a) => t + a.amount, 0), 0),
      students,
      publishedAt: p?.publishedAt?.toISOString() ?? null,
      publishedByName: p?.publishedByName ?? null,
      classes: classes.map((x) => ({ id: x.id, name: x.name, status: (x.feePlan?.status ?? "none") as PlanStatus })),
    };
  }

  plan(c: SchoolCtx, classId: string) {
    return this.run(c, (tx) => this.planTx(tx, c.who.schoolId, classId));
  }

  /** Write a class's instalments and amounts; instalments left out are removed unless money came in against them. */
  private async writePlan(tx: Tx, schoolId: string, classId: string, session: { startsOn: Date; endsOn: Date }, b: FeePlanBody) {
    const start = isoDay(session.startsOn)!;
    const end = isoDay(session.endsOn)!;
    for (const i of b.instalments) {
      if (i.dueOn < start || i.dueOn > end) throw Errors.validation(`"${i.name}" must fall due within the year (${start} to ${end}).`);
    }
    const headIds = [...new Set(b.instalments.flatMap((i) => Object.keys(i.amounts)))];
    const heads = await tx.feeHead.findMany({ where: { schoolId, id: { in: headIds } }, select: { id: true, archivedAt: true } });
    if (heads.length !== headIds.length) throw Errors.notFound("Fee head");
    const plan = await tx.feePlan.upsert({
      where: { schoolId_classId: { schoolId, classId } },
      create: { schoolId, classId, note: b.note ?? null },
      update: { note: b.note ?? null },
      select: { id: true, status: true, instalments: { select: { id: true, name: true } } },
    });
    const existing = new Map(plan.instalments.map((i) => [i.id, i]));
    for (const i of b.instalments) if (i.id && !existing.has(i.id)) throw Errors.notFound("Instalment");
    const keep = new Set(b.instalments.map((i) => i.id).filter(Boolean) as string[]);
    const gone = plan.instalments.filter((i) => !keep.has(i.id));
    const locked = await this.lockedIds(
      tx,
      schoolId,
      gone.map((i) => i.id),
    );
    const stuck = gone.find((i) => locked.has(i.id));
    if (stuck) throw Errors.conflict("INSTALMENT_PAID", `Money has been received against "${stuck.name}", so it can't be removed. Change its amounts instead.`);
    if (gone.length) {
      await tx.feeReminder.deleteMany({ where: { schoolId, instalmentId: { in: gone.map((i) => i.id) } } });
      await tx.feeInstalment.deleteMany({ where: { schoolId, id: { in: gone.map((i) => i.id) } } });
    }
    for (const [n, i] of b.instalments.entries()) {
      const data = { name: i.name, dueOn: dayDate(i.dueOn)!, position: n };
      const row = i.id
        ? await tx.feeInstalment.update({ where: { id: i.id }, data })
        : await tx.feeInstalment.create({ data: { schoolId, planId: plan.id, ...data } });
      await tx.feeAmount.deleteMany({ where: { schoolId, instalmentId: row.id } });
      const amounts = Object.entries(i.amounts).filter(([, a]) => a > 0);
      if (amounts.length) await tx.feeAmount.createMany({ data: amounts.map(([headId, amount]) => ({ schoolId, instalmentId: row.id, headId, amount })) });
    }
    return plan;
  }

  savePlan(c: SchoolCtx, classId: string, b: FeePlanBody) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { k, session } = await this.classOf(tx, schoolId, classId);
      const plan = await this.writePlan(tx, schoolId, k.id, session, b);
      const total = b.instalments.reduce((s, i) => s + Object.values(i.amounts).reduce((t, a) => t + a, 0), 0);
      await auditBy(tx, c, {
        action: "fees.plan_save",
        entity: "fee_plan",
        entityId: plan.id,
        subject: k.name,
        after: { instalments: b.instalments.length, total, status: plan.status },
      });
      return this.planTx(tx, schoolId, k.id);
    });
  }

  publish(c: SchoolCtx, classId: string) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { k } = await this.classOf(tx, schoolId, classId);
      const p = await tx.feePlan.findFirst({
        where: { schoolId, classId: k.id },
        select: { id: true, status: true, _count: { select: { instalments: true } } },
      });
      if (!p || !p._count.instalments) throw Errors.validation("Add the instalments and their amounts first.");
      if (p.status === "published") return this.planTx(tx, schoolId, k.id);
      await tx.feePlan.update({ where: { id: p.id }, data: { status: "published", publishedAt: new Date(), publishedByName: await this.actor(c, tx) } });
      await auditBy(tx, c, { action: "fees.plan_publish", entity: "fee_plan", entityId: p.id, subject: k.name });
      return this.planTx(tx, schoolId, k.id);
    });
  }

  /** Take a plan back to draft: families stop seeing it. Not once money has come in. */
  unpublish(c: SchoolCtx, classId: string) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { k } = await this.classOf(tx, schoolId, classId);
      const p = await tx.feePlan.findFirst({ where: { schoolId, classId: k.id }, select: { id: true, instalments: { select: { id: true } } } });
      if (!p) throw Errors.notFound("Fee plan");
      if (
        (
          await this.lockedIds(
            tx,
            schoolId,
            p.instalments.map((i) => i.id),
          )
        ).size
      )
        throw Errors.conflict("PLAN_PAID", "Money has been received against this plan, so it stays published. Change its amounts instead.");
      await tx.feePlan.update({ where: { id: p.id }, data: { status: "draft", publishedAt: null, publishedByName: null } });
      await auditBy(tx, c, { action: "fees.plan_unpublish", entity: "fee_plan", entityId: p.id, subject: k.name });
      return this.planTx(tx, schoolId, k.id);
    });
  }

  /** Copy a class's instalments and amounts to other classes (as drafts, or replacing their drafts). */
  copy(c: SchoolCtx, classId: string, classIds: string[]) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const from = await this.planTx(tx, schoolId, classId);
      if (!from.instalments.length) throw Errors.validation("This class has no instalments to copy yet.");
      const done: string[] = [];
      for (const id of [...new Set(classIds)]) {
        if (id === from.class.id) continue;
        const { k, session } = await this.classOf(tx, schoolId, id);
        const target = await tx.feePlan.findFirst({ where: { schoolId, classId: k.id }, select: { status: true, instalments: { select: { id: true } } } });
        if (target?.status === "published") throw Errors.conflict("PLAN_PUBLISHED", `${k.name}'s plan is already published. Open it to change it.`);
        if (
          target &&
          (
            await this.lockedIds(
              tx,
              schoolId,
              target.instalments.map((i) => i.id),
            )
          ).size
        )
          throw Errors.conflict("PLAN_PAID", `Money has been received against ${k.name}'s plan.`);
        if (target) await tx.feePlan.delete({ where: { schoolId_classId: { schoolId, classId: k.id } } });
        await this.writePlan(tx, schoolId, k.id, session, {
          note: from.note,
          instalments: from.instalments.map((i) => ({ name: i.name, dueOn: i.dueOn, amounts: i.amounts })),
        });
        done.push(k.name);
      }
      await auditBy(tx, c, { action: "fees.plan_copy", entity: "class", entityId: from.class.id, subject: from.class.name, after: { to: done.join(", ") } });
      return this.planTx(tx, schoolId, from.class.id);
    });
  }

  removePlan(c: SchoolCtx, classId: string) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { k } = await this.classOf(tx, schoolId, classId);
      const p = await tx.feePlan.findFirst({ where: { schoolId, classId: k.id }, select: { id: true, instalments: { select: { id: true } } } });
      if (!p) throw Errors.notFound("Fee plan");
      if (
        (
          await this.lockedIds(
            tx,
            schoolId,
            p.instalments.map((i) => i.id),
          )
        ).size
      )
        throw Errors.conflict("PLAN_PAID", "Money has been received against this plan, so it can't be deleted.");
      await tx.feeReminder.deleteMany({ where: { schoolId, instalmentId: { in: p.instalments.map((i) => i.id) } } });
      await tx.feePlan.delete({ where: { id: p.id } });
      await auditBy(tx, c, { action: "fees.plan_delete", entity: "fee_plan", entityId: p.id, subject: k.name });
      return this.planTx(tx, schoolId, k.id);
    });
  }

  // -------------------------------------------------------------------------
  // Settings and the school's gateway
  // -------------------------------------------------------------------------

  private async settingsTx(tx: Tx, schoolId: string): Promise<FeeSettingsView> {
    const s = await tx.feeSettings.findUnique({ where: { schoolId } });
    const fine = LateFineRule.safeParse(s?.lateFine ?? {});
    const provider = GatewayProvider.safeParse(s?.gateway ?? "off");
    return {
      lateFine: fine.success ? fine.data : NO_LATE_FINE,
      reminders: remindersOf(s?.reminders),
      receiptPrefix: s?.receiptPrefix ?? "R",
      gateway: {
        provider: provider.success ? provider.data : "off",
        keyId: s?.gatewayKeyId ?? null,
        secretSet: Boolean(s?.gatewaySecretEnc),
        webhookSet: Boolean(s?.gatewayWebhookEnc),
        webhookUrl: webhookUrl(schoolId),
        testAllowed: testGatewayAllowed(),
      },
      updatedByName: s?.updatedByName ?? null,
      updatedAt: s?.updatedAt.toISOString() ?? null,
    };
  }

  settings(c: SchoolCtx) {
    return this.run(c, (tx) => this.settingsTx(tx, c.who.schoolId));
  }

  saveSettings(c: SchoolCtx, b: FeeSettingsBody & { receiptPrefix: string }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const before = await this.settingsTx(tx, schoolId);
      const lateFine = LateFineRule.parse(b.lateFine);
      const reminders = ReminderSettings.parse(b.reminders);
      const updatedByName = await this.actor(c, tx);
      await tx.feeSettings.upsert({
        where: { schoolId },
        create: { schoolId, lateFine, reminders, receiptPrefix: b.receiptPrefix, updatedByName },
        update: { lateFine, reminders, receiptPrefix: b.receiptPrefix, updatedByName },
      });
      await auditBy(tx, c, {
        action: "fees.settings",
        entity: "school",
        entityId: schoolId,
        before: { lateFine: lateFineText(before.lateFine), receiptPrefix: before.receiptPrefix, ...before.reminders },
        after: { lateFine: lateFineText(lateFine), receiptPrefix: b.receiptPrefix, ...reminders },
      });
      return this.settingsTx(tx, schoolId);
    });
  }

  /** The school's own gateway account. Secrets are sealed and never shown again; leave them out to keep the saved ones. */
  saveGateway(c: SchoolCtx, b: GatewayBody & { provider: GatewayProvider }) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const was = await tx.feeSettings.findUnique({ where: { schoolId } });
      const key = env().SECRETS_KEY;
      const data =
        b.provider === "razorpay"
          ? {
              gateway: "razorpay",
              gatewayKeyId: b.keyId ?? null,
              gatewaySecretEnc: b.keySecret ? encryptSecret(b.keySecret, key) : was?.gatewayKeyId === b.keyId ? (was?.gatewaySecretEnc ?? null) : null,
              gatewayWebhookEnc: b.webhookSecret ? encryptSecret(b.webhookSecret, key) : (was?.gatewayWebhookEnc ?? null),
            }
          : { gateway: b.provider };
      if (b.provider === "razorpay" && !data.gatewaySecretEnc) throw Errors.validation("Enter the Key Secret that goes with this Key Id.");
      if (b.provider === "test" && !testGatewayAllowed())
        throw Errors.validation("The test gateway is only for development servers. Set up Razorpay with the school's own keys.");
      const updatedByName = await this.actor(c, tx);
      await tx.feeSettings.upsert({ where: { schoolId }, create: { schoolId, ...data, updatedByName }, update: { ...data, updatedByName } });
      await auditBy(tx, c, {
        action: "fees.gateway",
        entity: "school",
        entityId: schoolId,
        before: { provider: was?.gateway ?? "off", keyId: was?.gatewayKeyId ?? null },
        after: {
          provider: b.provider,
          keyId: b.provider === "razorpay" ? (b.keyId ?? null) : (was?.gatewayKeyId ?? null),
          secretChanged: Boolean(b.keySecret),
          webhookChanged: Boolean(b.webhookSecret),
        },
      });
      return this.settingsTx(tx, schoolId);
    });
  }

  /** For the student page: concession wording. */
  static text(c: { mode: "percent" | "amount"; value: number; headIds: string[] }, names: Map<string, string>) {
    return concessionText(c, (id) => names.get(id));
  }
}
