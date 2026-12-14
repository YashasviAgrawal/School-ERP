import type { NextRequest } from "next/server";
import { appIdentity, isPwaApp, manifestFor } from "@/server/pwa/identity";

/** The web app manifest of the teacher app, the common parent app, or a school's own parent app (?school=CODE). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  if (!isPwaApp(app)) return new Response(null, { status: 404 });
  const who = await appIdentity(app, req.nextUrl.searchParams.get("school"));
  return new Response(JSON.stringify(manifestFor(who)), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
