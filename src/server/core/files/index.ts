import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import type { Tx } from "@/server/db/client";
import { files } from "./schema";

/**
 * Layer 5 of isolation: files live under storage/{schoolId}/… and are only
 * served through short-lived HMAC-signed links. (Local disk adapter; swap for
 * S3-compatible storage in production.)
 */
const ROOT = join(process.cwd(), "storage");
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpe?g|webp|gif)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document))$/;

function secret() {
  const s = process.env.FILES_SECRET;
  if (!s) throw new Error("FILES_SECRET is not set");
  return s;
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80) || "file";
}

export async function saveFile(
  tx: Tx,
  input: { schoolId: string; uploadedBy?: string | null; name: string; mimeType: string; data: Buffer },
) {
  if (input.data.byteLength > MAX_BYTES) throw new Error("File is larger than 10 MB");
  if (!ALLOWED.test(input.mimeType)) throw new Error("This file type is not allowed");
  const now = new Date();
  const key = `${input.schoolId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}-${safeName(input.name)}`;
  const path = join(ROOT, key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, input.data);
  const [row] = await tx
    .insert(files)
    .values({
      schoolId: input.schoolId,
      storageKey: key,
      name: input.name,
      mimeType: input.mimeType,
      sizeBytes: input.data.byteLength,
      uploadedBy: input.uploadedBy ?? null,
    })
    .returning();
  return row;
}

function sign(key: string, exp: number) {
  return createHmac("sha256", secret()).update(`${key}:${exp}`).digest("base64url");
}

/** A link that works for `ttlSeconds` (default 10 minutes). */
export function signedFileUrl(storageKey: string, ttlSeconds = 600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `/api/files?k=${encodeURIComponent(storageKey)}&e=${exp}&s=${sign(storageKey, exp)}`;
}

/** Photos are stored as `file:<storageKey>` (our uploads) or as a plain URL; this gives something an <img> can load. */
export function photoSrc(photoUrl: string | null | undefined) {
  if (!photoUrl) return null;
  return photoUrl.startsWith("file:") ? signedFileUrl(photoUrl.slice(5), 3600) : photoUrl;
}

export function verifyFileSignature(key: string, exp: number, sig: string) {
  if (!key || !exp || !sig) return false;
  if (exp < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(sign(key, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The file on disk for a storage key; never outside the storage folder. */
export function storagePath(key: string) {
  const path = normalize(join(ROOT, key));
  if (!path.startsWith(ROOT + "/")) throw new Error("Invalid path");
  return path;
}

export async function readStoredFile(key: string) {
  return readFile(storagePath(key));
}

/** Everything one school has stored (uploads and exports): storage/{schoolId}. */
export function schoolStorageDir(schoolId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(schoolId)) throw new Error("Invalid school id");
  return storagePath(schoolId);
}

/** Removes a school's whole storage folder (deletion on request). */
export async function removeSchoolStorage(schoolId: string) {
  await rm(schoolStorageDir(schoolId), { recursive: true, force: true });
}
