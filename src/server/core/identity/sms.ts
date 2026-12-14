/**
 * SMS provider adapter. The console provider prints messages to the server log
 * and keeps the last few in memory so the dev UI can show the OTP.
 * Add an MSG91 / Twilio / WhatsApp adapter here when a provider is chosen.
 */
export type SmsMessage = { to: string; text: string };

type Provider = { send(msg: SmsMessage): Promise<void> };

const g = globalThis as unknown as { __vpsDevSms?: { to: string; text: string; at: number }[] };
const devInbox = (g.__vpsDevSms ??= []);

const consoleProvider: Provider = {
  async send(msg) {
    devInbox.unshift({ ...msg, at: Date.now() });
    devInbox.length = Math.min(devInbox.length, 50);
    console.log(`\n📱 [sms → ${msg.to}] ${msg.text}\n`);
  },
};

export function smsProvider(): Provider {
  switch (process.env.SMS_PROVIDER ?? "console") {
    default:
      return consoleProvider;
  }
}

export function isDevOtpVisible() {
  return (process.env.OTP_PROVIDER ?? "console") === "console" && process.env.NODE_ENV !== "production";
}
