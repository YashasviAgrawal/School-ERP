import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_DOWNLOAD_SECONDS, DEFAULT_UPLOAD_SECONDS, disposition, type DownloadSpec, type FileStore, type UploadSpec } from "./store";
import { parseKey } from "./keys";

export type LocalGrant = {
  /** the key */
  k: string;
  /** "put" or "get" */
  m: "put" | "get";
  /** expiry, seconds since epoch */
  e: number;
  /** for uploads: the content type and the exact size that were allowed */
  ct?: string;
  sz?: number;
  /** for downloads: Content-Disposition */
  d?: string;
};

/**
 * Files on local disk, under STORAGE_DIR/<key>. Links are HMAC-signed grants
 * (like S3's presigned URLs): whoever holds a link may do exactly that one
 * thing with that one key until it expires. Served by LocalFilesController.
 */
export class LocalFileStore implements FileStore {
  readonly driver = "local" as const;

  constructor(
    private readonly root: string,
    private readonly secret: string,
    private readonly publicUrl: string,
  ) {}

  private sign(g: LocalGrant) {
    const body = Buffer.from(JSON.stringify(g)).toString("base64url");
    const mac = createHmac("sha256", this.secret).update(body).digest("base64url");
    return `${body}.${mac}`;
  }

  /** The grant inside a token, or null when it is forged, malformed or expired. */
  verify(token: string, now = Date.now()): LocalGrant | null {
    const [body, mac] = token.split(".");
    if (!body || !mac) return null;
    const want = createHmac("sha256", this.secret).update(body).digest();
    const got = Buffer.from(mac, "base64url");
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    try {
      const g = JSON.parse(Buffer.from(body, "base64url").toString()) as LocalGrant;
      if (!parseKey(g.k) || g.e * 1000 < now) return null;
      return g;
    } catch {
      return null;
    }
  }

  /** The file's place on disk; refuses anything that would leave the storage folder. */
  pathFor(key: string) {
    if (!parseKey(key)) throw new Error("bad file key");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("bad file key");
    return full;
  }

  private url(token: string) {
    return `${this.publicUrl.replace(/\/$/, "")}/api/v2/files/local/${token}`;
  }

  async signUpload(key: string, spec: UploadSpec) {
    this.pathFor(key);
    const e = Math.floor(Date.now() / 1000) + (spec.expiresInSec ?? DEFAULT_UPLOAD_SECONDS);
    const token = this.sign({ k: key, m: "put", e, ct: spec.contentType, sz: spec.size });
    return { url: this.url(token), method: "PUT" as const, headers: { "Content-Type": spec.contentType }, expiresAt: new Date(e * 1000).toISOString() };
  }

  async signDownload(key: string, spec: DownloadSpec = {}) {
    this.pathFor(key);
    const e = Math.floor(Date.now() / 1000) + (spec.expiresInSec ?? DEFAULT_DOWNLOAD_SECONDS);
    return this.url(this.sign({ k: key, m: "get", e, d: disposition(spec.fileName, spec.inline) }));
  }

  async remove(key: string) {
    await fs.rm(this.pathFor(key), { force: true });
  }

  async exists(key: string) {
    return fs.access(this.pathFor(key)).then(
      () => true,
      () => false,
    );
  }

  async read(key: string) {
    const p = this.pathFor(key);
    await fs.access(p);
    return createReadStream(p);
  }

  async putFile(key: string, sourcePath: string) {
    const dest = this.pathFor(key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(sourcePath, dest);
  }
}
