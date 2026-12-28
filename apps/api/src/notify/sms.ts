import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { env } from "../config/env";

/**
 * Text messages go through one interface. Indian providers need each
 * message's DLT template id, so it travels with the message. The console
 * sender logs the exact payload and keeps the last messages for tests;
 * MSG91 sends for real.
 */
export type SmsMessage = { to: string; text: string; dltTemplateId: string; senderId: string; schoolId?: string | null };

export interface SmsSender {
  readonly provider: string;
  send(msg: SmsMessage): Promise<{ id: string }>;
}

export const SMS_SENDER = Symbol("SMS_SENDER");

@Injectable()
export class ConsoleSmsSender implements SmsSender {
  readonly provider = "console";
  private readonly log = new Logger("SMS");
  /** the most recent messages (development and tests only) */
  readonly outbox: (SmsMessage & { at: Date })[] = [];

  send(msg: SmsMessage) {
    if (env().NODE_ENV !== "production") {
      this.outbox.push({ ...msg, at: new Date() });
      if (this.outbox.length > 50) this.outbox.shift();
    }
    // the code itself is only logged on a developer machine, or on a test copy that asks for it
    const text = env().NODE_ENV === "development" || env().SMS_LOG_CODES ? msg.text : msg.text.replace(/\d{6}/g, "******");
    this.log.log(`to ${msg.to} [DLT ${msg.dltTemplateId}, ${msg.senderId}]: ${text}`);
    return Promise.resolve({ id: `console-${Date.now()}` });
  }

  /** the last message sent to a number (tests) */
  lastTo(to: string) {
    return [...this.outbox].reverse().find((m) => m.to === to);
  }
}

/**
 * MSG91's transactional route with the DLT template id on every message
 * (https://docs.msg91.com). The number goes without the plus sign.
 */
export class Msg91SmsSender implements SmsSender {
  readonly provider = "msg91";
  constructor(
    private readonly authKey: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(msg: SmsMessage) {
    const q = new URLSearchParams({
      authkey: this.authKey,
      mobiles: msg.to.replace(/^\+/, ""),
      message: msg.text,
      sender: msg.senderId,
      route: "4",
      country: "0",
      DLT_TE_ID: msg.dltTemplateId,
      response: "json",
    });
    const res = await this.fetchFn(`https://api.msg91.com/api/sendhttp.php?${q}`, { method: "GET", signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || body.type !== "success") throw new Error(`MSG91: ${body.message ?? res.status}`);
    return { id: String(body.message ?? "") };
  }
}

export function smsSender(): SmsSender {
  const e = env();
  return e.SMS_DRIVER === "msg91" ? new Msg91SmsSender(e.MSG91_AUTH_KEY!) : new ConsoleSmsSender();
}

@Global()
@Module({
  providers: [{ provide: SMS_SENDER, useFactory: smsSender }],
  exports: [SMS_SENDER],
})
export class SmsModule {}
