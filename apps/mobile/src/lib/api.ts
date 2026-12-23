import { ApiError } from "@erp/api-client";
import { Platform } from "react-native";
import type { Me } from "@erp/contracts";
import { apiUrl, brand } from "./brand";
import { watchedFetch } from "./connection";
import { deviceKv } from "./device-kv";
import { worksOffline } from "./offline-core";
import { createSession } from "./session-core";
import { refreshStore } from "./storage";

const DEVICE = Platform.OS === "ios" ? "iPhone app" : Platform.OS === "android" ? "Android app" : "Web browser";

/** The app's one session and API client. */
export const session = createSession({
  baseUrl: apiUrl,
  headers: { "x-client": "mobile", "x-app-brand": brand.slug },
  transport: Platform.OS === "web" ? "cookie" : "body",
  store: refreshStore,
  device: DEVICE,
  fetch: watchedFetch,
  // teachers can open the app with no signal to mark a register or enter marks
  saved: {
    get: async () => {
      const raw = await deviceKv.get("me");
      try {
        return raw ? (JSON.parse(raw) as Me) : null;
      } catch {
        return null;
      }
    },
    set: (me) => deviceKv.set("me", me ? JSON.stringify(me) : null),
  },
  keepsOffline: worksOffline,
});

export const api = session.api;

/** A sentence for any error, for inline messages. */
export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}
