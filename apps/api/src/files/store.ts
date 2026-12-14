import type { Readable } from "node:stream";

/** A signed request the browser or app makes directly to the file store. */
export type SignedUpload = { url: string; method: "PUT"; headers: Record<string, string>; expiresAt: string };

export type UploadSpec = { contentType: string; size: number; expiresInSec?: number };
export type DownloadSpec = { expiresInSec?: number; fileName?: string | null; inline?: boolean };

/**
 * Where file bytes live. Two drivers with the same interface: local disk
 * (development, single-box installs) and S3. Callers check access first;
 * a store only signs and serves keys.
 */
export interface FileStore {
  readonly driver: "local" | "s3";
  signUpload(key: string, spec: UploadSpec): Promise<SignedUpload>;
  signDownload(key: string, spec?: DownloadSpec): Promise<string>;
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** The file's bytes, for server-side work (exports); people get signed links instead. */
  read(key: string): Promise<Readable>;
  /** Store a file the server made (an export) from a path on local disk. */
  putFile(key: string, sourcePath: string, contentType: string): Promise<void>;
}

export const FILE_STORE = Symbol("FILE_STORE");
export const DEFAULT_UPLOAD_SECONDS = 10 * 60;
export const DEFAULT_DOWNLOAD_SECONDS = 5 * 60;

/** A Content-Disposition value that is safe for any file name. */
export function disposition(fileName: string | null | undefined, inline = false) {
  const kind = inline ? "inline" : "attachment";
  if (!fileName) return kind;
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
