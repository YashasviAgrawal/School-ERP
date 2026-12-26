import { Platform, useColorScheme } from "react-native";
import { colors, readableOn, space } from "@erp/ui/tokens";
import { brand } from "../lib/brand";

export type Theme = ReturnType<typeof useTheme>;

/** Mix two hex colours: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number) {
  const rgb = (hex: string) => {
    const h = hex.replace("#", "");
    const full = h.length === 3 ? h.replace(/./g, (x) => x + x) : h.slice(0, 6);
    const n = parseInt(full, 16);
    return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Is a colour light enough that dark text reads on it (lime, yellow, sky)? */
export const isLight = (hex: string) => readableOn(hex) !== "#ffffff";

/**
 * The app's surfaces, from the School Growth Lab design system: page grey
 * with white cards and no borders, near-black text, hairline dividers, and
 * soft orange and red only for what needs a look.
 */
const SURFACES = {
  light: {
    background: "#f6f6f6",
    foreground: "#0a0a0a",
    card: "#ffffff",
    muted: "#f2f2f2",
    mutedForeground: "#6b6b6b",
    border: "#e3e3e3",
    input: "#858585",
    warningSoft: "#fde7d6",
    dangerSoft: "#f9e0e1",
    /** the deep green card (a register to mark, the month's fees) and what sits on it */
    green: "#14532d",
    onGreen: "#ffffff",
  },
  dark: {
    background: "#0a0a0a",
    foreground: "#f6f6f6",
    card: "#141414",
    muted: "#1c1c1c",
    mutedForeground: "#a3a3a3",
    border: "#262626",
    input: "#6b6b6b",
    warningSoft: "#3a2412",
    dangerSoft: "#3a1416",
    green: "#0e3b20",
    onGreen: "#ffffff",
  },
} as const;

/** The system's lime: the default brand, and what an unbranded build uses. */
const SGL_LIME = ["#9dd32a", "#9cd229"];

/** Corners: soft cards, pill buttons. */
export const radius = { sm: 10, md: 12, lg: 14, xl: 20, "2xl": 24, full: 999 } as const;

/**
 * The colours of a screen. The school's brand colour comes in three strengths:
 * `brandFill` for big buttons, bars and the picked choice (with
 * `brandForeground` on it), `brandSoft` behind a picked tab or a tile, and
 * `brand` for text, icons and borders, made dark enough to read on white when
 * the school's colour is a light one such as lime.
 */
export function useTheme() {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const s = SURFACES[scheme];
  const fill = brand.colors.brand;
  const light = isLight(fill);
  // the system's own lime pairs with its deep green for text and icons; a school's colour gets a readable shade of itself
  const sgl = SGL_LIME.includes(fill.toLowerCase());
  const ink = sgl ? colors[scheme].brand : scheme === "light" ? (light ? mix(fill, "#000000", 0.55) : fill) : light ? fill : mix(fill, "#ffffff", 0.35);
  const soft = sgl ? colors[scheme].limeSoft : scheme === "light" ? mix(fill, "#ffffff", 0.55) : mix(fill, s.card, 0.72);
  const c = {
    ...colors[scheme],
    ...s,
    brand: ink,
    brandFill: fill,
    brandForeground: light ? "#161616" : "#ffffff",
    brandSoft: soft,
    accent: sgl ? colors[scheme].limeSubtle : scheme === "light" ? mix(fill, "#ffffff", 0.8) : mix(fill, s.card, 0.82),
    accentForeground: ink,
  };
  return { scheme, c, radius, space } as const;
}

/**
 * Geist and Geist Mono (loaded in app/_layout.tsx). Each weight is its own
 * font file; Android draws the file as it is, so it gets no extra weight.
 */
const face = (family: string, weight: "400" | "500" | "600" | "700") => ({
  fontFamily: family,
  ...(Platform.OS === "android" ? {} : { fontWeight: weight }),
});
export const FONTS = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  semibold: "Geist_600SemiBold",
  bold: "Geist_700Bold",
  mono: "GeistMono_400Regular",
} as const;

/** A weight in its own Geist face, for a style that sets one: `{ ...W[600], color }`. */
export const W = {
  500: face(FONTS.medium, "500"),
  600: face(FONTS.semibold, "600"),
  700: face(FONTS.bold, "700"),
  800: face(FONTS.bold, "700"),
} as const;

export const font = {
  title: { ...face(FONTS.semibold, "600"), fontSize: 26, letterSpacing: -0.8 },
  /** the name at the top of a family screen */
  display: { ...face(FONTS.semibold, "600"), fontSize: 20, letterSpacing: -0.5 },
  /** a card's own title: Homework, Receipts */
  section: { ...face(FONTS.semibold, "600"), fontSize: 18, letterSpacing: -0.4 },
  heading: { ...face(FONTS.semibold, "600"), fontSize: 17, letterSpacing: -0.3 },
  body: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  tiny: { ...face(FONTS.medium, "500"), fontSize: 12, letterSpacing: 0 },
  /** a sum of money or a big number */
  amount: { ...face(FONTS.semibold, "600"), fontSize: 32, letterSpacing: -1, fontVariant: ["tabular-nums" as const] },
  /** codes and figures in fixed-width digits: receipt numbers, admission numbers, marks out of */
  mono: { fontFamily: FONTS.mono, fontSize: 12.5, letterSpacing: 0 },
};
