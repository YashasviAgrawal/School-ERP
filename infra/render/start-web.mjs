/**
 * Starts the admin panel or the console on Render. The browser only talks to the
 * panel, which passes /api/v2 on to the API, so the sign-in cookie stays
 * first-party. Next writes that address into its build; this puts the API's
 * address on Render (API_URL) in its place, then starts the server.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PLACEHOLDER = "http://api-address.invalid";
const app = path.resolve("apps", process.env.WEB_APP ?? "");
const api = (process.env.API_URL ?? "").replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+$/.test(api)) {
  console.error(`API_URL must be the API's address, like https://school-erp-api.onrender.com (got "${api}")`);
  process.exit(1);
}

const files = [path.join(app, "server.js"), ...fs.readdirSync(path.join(app, ".next")).filter((f) => f.endsWith(".json")).map((f) => path.join(app, ".next", f))];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(PLACEHOLDER)) fs.writeFileSync(file, text.replaceAll(PLACEHOLDER, api));
}
const manifest = fs.readFileSync(path.join(app, ".next", "routes-manifest.json"), "utf8");
if (!manifest.includes(`${api}/api/v2`)) {
  console.error("The build has no /api/v2 rewrite to point at the API; see infra/render/web.Dockerfile");
  process.exit(1);
}
console.log(`Passing /api/v2 on to ${api}`);
// both sleep when unused: wake the API now, not at the visitor's first click
fetch(`${api}/api/v2/health`).catch(() => undefined);
await import(pathToFileURL(path.join(app, "server.js")).href);
