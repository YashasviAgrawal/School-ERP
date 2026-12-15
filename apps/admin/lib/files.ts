import type { AttachFile, UploadTicket } from "@erp/contracts";
import { api, fetchFile } from "./api";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Browsers name a CSV or a workbook differently (Windows says "vnd.ms-excel"); go by the extension. */
function typeOf(file: File) {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "csv") return "text/csv";
  if (ext === "xlsx") return XLSX;
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return file.type || "application/octet-stream";
}

export class UploadError extends Error {}

/**
 * Upload one file straight to the school's store with a signed link, and
 * return what the screen then attaches (photo, document, import). The API
 * checks the type and size for the purpose and refuses anything else.
 */
export async function uploadFile(purpose: string, file: File): Promise<AttachFile> {
  const meta = { contentType: typeOf(file), size: file.size, name: file.name };
  const ticket = await api.post<UploadTicket>("/uploads", { purpose, ...meta });
  const put = await fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: file }).catch(() => null);
  if (!put?.ok) throw new UploadError("The upload didn't finish. Check the connection and try again.");
  return { key: ticket.key, ...meta };
}

/** Download a file the API makes (an Excel template or report) under its own name. */
export async function downloadFile(path: string, fallbackName: string) {
  const { blob, fileName } = await fetchFile(path);
  saveBlob(blob, fileName ?? fallbackName);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
