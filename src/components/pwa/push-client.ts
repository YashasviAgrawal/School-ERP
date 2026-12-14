import type { PwaApp } from "@/server/pwa/identity";
import { swAllowed } from "./offline-support";

/**
 * Alerts in the browser (web push). Android Chrome, desktop browsers and an iPhone app on the
 * home screen (iOS 16.4 and later) can take them; Safari on an iPhone, outside the home screen,
 * can't.
 */
export type PushSupport = "ok" | "ios-install" | "unsupported";

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  if (isIos() && !standalone()) return "ios-install";
  if (!("PushManager" in window) || !("Notification" in window) || !swAllowed()) return "unsupported";
  return "ok";
}

export const permission = (): NotificationPermission => ("Notification" in window ? Notification.permission : "denied");

const bytes = (b64u: string) => {
  const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function registration(app: PwaApp) {
  await navigator.serviceWorker.register("/sw.js", { scope: `/${app}`, updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

/** The subscription the browser already holds for this app, if it was made with today's key. */
export async function currentSubscription(app: PwaApp, key: string) {
  const reg = await navigator.serviceWorker.getRegistration(`/${app}`);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  const made = sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  const want = bytes(key);
  return made && made.length === want.length && made.every((b, i) => b === want[i]) ? sub : null;
}

/** Ask the phone (the person taps "Allow"), then subscribe. Null: they said no. */
export async function subscribe(app: PwaApp, key: string) {
  const reg = await registration(app);
  if ((await Notification.requestPermission()) !== "granted") return null;
  const old = await reg.pushManager.getSubscription();
  const same = await currentSubscription(app, key);
  if (old && !same) await old.unsubscribe(); // made with an old key
  return same ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
}

export async function unsubscribe(app: PwaApp) {
  const reg = await navigator.serviceWorker.getRegistration(`/${app}`);
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

/** The phone's own answer to "Not now" on the home-screen offer: asked again after 30 days. */
const OFFER_KEY = (app: PwaApp) => `vps:push-offer:${app}`;
export const offerDismissed = (app: PwaApp) => Date.now() - Number(localStorage.getItem(OFFER_KEY(app)) || 0) < 30 * 24 * 3600 * 1000;
export const dismissOffer = (app: PwaApp) => localStorage.setItem(OFFER_KEY(app), String(Date.now()));
