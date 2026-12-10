/*
 * VPS School service worker. Each app registers it with its own scope (/teacher or /family), so
 * the two never share a cache. The doc asks for attendance and marks entry to work offline and for
 * the apps to be fast on slow networks:
 *
 * - Pages: network first, so what a teacher or parent sees is always fresh when there is a
 *   network; the last copy of each page opened is kept on the phone for when there isn't.
 * - The app's code and styles (/_next/static, content-hashed): from the phone once fetched.
 * - API calls, files and every write go straight to the network. Registers and marks submitted
 *   offline wait in the app's own outbox and are sent when the network returns.
 * - Signing out (reaching the login page) deletes the saved pages.
 * - The app lock still holds offline: on a phone with a PIN, once the app has been away for the
 *   lock time a saved page is not shown; the "locked" page asks to reconnect and enter the PIN.
 */
const VERSION = "v1";
const APP = new URL(self.registration.scope).pathname.split("/")[1] || "app";
const PAGES = `vps-${APP}-pages-${VERSION}`;
const STATIC = `vps-static-${VERSION}`;
const STATE = `/__vps-sw/${APP}/state`;
const OFFLINE = `/pwa/${APP}/offline`;
const LOCKED = `/pwa/${APP}/locked`;
const MAX_PAGES = 80;
const WARM_EVERY_MS = 20 * 60 * 1000;
const inScope = (path) => path === `/${APP}` || path.startsWith(`/${APP}/`);
const isSignIn = (path) => new RegExp(`^/${APP}/login(/|$)`).test(path);
const NOT_KEPT = new RegExp(`^/${APP}/(login|unlock|pin)(/|$)`);

self.addEventListener("install", (event) => {
  event.waitUntil(precacheFallbacks().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if ((name.startsWith(`vps-${APP}-pages-`) && name !== PAGES) || (name.startsWith("vps-static-") && name !== STATIC)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

/** The offline and locked pages, and the code and styles they need, so they show with no network. */
async function precacheFallbacks() {
  const pages = await caches.open(PAGES);
  const assets = new Set();
  for (const url of [OFFLINE, LOCKED]) {
    const res = await fetch(url, { cache: "reload", credentials: "omit" });
    if (!res.ok) continue;
    for (const a of assetsIn(await res.clone().text())) assets.add(a);
    await pages.put(url, res);
  }
  await cacheStatic([...assets]);
}

/** The app code and styles a page's HTML refers to (script and link tags, and the chunks named in its data). */
function assetsIn(html) {
  return [...new Set([...html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)].map((m) => m[0]))];
}

async function cacheStatic(urls) {
  const cache = await caches.open(STATIC);
  await Promise.all(
    urls.map(async (u) => {
      const url = new URL(u, self.location.origin);
      if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) return;
      if (await cache.match(url.href)) return;
      try {
        const res = await fetch(url.href, { credentials: "omit" });
        if (res.ok) await cache.put(url.href, res);
      } catch {
        /* next time */
      }
    }),
  );
}

// ---- lock state: kept in the cache, because a service worker's memory doesn't last ----

async function readState() {
  const res = await (await caches.open(PAGES)).match(STATE);
  try {
    return res ? await res.json() : {};
  } catch {
    return {};
  }
}

async function writeState(patch) {
  const next = { ...(await readState()), ...patch };
  await (await caches.open(PAGES)).put(STATE, new Response(JSON.stringify(next), { headers: { "Content-Type": "application/json" } }));
  return next;
}

const used = () => writeState({ lastUse: Date.now() });

async function locked() {
  const s = await readState();
  return Boolean(s.lockOn) && typeof s.lastUse === "number" && Date.now() - s.lastUse > (s.afterMs || 15 * 60 * 1000);
}

/** Delete every saved page (keeping the offline and locked pages and the lock setting). */
async function forgetPages() {
  const cache = await caches.open(PAGES);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path !== OFFLINE && path !== LOCKED && path !== STATE) await cache.delete(req);
  }
}

/** Keep a page, and the code and styles it needs, so it opens and works with no network. */
async function keep(url, res) {
  const cache = await caches.open(PAGES);
  const headers = new Headers(res.headers);
  headers.set("X-VPS-Saved-At", String(Date.now()));
  const html = await res.text();
  await cache.put(url, new Response(html, { status: res.status, statusText: res.statusText, headers }));
  await cacheStatic(assetsIn(html));
  const keys = await cache.keys();
  const pages = keys.filter((k) => inScope(new URL(k.url).pathname));
  for (const old of pages.slice(0, Math.max(0, pages.length - MAX_PAGES))) await cache.delete(old);
}

// ---- requests ----

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) return event.respondWith(fromCacheFirst(req));
  if (url.pathname.startsWith("/pwa/") && !url.pathname.endsWith("/manifest")) return event.respondWith(fromCacheFirst(req));
  if (!inScope(url.pathname)) return; // the API, files and everything else: the network as usual
  const rsc = req.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  if (req.mode === "navigate") return event.respondWith(page(req, url));
  if (rsc) return event.respondWith(flight(req, url));
});

async function fromCacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

/** A page: the network, keeping a copy; with no network, the copy, unless the app is locked. */
async function page(req, url) {
  const key = url.origin + url.pathname + url.search;
  try {
    const res = await fetch(req);
    const landed = new URL(res.url || req.url).pathname;
    if (isSignIn(landed)) await forgetPages();
    else if (res.ok && !res.redirected && res.type === "basic" && !NOT_KEPT.test(url.pathname)) await keep(key, res.clone());
    await used();
    return res;
  } catch {
    const cache = await caches.open(PAGES);
    if (await locked()) return (await cache.match(LOCKED)) || Response.error();
    const hit = await cache.match(key);
    if (hit) {
      await used();
      return hit;
    }
    return (await cache.match(OFFLINE)) || Response.error();
  }
}

/** A move inside the app (the router's data request). Offline it fails, and the router then opens the page itself. */
async function flight(req, url) {
  try {
    const res = await fetch(req);
    if (isSignIn(url.pathname)) await forgetPages();
    await used();
    return res;
  } catch {
    return Response.error();
  }
}

// ---- messages from the app ----

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg.type === "lock") event.waitUntil(writeState({ lockOn: Boolean(msg.on), afterMs: Number(msg.afterMs) || 15 * 60 * 1000, lastUse: Date.now() }));
  else if (msg.type === "static") event.waitUntil(cacheStatic(Array.isArray(msg.urls) ? msg.urls : []));
  else if (msg.type === "warm") event.waitUntil(warm(Array.isArray(msg.urls) ? msg.urls : []));
  else if (msg.type === "forget") event.waitUntil(forgetPages());
});

/** Keep a fresh copy of the pages most needed offline (today's registers), at most every 20 minutes. */
async function warm(urls) {
  const cache = await caches.open(PAGES);
  for (const u of urls.slice(0, 8)) {
    const url = new URL(u, self.location.origin);
    if (url.origin !== self.location.origin || !inScope(url.pathname) || NOT_KEPT.test(url.pathname)) continue;
    const key = url.origin + url.pathname + url.search;
    const have = await cache.match(key);
    if (have && Date.now() - Number(have.headers.get("X-VPS-Saved-At") || 0) < WARM_EVERY_MS) continue;
    try {
      const res = await fetch(url.href, { credentials: "same-origin" });
      if (isSignIn(new URL(res.url).pathname)) return forgetPages();
      if (res.ok && !res.redirected) await keep(key, res);
    } catch {
      return; // offline: try again next time
    }
  }
}
