import { ApiError } from "@erp/api-client";
import type { Me } from "@erp/contracts";
import { APP_PLATFORM, appHeaders } from "./app-info";
import { apiUrl } from "./brand";
import { watchedFetch } from "./connection";
import { deviceKv } from "./device-kv";
import { opensOffline } from "./offline-core";
import { createSession } from "./session-core";
import { refreshStore } from "./storage";

const DEVICE = APP_PLATFORM === "ios" ? "iPhone app" : APP_PLATFORM === "android" ? "Android app" : "Web browser";

/** The app's one session and API client. */
export const session = createSession({
  baseUrl: apiUrl,
  headers: appHeaders,
  transport: APP_PLATFORM === "web" ? "cookie" : "body",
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
  keepsOffline: opensOffline,
});

export const api = session.api;

/** A sentence for any error, for inline messages. */
export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}
