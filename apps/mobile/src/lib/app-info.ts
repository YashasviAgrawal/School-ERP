import { APP_HEADERS, type AppPlatform } from "@erp/contracts";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { brand } from "./brand";

/** This build's version (app.config's `version`), as the console compares it. */
export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";

export const APP_PLATFORM: AppPlatform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";

/** Sent on every call, so the server knows which app and version is asking (the design: X-App-Version on every call). */
export const appHeaders: Record<string, string> = {
  "x-client": "mobile",
  [APP_HEADERS.brand]: brand.slug,
  [APP_HEADERS.platform]: APP_PLATFORM,
  [APP_HEADERS.version]: APP_VERSION,
};
