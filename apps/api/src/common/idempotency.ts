import { createHash } from "node:crypto";
import { type CallHandler, type ExecutionContext, Inject, Injectable, Logger, type NestInterceptor, StreamableFile } from "@nestjs/common";
import type { Request, Response } from "express";
import type { Redis } from "ioredis";
import { catchError, from, mergeMap, type Observable, of } from "rxjs";
import type { PlatformAccess, SchoolAccess } from "../auth/access";
import { Errors } from "./errors";
import { REDIS } from "./redis.module";

/*
 * Submit actions take an idempotency key (the design: "Submit actions
 * (attendance, marks, requests) take an idempotency key, so a retry on a weak
 * network never submits twice"). A write that carries an Idempotency-Key is
 * done once for that person and key:
 *
 *   - a retry with the same key and the same request gets the first answer
 *     again, with Idempotent-Replayed: true, and nothing is done twice;
 *   - one that arrives while the first is still being saved is told so (409);
 *   - the same key with a different request is refused (422).
 *
 * Answers are kept for a day, up to 64 KB each. A request that fails isn't
 * kept, so it can be tried again with the same key. Without the header nothing changes. Sign-in
 * routes (tokens, cookies) and calls nobody is signed in for are never kept.
 */

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const REPLAYED_HEADER = "Idempotent-Replayed";
const KEEP_SECONDS = 24 * 60 * 60;
/** how long a request may take before a retry with its key is let through */
const WORKING_SECONDS = 120;
const KEY = /^[A-Za-z0-9_.:-]{8,200}$/;
/** answers larger than this aren't kept (a retry of one is done again, as without a key) */
export const KEEP_AT_MOST = 64 * 1024;

type Stored = { state: "working"; request: string } | { state: "done"; request: string; body: unknown };

/** Whose key it is: a key belongs to one person (at one school), never shared. */
function owner(auth: SchoolAccess | PlatformAccess | undefined) {
  if (!auth) return null;
  return auth.kind === "school" ? `s:${auth.schoolId}:${auth.userId}` : `p:${auth.platformUserId}`;
}

/** The request a key was first used for: method, path with its query, and body. */
export function fingerprint(req: Pick<Request, "method" | "originalUrl" | "body">) {
  return createHash("sha256")
    .update(`${req.method} ${req.originalUrl}\n${JSON.stringify(req.body ?? null)}`)
    .digest("base64url");
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly log = new Logger("Idempotency");

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const req = context.switchToHttp().getRequest<Request & { auth?: SchoolAccess | PlatformAccess }>();
    const res = context.switchToHttp().getResponse<Response>();
    const raw = req.headers[IDEMPOTENCY_HEADER];
    if (raw === undefined || req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next.handle();
    const who = owner(req.auth);
    if (!who || /\/auth\//.test(req.path)) return next.handle();
    const key = Array.isArray(raw) ? raw[0]! : raw;
    if (!KEY.test(key)) throw Errors.validation("The Idempotency-Key header must be 8 to 200 letters, digits, dots, colons, dashes or underscores.");

    const slot = `erp:idem:${who}:${key}`;
    const request = fingerprint(req);
    return from(this.claim(slot, request)).pipe(
      mergeMap((first) => {
        if (first === "unavailable") return next.handle();
        if (first !== "mine") {
          if (first.request !== request) throw Errors.validation("This key was already used for a different request. Send it again as a new one.");
          if (first.state === "working")
            throw Errors.conflict("REQUEST_IN_PROGRESS", "This is still being saved. Wait a moment, then check before sending it again.");
          res.setHeader(REPLAYED_HEADER, "true");
          return of(first.body);
        }
        // the answer is kept before it is sent, so a quick retry finds it
        return next.handle().pipe(
          mergeMap(async (body) => {
            await this.keep(slot, request, body, res);
            return body;
          }),
          catchError(async (e: unknown) => {
            await this.release(slot);
            throw e;
          }),
        );
      }),
    );
  }

  /** "mine" when this request is the first with its key; what is stored when it isn't. */
  private async claim(slot: string, request: string): Promise<"mine" | "unavailable" | Stored> {
    try {
      for (let i = 0; i < 2; i++) {
        const working: Stored = { state: "working", request };
        if (await this.redis.set(slot, JSON.stringify(working), "EX", WORKING_SECONDS, "NX")) return "mine";
        const stored = await this.redis.get(slot);
        // gone between the two calls (it expired, or the first failed): try once more
        if (stored) return JSON.parse(stored) as Stored;
      }
      return "mine";
    } catch (e) {
      // without the store a retry could go through twice; refusing every save would be worse
      this.log.warn(`can't reach the store, sending without the key: ${(e as Error).message}`);
      return "unavailable";
    }
  }

  private async keep(slot: string, request: string, body: unknown, res: Pick<Response, "headersSent">) {
    try {
      // a file or a stream is sent once, and so is an answer the route wrote itself: a retry of those is done again
      if (body instanceof StreamableFile || Buffer.isBuffer(body) || res.headersSent) return void (await this.redis.del(slot));
      const done = JSON.stringify({ state: "done", request, body: body ?? null } satisfies Stored);
      if (done.length > KEEP_AT_MOST) return void (await this.redis.del(slot));
      await this.redis.set(slot, done, "EX", KEEP_SECONDS);
    } catch (e) {
      this.log.warn(`couldn't keep the answer: ${(e as Error).message}`);
    }
  }

  private async release(slot: string) {
    await this.redis.del(slot).catch(() => undefined);
  }
}
