/**
 * Serves the app's web build on Render and passes /api/v2 on to the API. The app
 * and the API have different addresses there, and browsers don't send the sign-in
 * cookie from one site to another; through here it stays first-party.
 */
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const PLACEHOLDER = "http://app-address.invalid";
const ROOT = path.resolve("public");
const address = (name) => {
  const v = (process.env[name] ?? "").replace(/\/+$/, "");
  if (/^https?:\/\/[^/]+$/.test(v)) return v;
  console.error(`${name} must be an address like https://school-erp-api.onrender.com (got "${v}")`);
  process.exit(1);
};
const api = new URL(address("API_URL"));
const self = address("RENDER_EXTERNAL_URL");

let replaced = 0;
for (const name of fs.readdirSync(ROOT, { recursive: true })) {
  if (!name.endsWith(".js") && !name.endsWith(".html")) continue;
  const file = path.join(ROOT, name);
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(self)) replaced++; // a restart: already done
  if (!text.includes(PLACEHOLDER)) continue;
  fs.writeFileSync(file, text.replaceAll(PLACEHOLDER, self));
  replaced++;
}
if (!replaced) {
  console.error("The build has no API address to replace; see infra/render/app.Dockerfile");
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

function proxy(req, res) {
  const forwarded = [req.headers["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", ");
  const up = (api.protocol === "https:" ? https : http).request(
    new URL(req.url, api),
    // a sleeping API takes about a minute to wake
    { method: req.method, headers: { ...req.headers, host: api.host, "x-forwarded-for": forwarded }, timeout: 120_000 },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
      r.on("error", () => res.destroy());
    },
  );
  up.on("timeout", () => up.destroy(new Error("timed out")));
  up.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "API_UNREACHABLE", message: "The school server isn't answering. Try again in a minute." } }));
  });
  res.on("close", () => up.destroy());
  req.pipe(up);
}

function page(req, res) {
  let file = path.join(ROOT, "index.html");
  try {
    const wanted = path.join(ROOT, decodeURIComponent(new URL(req.url, self).pathname));
    if (wanted.startsWith(ROOT + path.sep) && fs.statSync(wanted).isFile()) file = wanted;
  } catch {
    // not a file: one of the app's own screens, which index.html draws
  }
  // Expo puts a hash in the names under _expo, so those never change
  const cache = file.startsWith(path.join(ROOT, "_expo") + path.sep) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": cache, "x-content-type-options": "nosniff" });
  fs.createReadStream(file).pipe(res);
}

const port = Number(process.env.PORT || 3000);
http.createServer((req, res) => (req.url?.startsWith("/api/v2/") ? proxy : page)(req, res)).listen(port, "0.0.0.0", () => {
  console.log(`The app is on port ${port}, passing /api/v2 on to ${api.origin}`);
  // both sleep when unused: wake the API now, not at the visitor's first tap
  fetch(`${api.origin}/api/v2/health`).catch(() => undefined);
});
process.on("SIGTERM", () => process.exit(0));
