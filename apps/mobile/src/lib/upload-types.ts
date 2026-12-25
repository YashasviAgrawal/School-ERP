/** The types a form may attach, by extension. */
export const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Phones and browsers name some types differently; the extension settles it. */
export function contentTypeOf(name: string, given?: string | null) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return BY_EXTENSION[ext] ?? given ?? "application/octet-stream";
}
