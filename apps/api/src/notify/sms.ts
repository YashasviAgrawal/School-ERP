import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { env } from "../config/env";

/**
 * Text messages go through one interface. Indian providers need each
 * message's DLT template id, so it travels with the message. Real providers
 * (MSG91, Gupshup…) arrive with notifications in Module 6; the console
 * sender logs the exact payload and keeps the last messages for tests.
 */
export type SmsMessage = { to: string; text: string; dltTemplateId: string; senderId: string; schoolId?: string | null };

export interface SmsSender {
  send(msg: SmsMessage): Promise<{ id: string }>;
}

export const SMS_SENDER = Symbol("SMS_SENDER");

@Injectable()
export class ConsoleSmsSender implements SmsSender {
  private readonly log = new Logger("SMS");
  /** the most recent messages (development and tests only) */
  readonly outbox: (SmsMessage & { at: Date })[] = [];

  send(msg: SmsMessage) {
    if (env().NODE_ENV !== "production") {
      this.outbox.push({ ...msg, at: new Date() });
      if (this.outbox.length > 50) this.outbox.shift();
    }
    // the code itself is only logged on a developer machine
    const text = env().NODE_ENV === "development" ? msg.text : msg.text.replace(/\d{6}/g, "******");
    this.log.log(`to ${msg.to} [DLT ${msg.dltTemplateId}, ${msg.senderId}]: ${text}`);
    return Promise.resolve({ id: `console-${Date.now()}` });
  }

  /** the last message sent to a number (tests) */
  lastTo(to: string) {
    return [...this.outbox].reverse().find((m) => m.to === to);
  }
}

@Global()
@Module({
  providers: [{ provide: SMS_SENDER, useClass: ConsoleSmsSender }],
  exports: [SMS_SENDER],
})
export class SmsModule {}
