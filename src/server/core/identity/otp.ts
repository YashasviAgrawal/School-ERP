import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/server/db/client";
import { rateLimit } from "@/server/core/http/rate-limit";
import { AppError, Errors } from "@/server/core/http/errors";
import { otpCodes } from "./schema";
import { keyedHash, randomOtp, safeEqual } from "./crypto";
import { isDevOtpVisible, smsProvider } from "./sms";

const OTP_TTL_SEC = 5 * 60;
const MAX_VERIFY_ATTEMPTS = 5;
type Purpose = "login" | "second_factor" | "change_mobile";

/**
 * OTP limits (doc "Security"): a few attempts per number, short expiry,
 * rate limits per number and per network address.
 */
export async function sendOtp(mobile: string, purpose: Purpose, ip?: string | null) {
  await rateLimit(`otp:mobile:${mobile}`, 5, 15 * 60);
  if (ip) await rateLimit(`otp:ip:${ip}`, 30, 15 * 60);

  const code = randomOtp();
  await db.insert(otpCodes).values({
    mobile,
    purpose,
    codeHash: keyedHash(`${mobile}:${purpose}:${code}`),
    expiresAt: new Date(Date.now() + OTP_TTL_SEC * 1000),
    ip: ip ?? null,
  });
  await smsProvider().send({ to: mobile, text: `${code} is your VPS verification code. It expires in 5 minutes. Do not share it with anyone.` });
  return { expiresInSec: OTP_TTL_SEC, devCode: isDevOtpVisible() ? code : undefined };
}

export async function verifyOtp(mobile: string, purpose: Purpose, code: string) {
  const [row] = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.mobile, mobile), eq(otpCodes.purpose, purpose), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date())))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!row) throw new AppError("OTP_EXPIRED", "This code has expired. Please request a new one.", 400);
  if (row.attempts >= MAX_VERIFY_ATTEMPTS) throw Errors.rateLimited("Too many wrong codes. Please request a new one.");

  const ok = safeEqual(row.codeHash, keyedHash(`${mobile}:${purpose}:${code.trim()}`));
  if (!ok) {
    await db.update(otpCodes).set({ attempts: row.attempts + 1 }).where(eq(otpCodes.id, row.id));
    throw new AppError("OTP_INVALID", "That code is not right. Please check and try again.", 400);
  }
  await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, row.id));
}
