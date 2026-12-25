#!/usr/bin/env node
/**
 * A school's own app, from the console's app kit (Schools → the school →
 * Details & brand → Mobile app → Download app kit). Writes brands/<slug>.json
 * and brands/<slug>/icon.png from the school's logo (the splash uses it too),
 * then lists what is left: the brand's EAS project once, then a build.
 *
 *   node scripts/add-brand.mjs C:/Users/me/Downloads/st-anthony.app-kit.json
 *   node scripts/add-brand.mjs st-anthony.app-kit.json --no-logo    keep the icon as it is
 *
 * Run it again after the school's app name, colour or logo changes in the
 * console: the brand's easProjectId is kept.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/* the same rules app.config.ts checks a brand file against */
const SLUG = /^[a-z0-9-]+$/;
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const ICON_SIZE = 1024;

/** What is wrong with an app kit, as sentences; empty when it is fine. */
export function kitProblems(kit) {
  if (!kit || typeof kit !== "object" || kit.kit !== 1 || !kit.brand || typeof kit.brand !== "object") {
    return ["this is not an app kit from the console (Schools → the school → Details & brand → Mobile app)"];
  }
  const b = kit.brand;
  return [
    !SLUG.test(b.slug ?? "") && "slug must be small letters, digits and dashes",
    !(typeof b.appName === "string" && b.appName.trim()) && "appName is required",
    !/^[A-Z0-9-]{2,20}$/.test(b.schoolCode ?? "") && "schoolCode must be 2-20 capitals/digits",
    !/^[a-z][a-z0-9]*$/.test(b.scheme ?? "") && "scheme must be lowercase letters and digits",
    !ID.test(b.bundleId ?? "") && "bundleId must look like in.example.app",
    !ID.test(b.androidPackage ?? "") && "androidPackage must look like in.example.app",
    !HEX.test(b.colors?.brand ?? "") && "colors.brand must be a #rrggbb colour",
    !(typeof b.updateChannel === "string" && b.updateChannel) && "updateChannel is required",
    !(kit.logoUrl === null || kit.logoUrl === undefined || /^https?:\/\//.test(kit.logoUrl)) && "logoUrl must be a web link",
  ].filter(Boolean);
}

/** A brand file as brands/vps.json writes it: two spaces, the colour on one line. */
export function brandJson(brand) {
  return `${JSON.stringify(brand, null, 2).replace(/"colors": \{\s+"brand": ("#[0-9a-fA-F]{6}")\s+\}/, '"colors": { "brand": $1 }')}\n`;
}

/** Another brand already using one of this brand's store ids, link scheme, update channel or school code. */
function clashes(brand, brandsDir) {
  const found = [];
  for (const f of fs.readdirSync(brandsDir).filter((f) => f.endsWith(".json") && f !== `${brand.slug}.json`)) {
    let other;
    try {
      other = JSON.parse(fs.readFileSync(path.join(brandsDir, f), "utf8"));
    } catch {
      continue;
    }
    for (const [key, label] of [
      ["bundleId", "iOS bundle id"],
      ["androidPackage", "Android package"],
      ["scheme", "link scheme"],
      ["updateChannel", "update channel"],
      ["schoolCode", "school code"],
    ]) {
      if (other[key] && other[key] === brand[key]) found.push(`brands/${f} already uses the ${label} ${brand[key]}`);
    }
  }
  return found;
}

async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch {
    return null;
  }
}

/** A PNG's size from its header, or null when the bytes are not a PNG. */
function pngSize(bytes) {
  const png = bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString("ascii", 12, 16) === "IHDR";
  return png ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
}

/**
 * The app icon from a logo: 1024×1024, opaque (the App Store refuses
 * see-through icons), the logo centred on white with a margin. Without sharp
 * a PNG logo is used as it is and anything else is left to the person.
 */
export async function iconFromLogo(bytes, sharp) {
  const notes = [];
  if (sharp) {
    const meta = await sharp(bytes).metadata();
    if (!meta.width || !meta.height) throw new Error("the logo is not an image");
    if (Math.min(meta.width, meta.height) < 512) {
      notes.push(
        `The logo is only ${meta.width}×${meta.height} pixels, so the icon may look soft. Upload one of 1024 pixels or more in the console and run this again.`,
      );
    }
    const pad = Math.round(ICON_SIZE * 0.08);
    const inner = ICON_SIZE - 2 * pad;
    const white = { r: 255, g: 255, b: 255, alpha: 1 };
    const png = await sharp(bytes)
      .resize(inner, inner, { fit: "contain", background: white })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: white })
      .flatten({ background: white })
      .png()
      .toBuffer();
    return { png, notes };
  }
  const size = pngSize(bytes);
  if (!size)
    return {
      png: null,
      notes: [
        "The logo is not a PNG and sharp isn't installed to convert it, so no icon was written. Save the logo as a 1024×1024 PNG at the icon path below.",
      ],
    };
  if (size.width !== size.height || size.width < ICON_SIZE) {
    notes.push(
      `The logo is ${size.width}×${size.height}; app icons should be 1024×1024 and square. It was used as it is (sharp isn't installed to resize it).`,
    );
  }
  return { png: bytes, notes };
}

/**
 * Puts an app kit into brands/: the brand file (keeping the brand's EAS
 * project id) and, unless withLogo is false, the icon from the school's logo.
 */
export async function addBrand(kit, { brandsDir = path.join(root, "brands"), withLogo = true, fetchImpl = fetch, sharp } = {}) {
  const problems = kitProblems(kit);
  if (problems.length) throw new Error(`The app kit can't be used: ${problems.join("; ")}`);
  const slug = kit.brand.slug;
  const clash = clashes(kit.brand, brandsDir);
  if (clash.length) throw new Error(`${clash.join("; ")}. Change the school's address (slug) or code in the console, or the other brand file.`);

  const file = path.join(brandsDir, `${slug}.json`);
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  const brand = {
    slug,
    appName: kit.brand.appName.trim(),
    schoolCode: kit.brand.schoolCode,
    scheme: kit.brand.scheme,
    bundleId: kit.brand.bundleId,
    androidPackage: kit.brand.androidPackage,
    colors: { brand: kit.brand.colors.brand.toLowerCase() },
    updateChannel: kit.brand.updateChannel,
    ...(before?.easProjectId ? { easProjectId: before.easProjectId } : {}),
  };
  const notes = [];
  if (before && (before.bundleId !== brand.bundleId || before.androidPackage !== brand.androidPackage)) {
    notes.push(
      `The store id changed from ${before.bundleId} to ${brand.bundleId}: the stores treat that as a new app, and phones with the old one won't update to it.`,
    );
  }

  // the logo first, so a failed download leaves nothing half-written
  let icon = null;
  const iconFile = path.join(brandsDir, slug, "icon.png");
  if (!withLogo) notes.push("The icon was left as it is (--no-logo).");
  else if (!kit.logoUrl)
    notes.push("The school has no logo yet, so the app gets Expo's default icon. Upload a logo in the console, download the kit again and run this again.");
  else {
    const res = await fetchImpl(kit.logoUrl, { redirect: "follow" });
    if (!res.ok) throw new Error(`Couldn't download the logo (HTTP ${res.status} from ${kit.logoUrl}). Check the API is reachable, or run with --no-logo.`);
    const made = await iconFromLogo(Buffer.from(await res.arrayBuffer()), sharp === undefined ? await loadSharp() : sharp);
    icon = made.png;
    notes.push(...made.notes);
  }

  fs.writeFileSync(file, brandJson(brand));
  const written = [path.relative(path.dirname(brandsDir), file)];
  if (icon) {
    fs.mkdirSync(path.dirname(iconFile), { recursive: true });
    fs.writeFileSync(iconFile, icon);
    written.push(path.relative(path.dirname(brandsDir), iconFile));
  }
  return { brand, created: !before, written, iconPath: path.relative(path.dirname(brandsDir), iconFile), notes };
}

/** The steps after the brand files, in the person's own shell. */
export function nextSteps(brand, platform = process.platform) {
  const env = (cmd) => (platform === "win32" ? `$env:APP_BRAND="${brand.slug}"; ${cmd}` : `APP_BRAND=${brand.slug} ${cmd}`);
  const steps = [`Check it:  ${env("npx expo config --type public")}`];
  if (!brand.easProjectId) {
    steps.push(
      `Its EAS project, once:  ${env("npx eas init")}`,
      `   then put the project id in brands/${brand.slug}.json as "easProjectId" (pushes and updates need it)`,
    );
  }
  steps.push(
    `Build it:  node scripts/build-brands.mjs --only ${brand.slug}`,
    `   or on GitHub: Actions → Mobile release → brands: ${brand.slug}`,
    `Send the builds to the Play Store and the App Store:  ${env("npx eas submit --platform all")}`,
  );
  let n = 0;
  return steps.map((s) => (s.startsWith("   ") ? s : `${++n}. ${s}`));
}

async function main() {
  const args = process.argv.slice(2);
  const kitPath = args.find((a) => !a.startsWith("--"));
  if (!kitPath) {
    console.error("Give the app kit from the console: node scripts/add-brand.mjs <path to>.app-kit.json [--no-logo]");
    process.exit(2);
  }
  let kit;
  try {
    kit = JSON.parse(fs.readFileSync(path.resolve(kitPath), "utf8"));
  } catch (e) {
    console.error(`Couldn't read ${kitPath}: ${e instanceof Error ? e.message : e}`);
    process.exit(2);
  }
  try {
    const r = await addBrand(kit, { withLogo: !args.includes("--no-logo") });
    console.log(`\n${r.created ? "Added" : "Updated"} ${r.brand.appName}: ${r.written.join(", ")}`);
    for (const note of r.notes) console.log(`  note: ${note}`);
    if (!fs.existsSync(path.join(root, r.iconPath))) console.log(`  icon: none yet (${r.iconPath})`);
    console.log(
      `\nLeft to do (in apps/mobile):\n${nextSteps(r.brand)
        .map((s) => `  ${s}`)
        .join("\n")}\n`,
    );
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
