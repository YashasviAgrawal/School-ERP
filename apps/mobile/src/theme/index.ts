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
 * The app's own surfaces: a soft grey page with white cards and no borders,
 * near-black text, and warm peach for what needs a look. The status colours
 * stay the web design's, so a mark means the same everywhere.
 */
const SURFACES = {
  light: {
    background: "#f5f5f5",
    foreground: "#161616",
    card: "#ffffff",
    muted: "#f1f1f1",
    mutedForeground: "#6b6b6b",
    border: "#ececec",
    input: "#e2e2e2",
    warningSoft: "#fde6d6",
    dangerSoft: "#fde3dd",
  },
  dark: {
    background: "#0f100e",
    foreground: "#f1f2ee",
    card: "#1a1b18",
    muted: "#252622",
    mutedForeground: "#a2a49c",
    border: "#2c2d29",
    input: "#3a3b36",
    warningSoft: "#47301c",
    dangerSoft: "#4b2220",
  },
} as const;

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
  const ink = scheme === "light" ? (light ? mix(fill, "#000000", 0.55) : fill) : light ? fill : mix(fill, "#ffffff", 0.35);
  const soft = scheme === "light" ? mix(fill, "#ffffff", 0.55) : mix(fill, s.card, 0.72);
  const c = {
    ...colors[scheme],
    ...s,
    brand: ink,
    brandFill: fill,
    brandForeground: light ? "#161616" : "#ffffff",
    brandSoft: soft,
    accent: scheme === "light" ? mix(fill, "#ffffff", 0.8) : mix(fill, s.card, 0.82),
    accentForeground: ink,
  };
  return { scheme, c, radius, space } as const;
}

/** Codes and figures in fixed-width digits: receipt numbers, marks out of. */
const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" });

export const font = {
  title: { fontSize: 26, fontWeight: "700" as const, letterSpacing: -0.6 },
  /** the name at the top of a family screen */
  display: { fontSize: 20, fontWeight: "700" as const, letterSpacing: -0.4 },
  /** a card's own title: Homework, Receipts */
  section: { fontSize: 18, fontWeight: "700" as const, letterSpacing: -0.3 },
  heading: { fontSize: 17, fontWeight: "600" as const, letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
  tiny: { fontSize: 12, fontWeight: "600" as const, letterSpacing: 0.1 },
  /** a sum of money or a big number */
  amount: { fontSize: 32, fontWeight: "700" as const, letterSpacing: -0.8, fontVariant: ["tabular-nums" as const] },
  mono: { fontFamily: mono, fontSize: 12.5, letterSpacing: 0.2 },
};
