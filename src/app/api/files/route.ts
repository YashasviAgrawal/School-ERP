import { NextResponse, type NextRequest } from "next/server";
import { readStoredFile, verifyFileSignature } from "@/server/core/files";

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Serves a stored file only through a valid, unexpired signed link. */
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("k") ?? "";
  const exp = Number(req.nextUrl.searchParams.get("e") ?? 0);
  const sig = req.nextUrl.searchParams.get("s") ?? "";
  if (!verifyFileSignature(key, exp, sig)) {
    return NextResponse.json({ error: { code: "LINK_EXPIRED", message: "This link has expired." } }, { status: 403 });
  }
  try {
    const data = await readStoredFile(key);
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": MIME[ext] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "File not found." } }, { status: 404 });
  }
}
