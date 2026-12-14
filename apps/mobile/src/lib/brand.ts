import Constants from "expo-constants";
import type { Brand } from "../../app.config";

const extra = (Constants.expoConfig?.extra ?? {}) as { brand?: Brand; apiUrl?: string };

const fallback: Brand = {
  slug: "common",
  appName: "School ERP",
  schoolCode: null,
  scheme: "schoolerp",
  bundleId: "in.yourerp.app",
  androidPackage: "in.yourerp.app",
  colors: { brand: "#524ce3" },
  updateChannel: "common",
};

/**
 * The brand this build was made for (APP_BRAND at build time). Expo's config
 * serializer turns a null into {}, so the school code is read back as a
 * string or nothing.
 */
export const brand: Brand = extra.brand
  ? { ...extra.brand, schoolCode: typeof extra.brand.schoolCode === "string" && extra.brand.schoolCode ? extra.brand.schoolCode : null }
  : fallback;

export const apiUrl = extra.apiUrl ?? "http://localhost:4000";
