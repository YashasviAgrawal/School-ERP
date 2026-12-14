"use client";

import * as React from "react";
import type { PwaApp } from "@/server/pwa/identity";
// keeps the browser's install offer for the Install row under More
import "./install-prompt";

/**
 * Registers the service worker for this app (public/sw.js, scoped to /teacher or /family) and
 * tells it what it needs: whether this phone has an app lock and after how long, the code this
 * page runs on (so the app opens with no network), and the pages to keep fresh for offline use
 * (a class teacher's registers for today).
 *
 * Production only: in development the worker would serve stale code. Set localStorage
 * "vps:sw" to "1" to try it in development.
 */
export function OfflineSupport({ app, lock, warm = [] }: { app: PwaApp; lock: { on: boolean; afterSec: number }; warm?: string[] }) {
  const warmKey = warm.join("|");
  React.useEffect(() => {
    if (!swAllowed()) return;
    let gone = false;
    (async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", { scope: `/${app}`, updateViaCache: "none" });
        const reg = await navigator.serviceWorker.ready;
        if (gone || !reg.active) return;
        const sw = reg.active;
        sw.postMessage({ type: "lock", on: lock.on, afterMs: lock.afterSec * 1000 });
        sw.postMessage({ type: "static", urls: pageAssets() });
        if (warmKey) sw.postMessage({ type: "warm", urls: warmKey.split("|") });
      } catch {
        // no service worker (private mode, an old browser): the app works online as before
      }
    })();
    return () => {
      gone = true;
    };
  }, [app, lock.on, lock.afterSec, warmKey]);
  return null;
}

/** Whether this app runs its service worker here (production, or "vps:sw" set in development). */
export function swAllowed() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  return process.env.NODE_ENV === "production" || localStorage.getItem("vps:sw") === "1";
}

/** The code and styles this page loaded, so they're on the phone for the next offline start. */
function pageAssets() {
  const urls = new Set<string>();
  for (const e of performance.getEntriesByType("resource")) if (e.name.includes("/_next/static/")) urls.add(e.name);
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => s.src.includes("/_next/static/") && urls.add(s.src));
  document.querySelectorAll<HTMLLinkElement>("link[href]").forEach((l) => l.href.includes("/_next/static/") && urls.add(l.href));
  return [...urls].slice(0, 300);
}

/** On sign-out: delete the pages this app saved on the phone, so the next person can't open them offline. */
export async function forgetOfflinePages(app: PwaApp) {
  try {
    if (!("caches" in window)) return;
    for (const name of await caches.keys()) {
      if (!name.startsWith(`vps-${app}-pages-`)) continue;
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const path = new URL(req.url).pathname;
        if (!path.startsWith("/pwa/") && !path.startsWith("/__vps-sw/")) await cache.delete(req);
      }
    }
  } catch {
    // nothing saved, or storage is unavailable
  }
}
