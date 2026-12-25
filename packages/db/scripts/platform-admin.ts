import { randomBytes, randomInt } from "node:crypto";
import { Email } from "@erp/contracts";
import type { Tx } from "../src/client";
import { encryptSecret, hashPassword } from "../src/crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 without padding, as authenticator apps take keys. */
export function base32(buf: Buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Letters nobody misreads (no I, l, O or o), in groups, and three digits: "Hqzm-Vxbk-rRtw-482". */
export function temporaryPassword() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(0, letters.length)]).join("");
  return `${group()}-${group()}-${group()}-${String(randomInt(0, 1000)).padStart(3, "0")}`;
}

export type FirstAdmin = {
  email: string;
  name: string;
  /** shown once; the console asks for a new one at the first sign-in */
  password: string;
  /** the authenticator key, for typing into the app */
  authenticatorKey: string;
  /** the same key as a link (otpauth://), for apps that take one */
  otpauth: string;
  /** an existing platform account was made the super admin (and signed out everywhere) */
  updated: boolean;
};

/**
 * The first console super admin, on a database that has none signing in: a
 * new production database (the seed's people are demo data) or one where the
 * last super admin was turned off. Refuses while any active super admin
 * exists, as they add people from the console's Platform team page.
 *
 * The person gets a temporary password (changed at the first sign-in) and a
 * new authenticator key, sealed with SECRETS_KEY as the API does. An existing
 * account with that email keeps its id and history, and its sessions end.
 */
export async function makeFirstAdmin(tx: Tx, input: { email: string; name: string }, secretsKey: string): Promise<FirstAdmin> {
  const parsed = Email.safeParse(input.email);
  if (!parsed.success) throw new Error(`Not an email address: ${input.email}`);
  const email = parsed.data;
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) throw new Error("Give the person's name (at most 80 characters).");

  const active = await tx.platformUser.findFirst({ where: { role: "super_admin", active: true }, select: { email: true } });
  if (active) throw new Error(`${active.email} is a super admin already: add people from the console (Platform team).`);

  const password = temporaryPassword();
  const authenticatorKey = base32(randomBytes(20));
  const data = {
    name,
    passwordHash: await hashPassword(password),
    totpSecret: encryptSecret(authenticatorKey, secretsKey),
    mustChangePassword: true,
    role: "super_admin" as const,
    active: true,
  };
  const existing = await tx.platformUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    await tx.platformUser.update({ where: { id: existing.id }, data });
    await tx.platformSession.updateMany({ where: { platformUserId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
  } else {
    await tx.platformUser.create({ data: { email, ...data } });
  }

  const label = encodeURIComponent(`School ERP:${email}`);
  const otpauth = `otpauth://totp/${label}?secret=${authenticatorKey}&issuer=${encodeURIComponent("School ERP")}&algorithm=SHA1&digits=6&period=30`;
  return { email, name, password, authenticatorKey, otpauth, updated: Boolean(existing) };
}
