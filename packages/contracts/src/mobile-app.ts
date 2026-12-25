/*
 * A school's own mobile app (white label). Each one is a native build of the
 * one Expo app from a brand file, apps/mobile/brands/<slug>.json. The console
 * hands that file out as an "app kit"; apps/mobile/scripts/add-brand.mjs puts
 * it into the code, with the school's logo as the icon.
 */

/** Every school app's store id starts with this: in.yourerp.<school>. The common app is in.yourerp.app. */
export const MOBILE_APP_ID_PREFIX = "in.yourerp";

/** The colour a school app uses when the school has none set. */
export const MOBILE_APP_DEFAULT_COLOR = "#4338ca";

/** Home screens cut longer app names short (about 12 characters on most phones). */
export const MOBILE_APP_NAME_FITS = 12;

/** What apps/mobile/brands/<slug>.json holds for a school's own app (app.config.ts checks it). */
export type MobileBrandFile = {
  slug: string;
  appName: string;
  /** fixed in the app: people never type it */
  schoolCode: string;
  /** the app's link scheme: <scheme>://… opens it */
  scheme: string;
  bundleId: string;
  androidPackage: string;
  colors: { brand: string };
  /** over-the-air updates for this school's app only */
  updateChannel: string;
};

/** The file the console downloads: the brand file, plus where to fetch the logo for the icon. */
export type MobileAppKit = {
  kit: 1;
  brand: MobileBrandFile;
  /** the school's public logo link, or null when it has no logo yet */
  logoUrl: string | null;
};

type SchoolForApp = {
  name: string;
  code: string;
  slug: string;
  brand: { color: string | null; appName: string | null; logoUrl?: string | null };
};

/**
 * The last part of the school app's store id: the slug without dashes, as a
 * store id part must start with a letter and Android takes no dashes, iOS no
 * underscores ("vps-jaipur" → "vpsjaipur", "21st-century" → "s21stcentury").
 */
export function mobileAppIdPart(slug: string): string {
  const bare = slug.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^[a-z]/.test(bare) ? bare : `s${bare}`;
}

/** The brand file for a school's own app; null while it has no app name (it uses the common app). */
export function mobileBrandFile(school: SchoolForApp, idPrefix = MOBILE_APP_ID_PREFIX): MobileBrandFile | null {
  const appName = school.brand.appName?.trim();
  if (!appName) return null;
  const id = mobileAppIdPart(school.slug);
  const color = school.brand.color && /^#[0-9a-f]{6}$/i.test(school.brand.color) ? school.brand.color : MOBILE_APP_DEFAULT_COLOR;
  return {
    slug: school.slug,
    appName,
    schoolCode: school.code,
    scheme: `${id}school`,
    bundleId: `${idPrefix}.${id}`,
    androidPackage: `${idPrefix}.${id}`,
    colors: { brand: color.toLowerCase() },
    updateChannel: school.slug,
  };
}

/** The app kit the console downloads; null while the school has no app name. */
export function mobileAppKit(school: SchoolForApp, idPrefix = MOBILE_APP_ID_PREFIX): MobileAppKit | null {
  const brand = mobileBrandFile(school, idPrefix);
  return brand ? { kit: 1, brand, logoUrl: school.brand.logoUrl ?? null } : null;
}
