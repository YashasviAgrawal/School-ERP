import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Secrets a school gives us (its payment gateway's key secret) are encrypted at rest with
 * AES-256-GCM under SECRETS_KEY, and never shown again. Stored as "v1.<iv>.<tag>.<data>".
 */
function key() {
  const raw = process.env.SECRETS_KEY;
  if (!raw || raw.length < 32) throw new Error("SECRETS_KEY is not set (32 or more characters); it encrypts payment gateway secrets.");
  // any long random string works; hashing gives exactly 32 bytes
  return createHash("sha256").update(raw).digest();
}

export function secretsReady() {
  return (process.env.SECRETS_KEY ?? "").length >= 32;
}

export function sealSecret(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function openSecret(sealed: string | null | undefined) {
  if (!sealed) return null;
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable secret");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}
