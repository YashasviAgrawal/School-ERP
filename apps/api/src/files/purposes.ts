const IMAGES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
const PDF = { "application/pdf": "pdf" } as const;
const DOCS = {
  ...PDF,
  ...IMAGES,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
} as const;
const SHEETS = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
} as const;

const MB = 1024 * 1024;

/** What may be uploaded for each use, and how big. */
export const PURPOSES = {
  "school-logo": { types: IMAGES, maxBytes: 2 * MB },
  "student-photo": { types: IMAGES, maxBytes: 5 * MB },
  "staff-photo": { types: IMAGES, maxBytes: 5 * MB },
  "student-document": { types: DOCS, maxBytes: 10 * MB },
  "notice-attachment": { types: DOCS, maxBytes: 10 * MB },
  "homework-attachment": { types: DOCS, maxBytes: 10 * MB },
  "report-card": { types: PDF, maxBytes: 10 * MB },
  /** made by the worker, never uploaded */
  certificate: { types: PDF, maxBytes: 10 * MB },
  "exam-paper": { types: PDF, maxBytes: 20 * MB },
  "fee-receipt": { types: PDF, maxBytes: 5 * MB },
  import: { types: SHEETS, maxBytes: 10 * MB },
  export: { types: { "application/zip": "zip", ...SHEETS }, maxBytes: 500 * MB },
} as const satisfies Record<string, { types: Record<string, string>; maxBytes: number }>;

export type Purpose = keyof typeof PURPOSES;

export function isPurpose(p: string): p is Purpose {
  return Object.hasOwn(PURPOSES, p);
}

/** The file extension for an allowed content type, or null when not allowed. */
export function extensionFor(purpose: Purpose, contentType: string): string | null {
  const types = PURPOSES[purpose].types as Record<string, string>;
  return types[contentType.toLowerCase()] ?? null;
}
