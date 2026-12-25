#!/usr/bin/env node
/**
 * A native release for every brand: one EAS build per brands/<slug>.json,
 * with APP_BRAND set so app.config.ts loads that school's name, ids, colours,
 * update channel and push project. JavaScript-only fixes don't need this:
 * they go out as over-the-air updates on each brand's channel.
 *
 *   node scripts/build-brands.mjs                 every brand, production, both platforms
 *   node scripts/build-brands.mjs --only vps      one brand (comma-separated for more)
 *   node scripts/build-brands.mjs --platform android --profile preview
 *   node scripts/build-brands.mjs --dry-run       print the builds without starting them
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const dryRun = args.includes("--dry-run");
const profile = flag("profile", "production");
if (!/^[a-z0-9-]+$/i.test(profile)) {
  console.error(`--profile must be a profile name from eas.json (got "${profile}")`);
  process.exit(2);
}
const platform = flag("platform", "all");
const only = flag("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (!["all", "ios", "android"].includes(platform)) {
  console.error(`--platform must be all, ios or android (got "${platform}")`);
  process.exit(2);
}

const brands = fs
  .readdirSync(path.join(root, "brands"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .filter((slug) => only.length === 0 || only.includes(slug))
  .sort();

const unknown = only.filter((s) => !brands.includes(s));
if (unknown.length) {
  console.error(`No brand file for: ${unknown.join(", ")}`);
  process.exit(2);
}
if (brands.length === 0) {
  console.error("No brands to build.");
  process.exit(2);
}

const failed = [];
for (const slug of brands) {
  const brand = JSON.parse(fs.readFileSync(path.join(root, "brands", `${slug}.json`), "utf8"));
  const cmd = ["eas", "build", "--profile", profile, "--platform", platform, "--non-interactive", "--no-wait"];
  console.log(`\n${brand.appName} (${slug}): APP_BRAND=${slug} npx ${cmd.join(" ")}`);
  if (!brand.easProjectId) console.warn(`  note: brands/${slug}.json has no easProjectId yet: run "APP_BRAND=${slug} npx eas init" once and put the id there`);
  if (dryRun) continue;
  // on Windows npx is npx.cmd, which only starts through a shell
  const run = spawnSync("npx", cmd, { cwd: root, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, APP_BRAND: slug } });
  if (run.status !== 0) failed.push(slug);
}

if (failed.length) {
  console.error(`\nBuilds that didn't start: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(dryRun ? `\n${brands.length} brand(s) would be built.` : `\nStarted ${brands.length} build(s). Follow them on expo.dev.`);
