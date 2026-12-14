import Constants from "expo-constants";
import type { Brand } from "../../app.config";

const extra = (Constants.expoConfig?.extra ?? {}) as { brand?: Brand; apiUrl?: string };

/** The brand this build was made for (APP_BRAND at build time). */
export const brand: Brand = extra.brand ?? {
  slug: "common",
  appName: "School ERP",
  schoolCode: null,
  scheme: "schoolerp",
  bundleId: "in.yourerp.app",
  androidPackage: "in.yourerp.app",
  colors: { brand: "#524ce3" },
  updateChannel: "common",
};

export const apiUrl = extra.apiUrl ?? "http://localhost:4000";
