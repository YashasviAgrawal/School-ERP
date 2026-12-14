import { unstable_rethrow } from "next/navigation";
import { AppError } from "@/server/core/http/errors";
import type { ActionResult } from "@/lib/action";

/** Wrap a server action body: AppErrors become friendly results; Next.js redirects pass through. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message, details: err.details } };
    console.error("[action]", err);
    return { ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } };
  }
}
