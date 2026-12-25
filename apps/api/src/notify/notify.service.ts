import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { DEFAULT_NOTIFY_SETTINGS, NotifySettings, type NotifyKind, maskPhone as mask } from "@erp/contracts";
import { env } from "../config/env";
import { sayItem, langOf } from "../common/speak";
import { DB, type Db, type Tx } from "../db/db.module";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { PUSH_SENDER, type PushMessage, type PushResult, type PushSender, WHATSAPP_SENDER, type WhatsAppSender } from "./channels";
import { SMS_SENDER, type SmsSender } from "./sms";

/** Why a push was skipped for someone with no phone signed in: the notice detail counts these. */
export const NO_APP = "No app on a phone";

export const DELIVER_JOB = "deliver";

/** A message for one person's inbox. */
export type InboxItem = { userId: string; category: string; title: string; body: string; urgent?: boolean; data?: Record<string, string> };

/** What the worker needs besides the inbox rows: which rule applies and the SMS and WhatsApp wording. */
export type DeliverJob = {
  schoolId: string;
  notificationIds: string[];
  kind: NotifyKind;
  /** the SMS text, inside its DLT template */
  sms?: { text: string; dltTemplateId: string };
  /** the approved WhatsApp template and its values */
  whatsapp?: { template: string; params: string[] };
};

type Delivery = {
  notificationId: string;
  channel: "push" | "sms" | "whatsapp";
  status: "sent" | "failed" | "skipped";
  target?: string | null;
  provider?: string | null;
  providerId?: string | null;
  error?: string | null;
};

/** The number as the delivery log keeps it: masked, never whole. */
const maskPhone = (p: string | null | undefined) => (p ? mask(p) : null);

/** The school's channel rules, with anything missing taken from the defaults. */
export function notifySettings(raw: unknown): NotifySettings {
  const r = NotifySettings.safeParse({ ...DEFAULT_NOTIFY_SETTINGS, ...(raw && typeof raw === "object" ? raw : {}) });
  return r.success ? r.data : DEFAULT_NOTIFY_SETTINGS;
}

/** The first day of this month in India, for the monthly SMS count. */
export function monthStart(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60_000);
}

/**
 * notify(): every message goes into the person's inbox in the caller's
 * transaction (so it is there even if every push fails), and the worker then
 * delivers it: a push to each of their phones unless they muted the category
 * (urgent always rings), and an SMS or WhatsApp message where the school's
 * rules say so ("never", "only people without the app", "everyone"). Each
 * attempt is logged in notification_deliveries.
 */
@Injectable()
export class NotifyService implements OnModuleInit {
  private readonly log = new Logger("Notify");

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jobs: JobsService,
    @Inject(PUSH_SENDER) private readonly push: PushSender,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(WHATSAPP_SENDER) private readonly whatsapp: WhatsAppSender,
  ) {}

  onModuleInit() {
    processor("notify", DELIVER_JOB, (job) => this.deliver(job.data as DeliverJob));
  }

  /** What the platform can send besides the app. */
  available() {
    return { sms: true, whatsapp: this.whatsapp.provider !== "off" };
  }

  /** Put messages in people's inboxes, inside the caller's school transaction. Returns their ids for queue(). */
  async inbox(tx: Tx, schoolId: string, items: InboxItem[]): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < items.length; i += 1000) {
      const rows = await tx.notification.createManyAndReturn({
        data: items.slice(i, i + 1000).map((m) => ({
          schoolId,
          userId: m.userId,
          category: m.category,
          title: m.title.slice(0, 200),
          body: m.body.slice(0, 1000),
          urgent: m.urgent ?? false,
          data: m.data ?? {},
        })),
        select: { id: true },
      });
      ids.push(...rows.map((r) => r.id));
    }
    return ids;
  }

  /** After the transaction has committed: hand the messages to the worker, 500 a job. */
  async queue(job: DeliverJob) {
    for (let i = 0; i < job.notificationIds.length; i += 500) {
      await this.jobs.add("notify", DELIVER_JOB, { ...job, notificationIds: job.notificationIds.slice(i, i + 500) });
    }
  }

  /** The worker's part. Safe to run twice: a message that already has deliveries is skipped. */
  async deliver(job: DeliverJob) {
    const { schoolId } = job;
    // read and plan inside the school's transaction, send outside it, then log
    const plan = await this.db.school(schoolId, async (tx) => {
      const done = new Set(
        (await tx.notificationDelivery.findMany({ where: { schoolId, notificationId: { in: job.notificationIds } }, select: { notificationId: true } })).map(
          (d) => d.notificationId,
        ),
      );
      const rows = (await tx.notification.findMany({ where: { schoolId, id: { in: job.notificationIds } } })).filter((r) => !done.has(r.id));
      if (!rows.length) return null;
      const userIds = [...new Set(rows.map((r) => r.userId))];
      const [school, devices, prefs, users, smsUsed] = await Promise.all([
        tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, notify: true, plan: { select: { limits: true } } } }),
        tx.pushDevice.findMany({ where: { userId: { in: userIds }, disabledAt: null, OR: [{ brandSchoolId: null }, { brandSchoolId: schoolId }] } }),
        tx.notificationPref.findMany({ where: { schoolId, userId: { in: userIds } } }),
        tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, phone: true } }),
        tx.notificationDelivery.count({ where: { schoolId, channel: "sms", status: "sent", createdAt: { gte: monthStart() } } }),
      ]);
      const limit = (school.plan?.limits as { smsPerMonth?: number } | null)?.smsPerMonth ?? null;
      return { rows, devices, prefs, users, smsUsed, limit, schoolName: school.name, rules: notifySettings(school.notify)[job.kind] };
    });
    if (!plan) return { delivered: 0 };

    const devicesOf = new Map<string, { token: string; locale: string; brandSchoolId: string | null }[]>();
    for (const d of plan.devices) devicesOf.set(d.userId, [...(devicesOf.get(d.userId) ?? []), d]);
    const muted = new Map(plan.prefs.map((p) => [p.userId, new Set(p.muted)]));
    const phoneOf = new Map(plan.users.map((u) => [u.id, u.phone]));
    const out: Delivery[] = [];
    const pushes: { notificationId: string; msg: PushMessage }[] = [];
    let smsLeft = plan.limit === null ? Infinity : Math.max(0, plan.limit - plan.smsUsed);

    for (const n of plan.rows) {
      const tokens = devicesOf.get(n.userId) ?? [];
      const hasApp = tokens.length > 0;
      if (!hasApp) out.push({ notificationId: n.id, channel: "push", status: "skipped", error: NO_APP });
      else if (!n.urgent && muted.get(n.userId)?.has(n.category))
        out.push({ notificationId: n.id, channel: "push", status: "skipped", error: "Muted by them" });
      else
        for (const { token: to, locale, brandSchoolId } of tokens) {
          // in the language that phone's app is in
          const said = sayItem(n, langOf(locale));
          pushes.push({
            notificationId: n.id,
            msg: {
              to,
              title: said.title,
              // the common app carries every school's alerts, so each says which school it is from
              body: brandSchoolId ? said.body : tagSchool(plan.schoolName, said.body),
              // which school, so a tap opens it there (switching to it first if the app is in another school)
              data: { ...(n.data as Record<string, string>), notificationId: n.id, schoolId },
              priority: n.urgent ? "high" : "default",
            },
          });
        }

      const wants = (rule: "never" | "no_app" | "always") => rule === "always" || (rule === "no_app" && !hasApp);
      const phone = phoneOf.get(n.userId) ?? null;
      if (job.sms && wants(plan.rules.sms)) {
        if (!phone) out.push({ notificationId: n.id, channel: "sms", status: "skipped", error: "No mobile number" });
        else if (smsLeft <= 0)
          out.push({ notificationId: n.id, channel: "sms", status: "skipped", target: maskPhone(phone), error: "The plan's SMS for this month are used up" });
        else {
          smsLeft--;
          out.push(
            await this.sms.send({ to: phone, text: job.sms.text, dltTemplateId: job.sms.dltTemplateId, senderId: env().SMS_SENDER_ID, schoolId }).then(
              (r): Delivery => ({
                notificationId: n.id,
                channel: "sms",
                status: "sent",
                target: maskPhone(phone),
                provider: this.sms.provider,
                providerId: r.id,
              }),
              (e: Error): Delivery => ({
                notificationId: n.id,
                channel: "sms",
                status: "failed",
                target: maskPhone(phone),
                provider: this.sms.provider,
                error: e.message.slice(0, 300),
              }),
            ),
          );
        }
      }
      if (job.whatsapp && wants(plan.rules.whatsapp) && this.whatsapp.provider !== "off") {
        if (!phone) out.push({ notificationId: n.id, channel: "whatsapp", status: "skipped", error: "No mobile number" });
        else
          out.push(
            await this.whatsapp.send({ to: phone, template: job.whatsapp.template, language: "en", params: job.whatsapp.params }).then(
              (r): Delivery => ({
                notificationId: n.id,
                channel: "whatsapp",
                status: "sent",
                target: maskPhone(phone),
                provider: this.whatsapp.provider,
                providerId: r.id,
              }),
              (e: Error): Delivery => ({
                notificationId: n.id,
                channel: "whatsapp",
                status: "failed",
                target: maskPhone(phone),
                provider: this.whatsapp.provider,
                error: e.message.slice(0, 300),
              }),
            ),
          );
      }
    }

    const gone: string[] = [];
    if (pushes.length) {
      const results: PushResult[] = await this.push
        .send(pushes.map((p) => p.msg))
        .catch((e: Error) => pushes.map((p): PushResult => ({ to: p.msg.to, ok: false, error: e.message })));
      // one row per message: sent when any of the person's phones took it
      const byNote = new Map<string, { ok: number; ids: string[]; errors: string[]; devices: number }>();
      pushes.forEach((p, i) => {
        const r: PushResult = results[i] ?? { to: p.msg.to, ok: false, error: "No answer from the push service" };
        const agg = byNote.get(p.notificationId) ?? { ok: 0, ids: [], errors: [], devices: 0 };
        agg.devices++;
        if (r.ok) {
          agg.ok++;
          if (r.id) agg.ids.push(r.id);
        } else if (r.error) agg.errors.push(r.error);
        if (r.gone) gone.push(p.msg.to);
        byNote.set(p.notificationId, agg);
      });
      for (const [notificationId, a] of byNote)
        out.push({
          notificationId,
          channel: "push",
          status: a.ok ? "sent" : "failed",
          target: a.devices === 1 ? "1 phone" : `${a.devices} phones`,
          provider: this.push.provider,
          providerId: a.ids[0] ?? null,
          error: a.ok ? null : (a.errors[0] ?? null)?.slice(0, 300),
        });
    }

    await this.db.school(schoolId, async (tx) => {
      for (let i = 0; i < out.length; i += 1000) await tx.notificationDelivery.createMany({ data: out.slice(i, i + 1000).map((d) => ({ schoolId, ...d })) });
      if (gone.length) await tx.pushDevice.updateMany({ where: { token: { in: gone } }, data: { disabledAt: new Date() } });
    });
    const sent = out.filter((d) => d.status === "sent").length;
    this.log.log(`school ${schoolId}: ${plan.rows.length} messages, ${sent} deliveries sent, ${out.filter((d) => d.status === "failed").length} failed`);
    return { delivered: sent };
  }
}

/** "St. Anthony's Public School · Aarav was marked absent…": a common-app push, tagged with its school. */
export function tagSchool(school: string, body: string): string {
  return body ? `${school} · ${body}` : school;
}
