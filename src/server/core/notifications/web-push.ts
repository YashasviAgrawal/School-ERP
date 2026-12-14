import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { importJWK, SignJWT, type CryptoKey } from "jose";

/**
 * Web push, for the installed teacher and parent apps (doc: "Delivered as a push notification").
 *
 * A phone's browser gives the app a subscription: the address of its push service (Google's for
 * Chrome on Android, Apple's for an iPhone app on the home screen, Mozilla's, Microsoft's) and two
 * keys. We send each alert to that address, encrypted to the phone's keys so the push service can't
 * read it (RFC 8291, "aes128gcm"), and signed with the school system's own key (VAPID, RFC 8292) so
 * no one else can send to our subscribers. No third-party account is needed.
 */

export type WebSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type WebPushPayload = { title: string; body?: string | null; url: string; tag?: string; icon?: string; badge?: string; urgent?: boolean };

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const unb64u = (s: string) => Buffer.from(s, "base64url");

/** The key pair the apps subscribe with. Without one, push goes to the server log instead. */
export function vapidKeys() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // who to contact about our pushes; Apple wants a mailto: or https: address
  const subject = process.env.VAPID_SUBJECT?.trim() || process.env.APP_URL || "http://localhost:3000";
  return { publicKey, privateKey, subject };
}

/** A new key pair, for `.env` (`npm run push:keys`). */
export function newVapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

/* ------------------------------------------------------------------ who we will send to */

/**
 * The push services browsers use. The server only ever sends to these, so a made-up "subscription"
 * can't make it call an address inside our own network. `WEB_PUSH_EXTRA_HOSTS` (host:port, comma-
 * separated) adds a local push service for development and tests.
 */
const PUSH_SERVICES = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];

export function pushServiceAllowed(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const extra = (process.env.WEB_PUSH_EXTRA_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (extra.includes(url.host.toLowerCase()) && (url.protocol === "https:" || url.protocol === "http:")) return true;
  return url.protocol === "https:" && !url.port && PUSH_SERVICES.some((re) => re.test(url.hostname.toLowerCase()));
}

/** Why a subscription can't be used, or null when it can. */
export function subscriptionProblem(sub: WebSubscription): string | null {
  if (sub.endpoint.length > 1000 || !pushServiceAllowed(sub.endpoint)) return "This browser's push service isn't supported.";
  const key = unb64u(sub.keys.p256dh);
  const auth = unb64u(sub.keys.auth);
  if (key.length !== 65 || key[0] !== 4 || auth.length !== 16) return "The browser's push keys are not valid.";
  try {
    // a point that isn't on the curve can't be encrypted to
    const probe = createECDH("prime256v1");
    probe.generateKeys();
    probe.computeSecret(key);
  } catch {
    return "The browser's push keys are not valid.";
  }
  return null;
}

/* ------------------------------------------------------------------ encryption (RFC 8291) */

const RECORD_SIZE = 4096;

/**
 * The alert, encrypted to the phone's keys: one aes128gcm record, with our one-off public key in
 * its header. `fixed` pins the random parts, for the RFC's worked example in the tests.
 */
export function encryptPayload(sub: WebSubscription, plaintext: Buffer, fixed?: { salt: Buffer; serverPrivateKey: Buffer }) {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.serverPrivateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = fixed?.salt ?? randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  if (plaintext.length + 17 > RECORD_SIZE) throw new Error("The alert is too long to send.");
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02 marks the last (and only) record; no padding
  const sealed = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

/* ------------------------------------------------------------------ signing (VAPID, RFC 8292) */

let signingKey: { raw: string; key: Promise<CryptoKey | Uint8Array> } | null = null;

function vapidSigningKey(publicKey: string, privateKey: string) {
  const raw = `${publicKey}.${privateKey}`;
  if (signingKey?.raw !== raw) {
    const pub = unb64u(publicKey);
    signingKey = { raw, key: importJWK({ kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: privateKey }, "ES256") };
  }
  return signingKey.key;
}

/** `Authorization: vapid t=…, k=…` for one push service (the token is good for 12 hours). */
export async function vapidAuthorization(endpoint: string, keys = vapidKeys()) {
  if (!keys) throw new Error("Web push keys are not set.");
  const jwt = await new SignJWT({ sub: keys.subject })
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setAudience(new URL(endpoint).origin)
    .setExpirationTime(Math.floor(Date.now() / 1000) + 12 * 3600)
    .sign(await vapidSigningKey(keys.publicKey, keys.privateKey));
  return `vapid t=${jwt}, k=${keys.publicKey}`;
}

/* ------------------------------------------------------------------ sending */

/**
 * Send one alert to one phone. "gone": the push service no longer knows this subscription (the app
 * was removed, or alerts were turned off in the phone's settings), so the phone should be forgotten.
 */
export async function sendWebPush(sub: WebSubscription, payload: WebPushPayload): Promise<"sent" | "gone"> {
  if (!pushServiceAllowed(sub.endpoint)) return "gone";
  const res = await fetch(sub.endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      // keep it for a day if the phone is off; urgent ones wake the phone
      TTL: String(payload.urgent ? 4 * 3600 : 24 * 3600),
      Urgency: payload.urgent ? "high" : "normal",
      ...(payload.tag ? { Topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) } : {}),
    },
    body: new Uint8Array(encryptPayload(sub, Buffer.from(JSON.stringify(payload)))),
  });
  if (res.status === 404 || res.status === 410) return "gone";
  if (res.status < 200 || res.status >= 300) throw new Error(`The push service answered ${res.status}.`);
  return "sent";
}
