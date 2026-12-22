import { z } from "zod";

/** A calendar day, YYYY-MM-DD, in the school's time zone. */
export const IsoDate = z.iso.date();
export const IsoDateTime = z.iso.datetime({ offset: true });
export const Uuid = z.uuid();

/** Every error the API sends has this one shape. */
export const ApiErrorBody = z.object({
  error: z.object({
    code: z.string().describe("Stable machine code, e.g. NOT_FOUND, VALIDATION_FAILED, FORBIDDEN"),
    message: z.string().describe("A sentence a school office can act on"),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

export const HealthResponse = z.object({
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  checks: z.record(z.string(), z.object({ ok: z.boolean(), ms: z.number() })),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/** Cursor pages for every list. */
export const Page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** The year a family screen shows, with whether it is the current one. */
export const FamilyYear = z.object({ id: z.uuid(), name: z.string(), current: z.boolean() });
export type FamilyYear = z.infer<typeof FamilyYear>;
