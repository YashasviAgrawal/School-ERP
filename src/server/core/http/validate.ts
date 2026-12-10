import type { z } from "zod";
import { Errors } from "./errors";

/** Validate input with a zod schema; the first problem becomes a friendly VALIDATION_FAILED. */
export function parseInput<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const r = schema.safeParse(raw);
  if (!r.success) throw Errors.validation(r.error.issues[0]?.message ?? "Some fields are missing or invalid.", r.error.flatten().fieldErrors);
  return r.data;
}
