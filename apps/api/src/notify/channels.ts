import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { env } from "../config/env";

/*
 * Push and WhatsApp, each behind one interface like SMS. In development the
 * console drivers log what would be sent and keep the last messages, so a
 * test or a person at the terminal can see a push "arrive".
 */

// ---------------------------------------------------------------------------
// Push (Expo's push service, on top of Firebase and APNs)
// ---------------------------------------------------------------------------

export type PushMessage = {
  /** one Expo push token */
  to: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  /** urgent messages ring even in a muted channel on Android */
  priority?: "default" | "high";
};
export type PushResult = { to: string; ok: boolean; id?: string; error?: string; /** the app was removed: stop sending to this token */ gone?: boolean };

export interface PushSender {
  readonly provider: string;
  send(messages: PushMessage[]): Promise<PushResult[]>;
}
export const PUSH_SENDER = Symbol("PUSH_SENDER");

@Injectable()
export class ConsolePushSender implements PushSender {
  readonly provider = "console";
  private readonly log = new Logger("Push");
  readonly outbox: (PushMessage & { at: Date })[] = [];

  send(messages: PushMessage[]) {
    for (const m of messages) {
      this.outbox.push({ ...m, at: new Date() });
      if (this.outbox.length > 200) this.outbox.shift();
      this.log.log(`to ${m.to.slice(0, 26)}…: ${m.title} — ${m.body}`);
    }
    return Promise.resolve(messages.map((m, i) => ({ to: m.to, ok: true, id: `console-${Date.now()}-${i}` })));
  }

  lastTo(token: string) {
    return [...this.outbox].reverse().find((m) => m.to === token);
  }
}

/** https://docs.expo.dev/push-notifications/sending-notifications/ : up to 100 messages a request. */
export class ExpoPushSender implements PushSender {
  readonly provider = "expo";
  constructor(
    private readonly accessToken?: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(messages: PushMessage[]) {
    const out: PushResult[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await this.fetchFn("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(
          chunk.map((m) => ({ to: m.to, title: m.title, body: m.body, data: m.data ?? {}, sound: "default", priority: m.priority ?? "default" })),
        ),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: { status: string; id?: string; message?: string; details?: { error?: string } }[] };
      if (!res.ok || !Array.isArray(body.data)) {
        for (const m of chunk) out.push({ to: m.to, ok: false, error: `Expo push: HTTP ${res.status}` });
        continue;
      }
      chunk.forEach((m, j) => {
        const t = body.data![j];
        if (t?.status === "ok") out.push({ to: m.to, ok: true, id: t.id });
        else out.push({ to: m.to, ok: false, error: t?.message ?? "Expo push failed", gone: t?.details?.error === "DeviceNotRegistered" });
      });
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// WhatsApp (Meta's Cloud API, approved templates only)
// ---------------------------------------------------------------------------

export type WhatsAppMessage = { to: string; template: string; language: "en" | "hi"; params: string[] };

export interface WhatsAppSender {
  readonly provider: string;
  send(msg: WhatsAppMessage): Promise<{ id: string }>;
}
export const WHATSAPP_SENDER = Symbol("WHATSAPP_SENDER");

@Injectable()
export class ConsoleWhatsAppSender implements WhatsAppSender {
  readonly provider = "console";
  private readonly log = new Logger("WhatsApp");
  readonly outbox: (WhatsAppMessage & { at: Date })[] = [];

  send(msg: WhatsAppMessage) {
    this.outbox.push({ ...msg, at: new Date() });
    if (this.outbox.length > 50) this.outbox.shift();
    this.log.log(`to ${msg.to} [${msg.template}/${msg.language}]: ${msg.params.join(" | ")}`);
    return Promise.resolve({ id: `console-${Date.now()}` });
  }
}

/** https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-message-templates */
export class CloudWhatsAppSender implements WhatsAppSender {
  readonly provider = "whatsapp-cloud";
  constructor(
    private readonly token: string,
    private readonly phoneNumberId: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(msg: WhatsAppMessage) {
    const res = await this.fetchFn(`https://graph.facebook.com/v21.0/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: msg.to.replace(/^\+/, ""),
        type: "template",
        template: {
          name: msg.template,
          language: { code: msg.language === "hi" ? "hi" : "en" },
          components: [{ type: "body", parameters: msg.params.map((text) => ({ type: "text", text })) }],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
    if (!res.ok || !body.messages?.[0]) throw new Error(`WhatsApp: ${body.error?.message ?? res.status}`);
    return { id: body.messages[0].id };
  }
}

/** Off: the platform has no WhatsApp number yet; the school's settings can't turn it on. */
export class NoWhatsApp implements WhatsAppSender {
  readonly provider = "off";
  send(): Promise<{ id: string }> {
    return Promise.reject(new Error("WhatsApp isn't set up on this platform."));
  }
}

export function pushSender(): PushSender {
  const e = env();
  return e.PUSH_DRIVER === "expo" ? new ExpoPushSender(e.EXPO_ACCESS_TOKEN) : new ConsolePushSender();
}

export function whatsAppSender(): WhatsAppSender {
  const e = env();
  if (e.WHATSAPP_DRIVER === "cloud") return new CloudWhatsAppSender(e.WHATSAPP_TOKEN!, e.WHATSAPP_PHONE_NUMBER_ID!);
  return e.WHATSAPP_DRIVER === "console" ? new ConsoleWhatsAppSender() : new NoWhatsApp();
}

@Global()
@Module({
  providers: [
    { provide: PUSH_SENDER, useFactory: pushSender },
    { provide: WHATSAPP_SENDER, useFactory: whatsAppSender },
  ],
  exports: [PUSH_SENDER, WHATSAPP_SENDER],
})
export class ChannelsModule {}
