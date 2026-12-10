import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { appIdentity, isPwaApp, type PwaApp } from "@/server/pwa/identity";
import { getSchoolByCode } from "@/server/core/platform/schools";
import { schoolLogo } from "@/server/core/platform/logo";

const SIZES = [180, 192, 512];
const BADGE = 96;

let bold: Promise<ArrayBuffer | null> | null = null;
/** Geist Bold for a school's monogram (the default face is too light at this size). */
const boldFont = () =>
  (bold ??= readFile(join(process.cwd(), "node_modules/geist/dist/fonts/geist-sans/Geist-Bold.ttf"))
    .then((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)
    .catch(() => null));

/**
 * Home-screen icons, as PNG: /pwa/{teacher|family}/icon/{180|192|512}[/maskable][?school=CODE], and the
 * alert badge /pwa/{teacher|family}/icon/96/badge.
 * "any" is a rounded tile; "maskable" (and the 180 px Apple touch icon) fills the square and keeps
 * the mark inside the safe zone, because the phone cuts its own shape.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ app: string; spec: string[] }> }) {
  const { app, spec } = await params;
  const size = Number(spec[0]);
  // the small status-bar mark on an Android alert: white on clear, the phone colours it
  if (spec[1] === "badge") {
    if (!isPwaApp(app) || size !== BADGE || spec.length > 2) return new Response(null, { status: 404 });
    return new ImageResponse(
      (
        <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width={size * 0.8} height={size * 0.8} viewBox="0 0 64 64">
            <path d="M14 22l18 28 18-28" fill="none" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="32" cy="11" r="6" fill="#ffffff" />
          </svg>
        </div>
      ),
      { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
    );
  }
  const maskable = spec[1] === "maskable" || size === 180;
  if (!isPwaApp(app) || !SIZES.includes(size) || spec.length > 2 || (spec[1] && spec[1] !== "maskable")) return new Response(null, { status: 404 });
  const who = await appIdentity(app, req.nextUrl.searchParams.get("school"));

  let logo: string | null = null;
  if (who.school) {
    const school = await getSchoolByCode(who.school.code);
    const file = school ? await schoolLogo(school) : null;
    // the renderer draws PNG and JPEG; any other format gets the monogram
    if (file && (file.mime === "image/png" || file.mime === "image/jpeg")) logo = `data:${file.mime};base64,${file.data.toString("base64")}`;
  }

  const font = who.school && !logo ? await boldFont() : null;
  const tile = maskable ? 0 : Math.round(size * 0.22);
  const inner = Math.round(size * (maskable ? 0.58 : 0.72));
  const background = who.school ? `linear-gradient(135deg, ${who.school.brandColor}, ${shade(who.school.brandColor, -0.28)})` : "linear-gradient(135deg, #5b4cf0, #a64bf4)";

  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: tile, background }}>
        {who.school ? (
          logo ? (
            <div style={{ width: inner, height: inner, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: Math.round(inner * 0.24), background: "#ffffff" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} width={Math.round(inner * 0.82)} height={Math.round(inner * 0.82)} style={{ objectFit: "contain" }} alt="" />
            </div>
          ) : (
            <div style={{ display: "flex", color: "#ffffff", fontFamily: "Geist", fontWeight: 700, fontSize: Math.round(inner * 0.5), letterSpacing: -Math.round(size * 0.012) }}>{monogram(who.school.name)}</div>
          )
        ) : (
          <Mark app={app} size={inner} />
        )}
      </div>
    ),
    { width: size, height: size, fonts: font ? [{ name: "Geist", data: font, weight: 700, style: "normal" }] : undefined, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}

/** The VPS mark, with a small badge so the teacher and parent apps don't look alike side by side. */
function Mark({ app, size }: { app: PwaApp; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64">
      <path d="M16 20l16 26 16-26" fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="12" r="5" fill="#ffffff" />
      {app === "teacher" ? (
        // a tick: the register
        <g>
          <circle cx="51" cy="49" r="11" fill="#ffffff" />
          <path d="M45.5 49.5l3.6 3.6 7-7.4" fill="none" stroke="#5b4cf0" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : (
        // a heart: the family
        <g>
          <circle cx="51" cy="49" r="11" fill="#ffffff" />
          <path d="M51 55.5c-4.6-3.1-7-5.5-7-8.3 0-2 1.5-3.5 3.4-3.5 1.5 0 2.8.8 3.6 2.1.8-1.3 2.1-2.1 3.6-2.1 1.9 0 3.4 1.5 3.4 3.5 0 2.8-2.4 5.2-7 8.3z" fill="#a64bf4" />
        </g>
      )}
    </svg>
  );
}

function monogram(name: string) {
  const letters = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return letters || "S";
}

/** A brand colour made darker (negative) or lighter, for the tile's gradient. */
function shade(hex: string, by: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(by < 0 ? v * (1 + by) : v + (255 - v) * by)));
  const [r, g, b] = [ch(n >> 16), ch((n >> 8) & 255), ch(n & 255)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
