import { useEffect, useSyncExternalStore } from "react";
import * as LocalAuthentication from "expo-local-authentication";
import { AppState, Platform } from "react-native";
import { getLocale, translate } from "../i18n";
import { session } from "./api";
import { brand } from "./brand";
import { createAppLock, type Biometric } from "./lock-core";
import { prefs } from "./prefs";

/** What this phone can unlock with: a fingerprint, a face, or nothing set up (and never in a browser). */
async function biometric(): Promise<Biometric> {
  if (Platform.OS === "web") return null;
  if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) return null;
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  return types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT) ? "fingerprint" : "face";
}

/** The app's one lock: kept in SecureStore on a phone, beside the session it guards. */
export const appLock = createAppLock({
  load: (name) => prefs.get(name),
  save: (name, value) => prefs.set(name, value),
  biometric,
  async prompt() {
    const l = getLocale();
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: translate(l, "lock.bioPrompt", { app: brand.appName }),
      cancelLabel: translate(l, "lock.usePin"),
      // the app's own PIN is the fallback, not the phone's passcode
      disableDeviceFallback: true,
    });
    return r.success;
  },
  signOut: () => session.signOut(),
});

/** Who the session says is signed in, passed on to the lock. */
function followSession() {
  const s = session.getState();
  if (s.status === "signed_in") void appLock.session(s.me.user.id);
  else if (s.status === "signed_out") void appLock.session(null);
}

/** Start the lock once, beside the session, and keep it in step with the session and the app's comings and goings. */
export function useAppLockStart() {
  useEffect(() => {
    void appLock.start().then(followSession);
    const off = session.subscribe(followSession);
    const sub = AppState.addEventListener("change", (s) => appLock.appState(s));
    return () => {
      off();
      sub.remove();
    };
  }, []);
}

export function useAppLock() {
  return useSyncExternalStore(appLock.subscribe, appLock.getState, appLock.getState);
}
