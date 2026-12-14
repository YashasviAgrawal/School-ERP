import { useColorScheme } from "react-native";
import { colors, radius, readableOn, space } from "@erp/ui/tokens";
import { brand } from "../lib/brand";

export type Theme = ReturnType<typeof useTheme>;

/** The web design's tokens, with the school's brand colour in place of the default. */
export function useTheme() {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const c = { ...colors[scheme], brand: brand.colors.brand, brandForeground: readableOn(brand.colors.brand) };
  return { scheme, c, radius, space } as const;
}

export const font = {
  title: { fontSize: 28, fontWeight: "700" as const, letterSpacing: -0.5 },
  heading: { fontSize: 17, fontWeight: "600" as const, letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
  tiny: { fontSize: 11, fontWeight: "600" as const, letterSpacing: 0.6, textTransform: "uppercase" as const },
};
