import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { DEFAULT_DOWNLOAD_SECONDS, DEFAULT_UPLOAD_SECONDS, disposition, type DownloadSpec, type FileStore, type UploadSpec } from "./store";

export type S3Options = { bucket: string; region: string; endpoint?: string; client?: S3Client };

/**
 * Files in S3 (or an S3-compatible store such as MinIO). Uploads and
 * downloads are presigned URLs, so file bytes never pass through the API.
 * The upload URL signs the content type and the exact size, so the client
 * can't send something else.
 */
export class S3FileStore implements FileStore {
  readonly driver = "s3" as const;
  private readonly s3: S3Client;

  constructor(private readonly opts: S3Options) {
    this.s3 = opts.client ?? new S3Client({ region: opts.region, endpoint: opts.endpoint, forcePathStyle: !!opts.endpoint });
  }

  async signUpload(key: string, spec: UploadSpec) {
    const expiresIn = spec.expiresInSec ?? DEFAULT_UPLOAD_SECONDS;
    const cmd = new PutObjectCommand({ Bucket: this.opts.bucket, Key: key, ContentType: spec.contentType, ContentLength: spec.size });
    const url = await getSignedUrl(this.s3, cmd, { expiresIn, signableHeaders: new Set(["content-type", "content-length"]) });
    return { url, method: "PUT" as const, headers: { "Content-Type": spec.contentType }, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() };
  }

  async signDownload(key: string, spec: DownloadSpec = {}) {
    const cmd = new GetObjectCommand({ Bucket: this.opts.bucket, Key: key, ResponseContentDisposition: disposition(spec.fileName, spec.inline) });
    return getSignedUrl(this.s3, cmd, { expiresIn: spec.expiresInSec ?? DEFAULT_DOWNLOAD_SECONDS });
  }

  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.opts.bucket, Key: key }));
  }

  async exists(key: string) {
    try {
      await this.s3.send(new HeadObjectCommand({ Bucket: this.opts.bucket, Key: key }));
      return true;
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return false;
      throw e;
    }
  }

  async read(key: string) {
    const out = await this.s3.send(new GetObjectCommand({ Bucket: this.opts.bucket, Key: key }));
    if (!out.Body) throw new Error(`empty object ${key}`);
    return out.Body as Readable;
  }

  async putFile(key: string, sourcePath: string, contentType: string) {
    const { size } = await stat(sourcePath);
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.opts.bucket, Key: key, Body: createReadStream(sourcePath), ContentType: contentType, ContentLength: size }),
    );
  }
}
