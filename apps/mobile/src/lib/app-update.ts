import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { appHeaders } from "./app-info";
import { createAppUpdate } from "./app-update-core";
import { apiUrl } from "./brand";
import { deviceKv } from "./device-kv";

/** The app's one update check: at launch, back in front, and on any 426. */
export const appUpdate = createAppUpdate({ baseUrl: apiUrl, headers: appHeaders, fetch: (input, init) => globalThis.fetch(input, init), kv: deviceKv });

export const useAppUpdate = () => useSyncExternalStore(appUpdate.subscribe, appUpdate.getState, appUpdate.getState);

export function useAppUpdateStart() {
  useEffect(() => {
    void appUpdate.start();
    const sub = AppState.addEventListener("change", (s) => s === "active" && void appUpdate.resumed());
    return () => sub.remove();
  }, []);
}
