import { APP_HEADERS, appClientId, type AppPlatform } from "@erp/contracts";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { brand } from "./brand";

/** This build's version (app.config's `version`), as the console compares it. */
export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";

export const APP_PLATFORM: AppPlatform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";

/** This app on this platform, as the server knows it: "app.common.android". */
export const CLIENT_ID = appClientId(brand.slug, APP_PLATFORM);

/**
 * Sent on every call, so the server knows which app and version is asking
 * (the design: "Apps send X-Client-Id, X-App-Version and Accept-Language on
 * every call"; the session adds the language).
 */
export const appHeaders: Record<string, string> = {
  [APP_HEADERS.client]: CLIENT_ID,
  [APP_HEADERS.version]: APP_VERSION,
};
