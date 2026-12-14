import type { z } from "zod";

export type Method = "get" | "post" | "put" | "delete";

/** One REST operation of a surface version: what it takes and what it answers. */
export type Operation = {
  method: Method;
  /** relative to the surface's base path, with `{name}` placeholders, e.g. `/students/{studentId}/attendance` */
  path: string;
  /** stable camelCase name; the typed client and the changelog use it */
  id: string;
  summary: string;
  description?: string;
  tag: string;
  /** a bearer token for the surface is needed (default true) */
  auth?: boolean;
  params?: Record<string, z.ZodType>;
  query?: Record<string, z.ZodType>;
  body?: z.ZodType;
  /** a submit action: send an Idempotency-Key so a retry never submits twice */
  idempotent?: boolean;
  /** the app must send X-Client-Id (sign-in endpoints) */
  clientId?: boolean;
  /** the 200 answer: a JSON schema, or a file of this media type */
  response: z.ZodType | { file: string };
  /** other statuses the endpoint answers with, all in the common error shape */
  errors: number[];
};

export const op = (o: Operation) => o;
