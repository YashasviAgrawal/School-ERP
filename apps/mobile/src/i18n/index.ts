import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getLocales } from "expo-localization";
import { prefs } from "../lib/prefs";
import type { Key } from "./strings";
import { translate, type Locale, type Vars } from "./translate";

export type { Key, Locale, Vars };
export { translate };

/** The phone's own language decides the first launch; the person's choice is kept after that. */
function deviceLocale(): Locale {
  try {
    return getLocales()[0]?.languageCode === "hi" ? "hi" : "en";
  } catch {
    return "en";
  }
}

let current: Locale = deviceLocale();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function getLocale() {
  return current;
}

export function setLocale(l: Locale) {
  if (l === current) return;
  current = l;
  for (const fn of listeners) fn();
  void prefs.set("locale", l);
}

/** Pick up the saved language once, when the app opens. */
export function useLocaleStart() {
  useEffect(() => {
    void prefs.get("locale").then((saved) => {
      if (saved === "en" || saved === "hi") setLocale(saved);
    });
  }, []);
}

export function useLocale() {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

/** t("notices.title"), in the person's language; re-renders when they switch. */
export function useT() {
  const l = useLocale();
  return useCallback((key: Key, vars?: Vars) => translate(l, key, vars), [l]);
}

export type T = ReturnType<typeof useT>;
