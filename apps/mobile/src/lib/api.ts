import { ApiError } from "@erp/api-client";
import { Platform } from "react-native";
import { apiUrl, brand } from "./brand";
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
});

export const api = session.api;

/** A sentence for any error, for inline messages. */
export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}
