import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { appClients, schools } from "@/server/core/platform/schema";
import { appIdentity, manifestFor, shortLabel } from "@/server/pwa/identity";
import { GET as manifestGET } from "@/app/pwa/[app]/manifest/route";
import { GET as iconGET } from "@/app/pwa/[app]/icon/[...spec]/route";
import { proxy } from "@/proxy";

/**
 * The installable teacher and parent apps (doc: "fast on low-end Android phones and slow
 * networks; attendance and marks entry work offline"; "School-branded app builds": the app's
 * name, icon and colours, and "A branded app opens straight to its school's login").
 */
const IDS = { live: "f7f70000-0000-4000-8000-0000000000a1", off: "f7f70000-0000-4000-8000-0000000000b1" };
const LIVE = { id: IDS.live, code: "PWALIVE", name: "Sunrise Public School", brandColor: "#0f8a5f", status: "active" as const };
const OFF = { id: IDS.off, code: "PWAOFF", name: "Closed Valley School", brandColor: "#aa3355", status: "suspended" as const };

async function cleanup() {
  await withSystem(async (tx) => {
    await tx.delete(appClients).where(inArray(appClients.id, [`family-${LIVE.code}`, `family-${OFF.code}`]));
    await tx.delete(schools).where(inArray(schools.id, [IDS.live, IDS.off]));
  });
}

beforeAll(async () => {
  await cleanup();
  await withSystem(async (tx) => {
    for (const s of [LIVE, OFF]) {
      await tx.insert(schools).values({ id: s.id, code: s.code, name: s.name, brandColor: s.brandColor, timeZone: "Asia/Kolkata", status: s.status });
      await tx.insert(appClients).values({ id: `family-${s.code}`, name: `${s.name} app`, type: "family", schoolId: s.id });
    }
  });
});

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

const route = <P extends Record<string, unknown>>(params: P) => ({ params: Promise.resolve(params) });

describe("what the apps are called on a phone", () => {
  it("the teacher app and the common parent app", async () => {
    const teacher = manifestFor(await appIdentity("teacher"));
    expect(teacher).toMatchObject({ id: "/teacher", name: "VPS Teacher", start_url: "/teacher", scope: "/teacher", display: "standalone" });
    const family = manifestFor(await appIdentity("family"));
    expect(family).toMatchObject({ id: "/family", name: "VPS Parent", start_url: "/family", scope: "/family" });
    // a 192 and a 512 icon, each as a tile and as a maskable full-bleed square
    expect(family.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(["192x192 any", "192x192 maskable", "512x512 any", "512x512 maskable"]);
  });

  it("a school's own parent app carries its name, colour and icon, and opens on its login", async () => {
    const res = await manifestGET(new NextRequest(`http://localhost/pwa/family/manifest?school=${LIVE.code.toLowerCase()}`), route({ app: "family" }));
    expect(res.headers.get("content-type")).toBe("application/manifest+json");
    const m = await res.json();
    expect(m).toMatchObject({ id: `/family?school=${LIVE.code}`, name: LIVE.name, short_name: "Sunrise", start_url: `/family?school=${LIVE.code}`, theme_color: LIVE.brandColor });
    expect(m.icons[0].src).toBe(`/pwa/family/icon/192?school=${LIVE.code}`);
  });

  it("a suspended school, a school without its own app, or a made-up code gets the common app", async () => {
    for (const code of [OFF.code, "NOSUCHSCHOOL", "<script>"]) expect((await appIdentity("family", code)).id).toBe("/family");
    // the teacher app is one common app (an open decision in the doc)
    expect((await appIdentity("teacher", LIVE.code)).id).toBe("/teacher");
    expect((await manifestGET(new NextRequest("http://localhost/pwa/admin/manifest"), route({ app: "admin" }))).status).toBe(404);
  });

  it("home-screen labels stay short and keep the school's own words", () => {
    expect(shortLabel("St. Anthony's Public School")).toBe("St. Anthony's");
    expect(shortLabel("Green Valley Academy")).toBe("Green Valley");
    expect(shortLabel("Delhi Public School", "DPS")).toBe("DPS");
    expect(shortLabel("Kendriya Vidyalaya Number Two Cantonment")).toBe("Kendriya");
    expect(shortLabel("School")).toBe("School");
  });
});

describe("app icons", () => {
  /** width and height from a PNG's IHDR chunk */
  const pngSize = (b: Buffer) => ({ png: b.subarray(1, 4).toString() === "PNG", w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

  it("are real PNGs at each size, for the common apps and a school's own", async () => {
    for (const [app, spec, q] of [
      ["teacher", ["192"], ""],
      ["family", ["512", "maskable"], ""],
      ["family", ["180"], `?school=${LIVE.code}`],
      ["family", ["512"], `?school=${LIVE.code}`],
    ] as const) {
      const res = await iconGET(new NextRequest(`http://localhost/pwa/${app}/icon/${spec.join("/")}${q}`), route({ app, spec: [...spec] }));
      expect(res.status, `${app} ${spec}`).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const size = Number(spec[0]);
      expect(pngSize(Buffer.from(await res.arrayBuffer()))).toEqual({ png: true, w: size, h: size });
    }
  });

  it("the alert badge is a small white mark on clear", async () => {
    const res = await iconGET(new NextRequest("http://localhost/pwa/family/icon/96/badge"), route({ app: "family", spec: ["96", "badge"] }));
    expect(res.status).toBe(200);
    expect(pngSize(Buffer.from(await res.arrayBuffer()))).toEqual({ png: true, w: 96, h: 96 });
    for (const spec of [["96"], ["192", "badge"], ["96", "badge", "x"]]) expect((await iconGET(new NextRequest("http://localhost/pwa/x"), route({ app: "teacher", spec }))).status, spec.join("/")).toBe(404);
  });

  it("refuse sizes and shapes that don't exist", async () => {
    for (const [app, spec] of [
      ["teacher", ["64"]],
      ["teacher", ["192", "round"]],
      ["admin", ["192"]],
      ["family", ["192", "maskable", "x"]],
    ] as const)
      expect((await iconGET(new NextRequest("http://localhost/pwa/x"), route({ app, spec: [...spec] }))).status).toBe(404);
  });
});

describe("opening an installed school app while signed out", () => {
  it("lands on that school's own login", async () => {
    const res = await proxy(new NextRequest(`http://localhost/family?school=${LIVE.code}`));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).search).toBe(`?school=${LIVE.code}`);
    // anything else in the address isn't carried over
    const other = await proxy(new NextRequest("http://localhost/family/diary?school=%3Cx%3E"));
    expect(new URL(other.headers.get("location")!).searchParams.get("school")).toBeNull();
    expect(new URL((await proxy(new NextRequest("http://localhost/teacher?school=X1"))).headers.get("location")!).searchParams.get("school")).toBeNull();
  });
});

/* ------------------------------------------------------------------ the service worker */

const ORIGIN = "https://erp.example.in";
const SW = readFileSync(join(__dirname, "../public/sw.js"), "utf8");
const MIN = 60_000;

type Net = (req: Request) => Promise<Response>;
/** A response as the browser hands it to a worker: same-origin ("basic"), with its final address. */
function page(body: string, o: { url?: string; status?: number; redirected?: boolean } = {}) {
  const res = new Response(body, { status: o.status ?? 200, headers: { "Content-Type": "text/html" } });
  Object.defineProperty(res, "type", { value: "basic" });
  Object.defineProperty(res, "url", { value: o.url ?? "" });
  Object.defineProperty(res, "redirected", { value: o.redirected ?? false });
  return res;
}

/** public/sw.js, run as the browser would, with a cache store and a network we control. */
function worker(scope: "/teacher" | "/family", net: { handle: Net }) {
  const stores = new Map<string, Map<string, Response>>();
  const href = (r: Request | string) => (typeof r === "string" ? new URL(r, ORIGIN).href : r.url);
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return {
      match: async (r: Request | string) => m.get(href(r))?.clone(),
      put: async (r: Request | string, res: Response) => void m.set(href(r), res),
      delete: async (r: Request | string) => m.delete(href(r)),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
    };
  };
  const caches = { open: async (name: string) => store(name), keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) };
  const clock = { now: Date.now() };
  const FakeDate = class extends Date {
    static now = () => clock.now;
  };
  const handlers: Record<string, ((e: unknown) => void)[]> = {};
  // what the phone shows, and the app's windows (for alerts)
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const windows: { url: string; focused?: boolean; navigatedTo?: string }[] = [];
  const opened: string[] = [];
  const self = {
    registration: { scope: `${ORIGIN}${scope}`, showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }) },
    location: new URL(ORIGIN),
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] ??= []).push(fn),
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () =>
        windows.map((w) => ({
          url: w.url,
          focus: async () => void (w.focused = true),
          navigate: async (u: string) => ((w.navigatedTo = u), {}),
        })),
      openWindow: async (u: string) => void opened.push(u),
    },
  };
  const fetch = (input: Request | string, init?: RequestInit) => net.handle(typeof input === "string" ? new Request(new URL(input, ORIGIN), init) : input);
  vm.runInNewContext(SW, { self, caches, fetch, Response, Request, Headers, URL, Date: FakeDate, console });

  async function event(type: string, extra: Record<string, unknown> = {}) {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    const e = { ...extra, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (answer = p) };
    for (const h of handlers[type] ?? []) h(e);
    await Promise.all(waits);
    return answer ? await answer : undefined;
  }
  const visit = (path: string, o: { mode?: "navigate"; rsc?: boolean; method?: string } = { mode: "navigate" }) => {
    const req = new Request(`${ORIGIN}${path}`, { method: o.method ?? "GET", headers: o.rsc ? { RSC: "1" } : {} });
    if (o.mode) Object.defineProperty(req, "mode", { value: o.mode });
    return event("fetch", { request: req });
  };
  const saved = (name: string) => [...(stores.get(name)?.keys() ?? [])].map((u) => new URL(u).pathname + new URL(u).search);
  const push = (data: unknown) => event("push", { data: { json: () => (typeof data === "string" ? JSON.parse(data) : data), text: () => String(data) } });
  const tap = (url: unknown) => event("notificationclick", { notification: { data: { url }, close: () => {} } });
  return { event, visit, saved, stores, clock, shown, windows, opened, push, tap, message: (data: unknown) => event("message", { data }) };
}

/** A network that answers every page with its own path, and can go down. */
function network() {
  const state = { online: true, calls: [] as string[], answer: (req: Request): Response => page(`<html>${new URL(req.url).pathname}<script src="/_next/static/chunks/app.js"></script></html>`, { url: req.url }) };
  const net = {
    handle: async (req: Request) => {
      state.calls.push(`${req.method} ${new URL(req.url).pathname}`);
      if (!state.online) throw new TypeError("Failed to fetch");
      return state.answer(req);
    },
  };
  return { net, state };
}

async function installed(scope: "/teacher" | "/family" = "/teacher") {
  const { net, state } = network();
  const sw = worker(scope, net);
  await sw.event("install");
  await sw.event("activate");
  return { sw, state };
}
const text = async (r: Response | undefined) => (r ? await r.text() : "(not handled)");

describe("the service worker", () => {
  it("keeps the offline and locked pages, and the code they need, from the moment it installs", async () => {
    const { sw } = await installed();
    expect(sw.saved("vps-teacher-pages-v1")).toEqual(expect.arrayContaining(["/pwa/teacher/offline", "/pwa/teacher/locked"]));
    expect(sw.saved("vps-static-v1")).toEqual(["/_next/static/chunks/app.js"]);
  });

  it("serves pages from the network while online, and the saved copy when the network is gone", async () => {
    const { sw, state } = await installed();
    expect(await text(await sw.visit("/teacher/attendance/s1"))).toContain("/teacher/attendance/s1");
    state.online = false;
    expect(await text(await sw.visit("/teacher/attendance/s1"))).toContain("/teacher/attendance/s1");
    // a page never opened on this phone: the offline page
    expect(await text(await sw.visit("/teacher/marks/m9"))).toContain("/pwa/teacher/offline");
    // a move inside the app fails fast, so the router opens the page itself (and gets the copy)
    expect((await sw.visit("/teacher/attendance/s1", { rsc: true }))?.type).toBe("error");
  });

  it("keeps the app's code once fetched, and serves it with no network", async () => {
    const { sw, state } = await installed();
    await sw.visit("/_next/static/chunks/page-1.js", {});
    state.online = false;
    expect(await text(await sw.visit("/_next/static/chunks/page-1.js", {}))).toContain("page-1.js");
  });

  it("holds the app lock offline: after the lock time a saved page shows the locked page instead", async () => {
    const { sw, state } = await installed();
    await sw.message({ type: "lock", on: true, afterMs: 15 * MIN });
    await sw.visit("/teacher");
    state.online = false;
    sw.clock.now += 10 * MIN;
    expect(await text(await sw.visit("/teacher"))).toContain("<html>/teacher<");
    // in use offline keeps it open; away for longer than the lock time locks it
    sw.clock.now += 16 * MIN;
    expect(await text(await sw.visit("/teacher"))).toContain("/pwa/teacher/locked");
    expect(await text(await sw.visit("/teacher/attendance/s1"))).toContain("/pwa/teacher/locked");
    // back online, the server's own lock takes over (the network answers)
    state.online = true;
    expect(await text(await sw.visit("/teacher"))).toContain("<html>/teacher<");
  });

  it("without a PIN, saved pages open however long the phone was away", async () => {
    const { sw, state } = await installed();
    await sw.message({ type: "lock", on: false, afterMs: 15 * MIN });
    await sw.visit("/teacher");
    state.online = false;
    sw.clock.now += 6 * 60 * MIN;
    expect(await text(await sw.visit("/teacher"))).toContain("<html>/teacher<");
  });

  it("forgets every saved page when the sign-in page is reached (signed out, or another person)", async () => {
    const { sw, state } = await installed();
    await sw.visit("/teacher");
    await sw.visit("/teacher/attendance/s1");
    // the session ended: the server sends the app to its login
    state.answer = () => page("<html>login</html>", { url: `${ORIGIN}/teacher/login`, redirected: true });
    await sw.visit("/teacher/diary");
    expect(sw.saved("vps-teacher-pages-v1").filter((p) => !p.startsWith("/pwa/") && !p.startsWith("/__vps-sw/"))).toEqual([]);
    expect(sw.saved("vps-teacher-pages-v1")).toEqual(expect.arrayContaining(["/pwa/teacher/offline", "/pwa/teacher/locked"]));
    // the page signing out asks for the same
    state.answer = (req) => page(`<html>${new URL(req.url).pathname}</html>`, { url: req.url });
    await sw.visit("/teacher");
    await sw.message({ type: "forget" });
    state.online = false;
    expect(await text(await sw.visit("/teacher"))).toContain("/pwa/teacher/offline");
  });

  it("keeps no sign-in, unlock or PIN page, no failed answer and no redirect", async () => {
    const { sw, state } = await installed();
    for (const p of ["/teacher/unlock", "/teacher/pin"]) await sw.visit(p);
    state.answer = (req) => page("oops", { url: req.url, status: 500 });
    await sw.visit("/teacher/marks");
    state.answer = () => page("moved", { url: `${ORIGIN}/teacher/elsewhere`, redirected: true });
    await sw.visit("/teacher/classes");
    expect(sw.saved("vps-teacher-pages-v1").filter((p) => !p.startsWith("/pwa/") && !p.startsWith("/__vps-sw/"))).toEqual([]);
  });

  it("leaves writes, the API, files and the other app to the network", async () => {
    const { sw } = await installed();
    expect(await sw.visit("/teacher/attendance/s1", { mode: "navigate", method: "POST" })).toBeUndefined();
    expect(await sw.visit("/api/teacher/v1/me/today", {})).toBeUndefined();
    expect(await sw.visit("/api/files?k=x", {})).toBeUndefined();
    expect(await sw.visit("/family")).toBeUndefined();
    expect(await sw.visit("/admin")).toBeUndefined();
    const other = new Request("https://cdn.example.com/x.js");
    expect(await sw.event("fetch", { request: other })).toBeUndefined();
  });

  it("each app keeps its own pages, and a new version clears only its own old ones", async () => {
    const { sw: family } = await installed("/family");
    family.stores.set("vps-family-pages-v0", new Map());
    family.stores.set("vps-teacher-pages-v1", new Map());
    family.stores.set("vps-static-v0", new Map());
    await family.event("activate");
    expect([...family.stores.keys()].sort()).toEqual(["vps-family-pages-v1", "vps-static-v1", "vps-teacher-pages-v1"]);
    expect(await family.visit("/teacher")).toBeUndefined();
  });

  it("keeps today's registers fresh for offline use, at most every 20 minutes", async () => {
    const { sw, state } = await installed();
    // each register page brings its own code, which must be on the phone too or the page can't be used offline
    state.answer = (req) => {
      const path = new URL(req.url).pathname;
      if (path.startsWith("/_next/")) return page(`// ${path}`, { url: req.url });
      return page(`<html>${path}<script src="/_next/static/chunks/register-${path.slice(-2)}.js"></script></html>`, { url: req.url });
    };
    state.calls.length = 0;
    await sw.message({ type: "warm", urls: ["/teacher/attendance/s1", "/teacher/attendance/s2", "/family", "https://evil.example/x"] });
    expect(state.calls).toEqual(["GET /teacher/attendance/s1", "GET /_next/static/chunks/register-s1.js", "GET /teacher/attendance/s2", "GET /_next/static/chunks/register-s2.js"]);
    expect(sw.saved("vps-static-v1")).toEqual(expect.arrayContaining(["/_next/static/chunks/register-s1.js", "/_next/static/chunks/register-s2.js"]));
    // fresh copies are left alone; after 20 minutes the page is fetched again (its code is already kept)
    state.calls.length = 0;
    await sw.message({ type: "warm", urls: ["/teacher/attendance/s1"] });
    expect(state.calls).toEqual([]);
    sw.clock.now += 21 * MIN;
    await sw.message({ type: "warm", urls: ["/teacher/attendance/s1"] });
    expect(state.calls).toEqual(["GET /teacher/attendance/s1"]);
    state.online = false;
    expect(await text(await sw.visit("/teacher/attendance/s2"))).toContain("/teacher/attendance/s2");
  });
});

describe("alerts in the service worker", () => {
  it("shows the alert with the app's icon, and keeps where a tap goes", async () => {
    const { sw } = await installed("/family");
    await sw.push({ title: "Aarav was marked absent", body: "Today, 10 Dec", url: "/family/notifications/open/n1", tag: "n1", icon: "/pwa/family/icon/192?school=STANTHONY", badge: "/pwa/family/icon/96/badge", urgent: true });
    expect(sw.shown).toEqual([
      {
        title: "Aarav was marked absent",
        options: { body: "Today, 10 Dec", icon: "/pwa/family/icon/192?school=STANTHONY", badge: "/pwa/family/icon/96/badge", tag: "n1", data: { url: "/family/notifications/open/n1" }, requireInteraction: true },
      },
    ]);
  });

  it("never sends a tap outside the app, and never shows a picture from elsewhere", async () => {
    const { sw } = await installed("/family");
    for (const url of ["https://evil.example/x", "/teacher/requests", "//evil.example/x", "javascript:alert(1)", 7]) await sw.push({ title: "x", url, icon: "https://evil.example/i.png", badge: "/pwa/teacher/icon/96/badge" });
    expect(sw.shown.map((n) => (n.options.data as { url: string }).url)).toEqual(Array(5).fill("/family/notifications"));
    expect(new Set(sw.shown.map((n) => `${n.options.icon} ${n.options.badge}`))).toEqual(new Set(["/pwa/family/icon/192 /pwa/family/icon/96/badge"]));
    // a push with no readable text still shows something sensible
    await sw.push("not json");
    expect(sw.shown.at(-1)?.title).toBe("not json");
    await sw.push({});
    expect(sw.shown.at(-1)?.title).toBe("VPS Parent");
  });

  it("a tap opens the exact item: in the app's open window, or a new one", async () => {
    const { sw } = await installed("/teacher");
    await sw.tap("/teacher/notifications/open/n2");
    expect(sw.opened).toEqual(["/teacher/notifications/open/n2"]);
    sw.windows.push({ url: `${ORIGIN}/family` }, { url: `${ORIGIN}/teacher/classes` });
    await sw.tap("/teacher/notifications/open/n3");
    expect(sw.windows).toEqual([{ url: `${ORIGIN}/family` }, { url: `${ORIGIN}/teacher/classes`, focused: true, navigatedTo: "/teacher/notifications/open/n3" }]);
    expect(sw.opened).toHaveLength(1);
    await sw.tap("https://evil.example/x");
    expect(sw.windows[1].navigatedTo).toBe("/teacher/notifications");
  });
});
