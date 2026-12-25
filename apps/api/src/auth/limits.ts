import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Redis } from "ioredis";
import { AppError } from "../common/errors";
import { REDIS } from "../common/redis.module";

/**
 * Sign-in limits, kept in Redis so every API copy shares them. These keys
 * are about an account, not a school's data, so they live under erp:auth:.
 *
 *  - wrong passwords: 5 in 15 minutes locks that account's password sign-in
 *    for 15 minutes (an SMS code still works)
 *  - sign-in codes: one every 30 seconds and 5 an hour per number
 */
export const PASSWORD_TRIES = 5;
export const LOCK_SECONDS = 15 * 60;
export const OTP_COOLDOWN_SECONDS = 30;
export const OTP_PER_HOUR = 5;

export const locked = (minutes: number) =>
  new AppError(
    "SIGN_IN_LOCKED",
    minutes === 1
      ? "Too many wrong attempts. Try again in 1 minute, or sign in with a code sent to your phone."
      : `Too many wrong attempts. Try again in ${minutes} minutes, or sign in with a code sent to your phone.`,
    HttpStatus.TOO_MANY_REQUESTS,
  );

@Injectable()
export class SignInLimits {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(kind: string, id: string) {
    return `erp:auth:fail:${kind}:${id.toLowerCase()}`;
  }

  /** Throws while the account is locked. */
  async assertOpen(kind: string, id: string) {
    const k = this.key(kind, id);
    const n = Number(await this.redis.get(k));
    if (n >= PASSWORD_TRIES) {
      const ttl = await this.redis.ttl(k);
      throw locked(Math.max(1, Math.ceil(ttl / 60)));
    }
  }

  async fail(kind: string, id: string) {
    const k = this.key(kind, id);
    const n = await this.redis.incr(k);
    if (n === 1 || n === PASSWORD_TRIES) await this.redis.expire(k, LOCK_SECONDS);
    return n;
  }

  async clear(kind: string, id: string) {
    await this.redis.del(this.key(kind, id));
  }

  /** May a code be sent to this number now? Returns seconds to wait (0 = yes) and counts the send. */
  async otpSend(phone: string): Promise<number> {
    const cool = `erp:auth:otp:cool:${phone}`;
    const hour = `erp:auth:otp:hour:${phone}`;
    const ttl = await this.redis.ttl(cool);
    if (ttl > 0) return ttl;
    const n = Number(await this.redis.get(hour));
    if (n >= OTP_PER_HOUR) return Math.max(60, await this.redis.ttl(hour));
    await this.redis.multi().set(cool, "1", "EX", OTP_COOLDOWN_SECONDS).incr(hour).expire(hour, 3600, "NX").exec();
    return 0;
  }

  /** An authenticator code works once: the step is remembered for 90 seconds. */
  async useTotpStep(platformUserId: string, step: number) {
    const ok = await this.redis.set(`erp:auth:totp:${platformUserId}:${step}`, "1", "EX", 90, "NX");
    return ok === "OK";
  }
}
