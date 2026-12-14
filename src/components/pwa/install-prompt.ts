/**
 * The browser offers installing once (Android and desktop Chrome), often before the More screen
 * opens, so the offer is kept from the first page of the app on (OfflineSupport imports this).
 */
export type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let saved: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    saved = e as InstallPrompt;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    saved = null;
    changed();
  });
}

export const installPrompt = () => saved;
export function subscribeInstall(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
/** Show the browser's install dialog; true when the app was installed. */
export async function runInstall() {
  if (!saved) return false;
  const p = saved;
  await p.prompt();
  const { outcome } = await p.userChoice;
  if (outcome === "accepted") saved = null;
  changed();
  return outcome === "accepted";
}
