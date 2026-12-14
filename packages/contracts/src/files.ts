import { z } from "zod";

/** Ask for an upload link (POST /files/uploads, Module 3 onwards). */
export const UploadRequest = z.object({
  purpose: z.string().regex(/^[a-z0-9-]+$/),
  contentType: z.string().min(3).max(120),
  size: z.number().int().positive(),
  name: z.string().trim().min(1).max(200).optional(),
});
export type UploadRequest = z.infer<typeof UploadRequest>;

/** Where to send the bytes: PUT to url with these headers, before expiresAt. */
export const UploadTicket = z.object({
  key: z.string(),
  url: z.string().url(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});
export type UploadTicket = z.infer<typeof UploadTicket>;

/** A stored file as the apps see it; `url` is a short-lived signed link. */
export const FileRef = z.object({
  id: z.string().uuid(),
  name: z.string().nullable(),
  purpose: z.string(),
  contentType: z.string(),
  size: z.number().int(),
  createdAt: z.string(),
  url: z.string().url().optional(),
});
export type FileRef = z.infer<typeof FileRef>;
