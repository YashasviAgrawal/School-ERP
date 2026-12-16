import type { AttachFile, UploadTicket } from "@erp/contracts";
import * as DocumentPicker from "expo-document-picker";
import { api } from "./api";
import { BY_EXTENSION, contentTypeOf } from "./upload-types";

/** A file chosen on the phone, not uploaded yet. */
export type PickedFile = { uri: string; name: string; size: number; contentType: string; file?: File };

/** Choose photos, PDFs or Word files from the phone (or the computer, on the web). */
export async function pickFiles(): Promise<PickedFile[]> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ["image/*", "application/pdf", BY_EXTENSION.docx!],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (r.canceled) return [];
  return r.assets.map((a) => ({ uri: a.uri, name: a.name, size: a.size ?? a.file?.size ?? 0, contentType: contentTypeOf(a.name, a.mimeType), file: a.file }));
}

export class UploadError extends Error {}

/**
 * Upload one file straight to the school's store with a signed link and
 * return what a form attaches. The API checks the type and size for the
 * purpose and refuses anything else.
 */
export async function uploadFile(purpose: string, f: PickedFile): Promise<AttachFile> {
  const body: Blob = f.file ?? (await (await fetch(f.uri)).blob());
  const meta = { contentType: f.contentType, size: f.size || body.size, name: f.name };
  const ticket = await api.post<UploadTicket>("/uploads", { purpose, ...meta });
  const put = await fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body }).catch(() => null);
  if (!put?.ok) throw new UploadError(f.name);
  return { key: ticket.key, ...meta };
}
