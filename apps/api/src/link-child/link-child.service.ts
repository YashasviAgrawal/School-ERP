import { createHash, randomInt, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  LINK_CODE_MINUTES,
  LINK_RESEND_SECONDS,
  type LinkSchool,
  type LinkStarted,
  type LinkedChild,
  RELATION_LABEL,
  StartLink,
  maskPhone,
} from "@erp/contracts";
import { audit } from "@erp/db";
import type { Redis } from "ioredis";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { AppClientsService, reaches } from "../auth/app-clients";
import { AppError, Errors } from "../common/errors";
import { REDIS } from "../common/redis.module";
import { type SchoolCtx, UUID, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db } from "../db/db.module";
import { type InboxItem, NotifyService } from "../notify/notify.service";
import { SMS_SENDER, type SmsSender } from "../notify/sms";
import { currentClassLabels, linkGuardian } from "../people/guardians";

type Start = z.output<typeof StartLink>;

/** What is kept while the code is on its way: never the code itself. */
type Pending = { userId: string; schoolId: string; studentId: string; relation: Start["relation"]; onRecord: string; hash: string; tries: number };

/** Wrong admission numbers or dates of birth a person may try in an hour. */
const MISSES_PER_HOUR = 5;
/** Codes a person may ask for in an hour. */
const SENDS_PER_HOUR = 5;
/** Wrong codes before the request is dropped. */
const CODE_TRIES = 5;

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * "Link a child": a parent the school has no number for adds themselves to
 * their child's record with a code sent to the number the school does have
 * (the other parent reads it out). The code is kept apart from sign-in codes,
 * so reading it out never lets anyone sign in as the parent on record.
 */
@Injectable()
export class LinkChildService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly notify: NotifyService,
    private readonly apps: AppClientsService,
  ) {}

  /** Schools open on the platform whose name has these letters, or whose code this is; in a school's own app, that school only. */
  async schools(who: SchoolAccess, q: string): Promise<LinkSchool[]> {
    const reach = await this.apps.reach(who.appBrand);
    if (reach.kind === "none") return [];
    const rows = await this.db.platform((tx) =>
      tx.school.findMany({
        where: {
          status: { in: ["trial", "active"] },
          ...(reach.kind === "school" ? { id: reach.school.id } : {}),
          OR: [{ name: { contains: q, mode: "insensitive" } }, { code: q.toUpperCase() }],
        },
        select: { code: true, name: true, address: true },
        orderBy: { name: "asc" },
        take: 8,
      }),
    );
    return rows.map((s) => {
      const city = (s.address as { city?: unknown } | null)?.city;
      return { code: s.code, name: s.name, city: typeof city === "string" && city ? city : null };
    });
  }

  async start(c: SchoolCtx, body: Start): Promise<LinkStarted> {
    // a parent's own sign-in only: not staff, not a child's
    if (c.who.audience !== "parent") throw Errors.notFound("Student");
    const userId = c.who.userId;
    await this.assertNotBlocked(userId);

    const school = await this.db.platform((tx) =>
      tx.school.findFirst({ where: { code: body.school.toUpperCase(), status: { in: ["trial", "active"] } }, select: { id: true, name: true } }),
    );
    if (!school) {
      await this.miss(userId);
      throw Errors.notFound("School");
    }
    // a school's own app links children at that school only (the design: its token never holds another school's child)
    if (!reaches(await this.apps.reach(c.who.appBrand), school.id)) throw Errors.notFound("School");
    const me = await this.db.platform((tx) => tx.user.findUnique({ where: { id: userId }, select: { name: true, phone: true } }));
    if (!me?.phone) throw Errors.validation("Your account has no mobile number. Ask the school office to add you.");

    const student = await this.db.school(
      school.id,
      (tx) =>
        tx.student.findFirst({
          where: { schoolId: school.id, admissionNo: { equals: body.admissionNo, mode: "insensitive" }, status: "active", erasedAt: null },
          select: {
            id: true,
            name: true,
            dateOfBirth: true,
            guardians: {
              select: { userId: true, user: { select: { name: true, phone: true, active: true } } },
              orderBy: [{ primary: "desc" }, { createdAt: "asc" }],
            },
          },
        }),
      { userId },
    );
    if (!student || isoDay(student.dateOfBirth) !== body.dateOfBirth) {
      await this.miss(userId);
      throw new AppError(
        "NO_MATCH",
        `No student at ${school.name} has that admission number and date of birth. Check them on a fee receipt or the school ID card.`,
        HttpStatus.NOT_FOUND,
      );
    }
    const first = firstName(student.name);
    if (student.guardians.some((g) => g.userId === userId)) throw Errors.conflict("ALREADY_LINKED", `You can already see ${first} in the app.`);
    if (student.guardians.length >= 4)
      throw Errors.validation(`${first} already has four parents or guardians in the school's records. Ask the school office.`);
    const onRecord = student.guardians.find((g) => g.user.active && g.user.phone);
    if (!onRecord?.user.phone) throw Errors.validation(`The school has no mobile number for ${first}'s parents. Ask the school office to add you.`);

    const wait = await this.sendSlot(userId);
    if (wait > 0)
      throw new AppError("RATE_LIMITED", `Please wait ${wait} seconds before asking for another code.`, HttpStatus.TOO_MANY_REQUESTS, { resendIn: wait });

    const id = randomUUID();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const pending: Pending = {
      userId,
      schoolId: school.id,
      studentId: student.id,
      relation: body.relation,
      onRecord: onRecord.userId,
      hash: this.hash(id, code),
      tries: 0,
    };
    await this.redis.set(this.key(id), JSON.stringify(pending), "EX", LINK_CODE_MINUTES * 60);
    await this.sms.send({
      to: onRecord.user.phone,
      text: `${code} is the code to let ${me.name} (${maskPhone(me.phone)}) see ${first}'s records at ${school.name} in the school app. Share it only with them. It works for ${LINK_CODE_MINUTES} minutes.`,
      dltTemplateId: env().SMS_DLT_LINK_TEMPLATE_ID,
      senderId: env().SMS_SENDER_ID,
    });
    return { id, school: school.name, sentTo: maskPhone(onRecord.user.phone), expiresIn: LINK_CODE_MINUTES * 60, resendIn: LINK_RESEND_SECONDS };
  }

  async confirm(c: SchoolCtx, id: string, code: string): Promise<LinkedChild> {
    if (c.who.audience !== "parent") throw Errors.notFound("Student");
    const raw = UUID.test(id) ? await this.redis.get(this.key(id)) : null;
    const pending = raw ? (JSON.parse(raw) as Pending) : null;
    if (!pending || pending.userId !== c.who.userId) {
      throw new AppError("LINK_EXPIRED", "This code has run out. Start again to get a new one.", HttpStatus.GONE);
    }
    if (pending.hash !== this.hash(id, code)) {
      const tries = pending.tries + 1;
      if (tries >= CODE_TRIES) {
        await this.redis.del(this.key(id));
        throw Errors.validation("That code is wrong, and too many were tried. Start again to get a new one.", [
          { path: "code", message: "That code is wrong." },
        ]);
      }
      await this.redis.set(this.key(id), JSON.stringify({ ...pending, tries }), "KEEPTTL");
      const left = CODE_TRIES - tries;
      throw Errors.validation(left === 1 ? "That code is wrong. 1 try left." : `That code is wrong. ${left} tries left.`, [
        { path: "code", message: "That code is wrong." },
      ]);
    }
    // the code works once
    if (!(await this.redis.del(this.key(id)))) throw new AppError("LINK_EXPIRED", "This code has run out. Start again to get a new one.", HttpStatus.GONE);

    const school = await this.db.platform((tx) => tx.school.findUnique({ where: { id: pending.schoolId }, select: { id: true, code: true, name: true } }));
    const me = await this.db.platform((tx) => tx.user.findUnique({ where: { id: pending.userId }, select: { name: true, phone: true } }));
    if (!school || !me?.phone) throw Errors.notFound("Student");

    let queue: string[] = [];
    const result = await this.db.school(
      school.id,
      async (tx) => {
        const student = await tx.student.findFirst({
          where: { schoolId: school.id, id: pending.studentId, status: "active", erasedAt: null },
          select: { id: true, name: true, guardians: { select: { userId: true, user: { select: { name: true } } } } },
        });
        if (!student) throw Errors.notFound("Student");
        const first = firstName(student.name);
        // the link as the office would make it, in that school (audited below as the parent's own)
        const there: SchoolCtx = { ...c, who: { ...c.who, schoolId: school.id } };
        await linkGuardian(tx, there, student, { name: me.name, phone: me.phone!, relation: pending.relation, primary: false }, { audit: false });
        const confirmedBy = student.guardians.find((g) => g.userId === pending.onRecord)?.user.name ?? null;
        await audit(tx, school.id, {
          action: "guardian.link",
          entity: "student",
          entityId: student.id,
          subject: student.name,
          after: { guardian: me.name, relation: pending.relation, confirmedBy },
          actorId: pending.userId,
          actorType: "user",
          ip: c.ip,
          requestId: c.requestId,
        });

        // everyone already linked hears of it: a code read out by mistake is caught at once
        const others = student.guardians.filter((g) => g.userId !== pending.userId);
        const relation = RELATION_LABEL[pending.relation].toLowerCase();
        const items: InboxItem[] = others.map((g) => ({
          userId: g.userId,
          category: "notice",
          urgent: true,
          title: `${me.name} can now see ${first}`,
          body:
            g.userId === pending.onRecord
              ? `${me.name} was added as ${first}'s ${relation} in the school app, with the code sent to your phone. If no one in the family asked for this, tell the school office.`
              : confirmedBy
                ? `${me.name} was added as ${first}'s ${relation} in the school app, with the code sent to ${confirmedBy}'s phone. If no one in the family asked for this, tell the school office.`
                : `${me.name} was added as ${first}'s ${relation} in the school app, with the code sent to the parent's phone. If no one in the family asked for this, tell the school office.`,
          data: { studentId: student.id },
        }));
        queue = await this.notify.inbox(tx, school.id, items);

        const role = await tx.role.findFirst({ where: { schoolId: school.id, key: "parent" }, select: { id: true } });
        const m = role
          ? await tx.membership.findFirst({ where: { schoolId: school.id, userId: pending.userId, roleId: role.id, status: "active" }, select: { id: true } })
          : null;
        const label = (await currentClassLabels(tx, school.id, [student.id])).get(student.id) ?? null;
        return { student: { name: student.name, classLabel: label }, membershipId: m && m.id !== c.who.membershipId ? m.id : null, told: items.length };
      },
      { userId: pending.userId },
    );
    if (queue.length) await this.notify.queue({ schoolId: school.id, notificationIds: queue, kind: "notice" });
    await this.redis.del(this.missKey(pending.userId));
    return { school: { code: school.code, name: school.name }, ...result };
  }

  // ---------------------------------------------------------------- limits

  private key = (id: string) => `erp:link:req:${id}`;
  private missKey = (userId: string) => `erp:link:miss:${userId}`;
  private hash = (id: string, code: string) => createHash("sha256").update(`${id}:${code}`).digest("hex");

  /** Too many wrong admission numbers or dates of birth: wait an hour. */
  private async assertNotBlocked(userId: string) {
    const n = Number(await this.redis.get(this.missKey(userId)));
    if (n >= MISSES_PER_HOUR) {
      const ttl = await this.redis.ttl(this.missKey(userId));
      throw Errors.rateLimited(`Too many details didn't match. Try again in ${Math.max(1, Math.ceil(ttl / 60))} minutes, or ask the school office.`);
    }
  }

  private async miss(userId: string) {
    await this.redis.multi().incr(this.missKey(userId)).expire(this.missKey(userId), 3600, "NX").exec();
  }

  /** May a code go out now? Seconds to wait (0 = yes), counting the send. */
  private async sendSlot(userId: string): Promise<number> {
    const cool = `erp:link:cool:${userId}`;
    const hour = `erp:link:hour:${userId}`;
    const ttl = await this.redis.ttl(cool);
    if (ttl > 0) return ttl;
    if (Number(await this.redis.get(hour)) >= SENDS_PER_HOUR) return Math.max(60, await this.redis.ttl(hour));
    await this.redis.multi().set(cool, "1", "EX", LINK_RESEND_SECONDS).incr(hour).expire(hour, 3600, "NX").exec();
    return 0;
  }
}
