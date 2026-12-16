import { Inject, Injectable } from "@nestjs/common";
import type { UploadRequest, UploadTicket } from "@erp/contracts";
import type { Tx } from "../db/db.module";
import { AppError, Errors } from "../common/errors";
import { keyBelongsTo, newKey } from "./keys";
import { extensionFor, isPurpose, PURPOSES } from "./purposes";
import { FILE_STORE, type FileStore } from "./store";

/**
 * Files for one school. The school id passed in is always the signed-in
 * person's school (from the token); a key outside schools/<that id>/ is
 * refused, and a file id from another school is "not found".
 */
@Injectable()
export class FilesService {
  constructor(@Inject(FILE_STORE) private readonly store: FileStore) {}

  /** Check what is being uploaded and hand back a signed upload link under the school's prefix. */
  async createUpload(schoolId: string, req: UploadRequest): Promise<UploadTicket> {
    if (!isPurpose(req.purpose)) throw Errors.validation(`Uploads for "${req.purpose}" aren't allowed.`);
    const ext = extensionFor(req.purpose, req.contentType);
    if (!ext) {
      const allowed = Object.values(PURPOSES[req.purpose].types as Record<string, string>).join(", ").toUpperCase();
      throw Errors.validation(`This kind of file can't be used here. Allowed: ${allowed}.`);
    }
    const max = PURPOSES[req.purpose].maxBytes;
    if (req.size > max) throw new AppError("TOO_LARGE", `The file is too large. The limit is ${Math.round(max / 1024 / 1024)} MB.`, 413);
    const key = newKey(schoolId, req.purpose, ext);
    const signed = await this.store.signUpload(key, { contentType: req.contentType.toLowerCase(), size: req.size });
    return { key, ...signed };
  }

  /** After the bytes are uploaded: record the file in the school (inside the caller's school transaction). */
  async confirmUpload(
    tx: Tx,
    schoolId: string,
    f: UploadRequest & { key: string; uploadedBy?: string | null; replacesId?: string | null },
  ) {
    if (!keyBelongsTo(f.key, schoolId) || !f.key.includes(`/${f.purpose}/`)) throw Errors.forbidden("use this file");
    if (!(await this.store.exists(f.key))) throw Errors.validation("The file hasn't been uploaded yet.");
    return tx.file.create({
      data: {
        schoolId,
        key: f.key,
        purpose: f.purpose,
        name: f.name ?? null,
        contentType: f.contentType.toLowerCase(),
        size: f.size,
        uploadedBy: f.uploadedBy ?? null,
        replacesId: f.replacesId ?? null,
      },
    });
  }

  /** A short-lived download link for one of the school's files; another school's file is "not found". */
  async downloadUrl(tx: Tx, schoolId: string, fileId: string, opts: { inline?: boolean } = {}) {
    const file = await tx.file.findFirst({ where: { id: fileId, schoolId, deletedAt: null } });
    if (!file || !keyBelongsTo(file.key, schoolId)) throw Errors.notFound("File");
    return this.store.signDownload(file.key, { fileName: file.name, inline: opts.inline });
  }
}
