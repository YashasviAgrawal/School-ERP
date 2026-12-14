import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Compact HS256 JSON Web Tokens: base64url(header).base64url(claims).signature.
 * Only HS256 is accepted, whatever the header says, and `exp`, `aud` and
 * `typ` are always checked.
 */
export type Claims = Record<string, unknown> & { typ: string; aud: string; sub: string; iat: number; exp: number };

const HEADER = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");

function sign(data: string, secret: string) {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function signJwt(claims: Omit<Claims, "iat" | "exp">, secret: string, ttlSeconds: number, now = Date.now()): { token: string; exp: number } {
  const iat = Math.floor(now / 1000);
  const exp = iat + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...claims, iat, exp })).toString("base64url");
  const data = `${HEADER}.${body}`;
  return { token: `${data}.${sign(data, secret)}`, exp };
}

export function verifyJwt(token: string, secret: string, expect: { aud: string; typ: string }, now = Date.now()): Claims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, b, s] = parts as [string, string, string];
  let header: { alg?: string };
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { alg?: string };
  } catch {
    return null;
  }
  if (header.alg !== "HS256") return null;
  const want = Buffer.from(sign(`${h}.${b}`, secret));
  const got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let claims: Claims;
  try {
    claims = JSON.parse(Buffer.from(b, "base64url").toString("utf8")) as Claims;
  } catch {
    return null;
  }
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= now) return null;
  if (claims.aud !== expect.aud || claims.typ !== expect.typ || typeof claims.sub !== "string") return null;
  return claims;
}
