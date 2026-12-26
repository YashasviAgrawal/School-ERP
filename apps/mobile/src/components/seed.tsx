import Ionicons from "@expo/vector-icons/Ionicons";
import { View } from "react-native";
import { brand } from "../lib/brand";
import { useTheme } from "../theme";

/**
 * The School Growth Lab Seed S: a half-disc opening left over one opening
 * right, overlapping a little, so it reads as an S and as a seed. Drawn with
 * plain views from the logo's geometry (a 46 by 100 box: the top disc spans
 * 0 to 25 across, the bottom 21 to 46), so the app needs no SVG library.
 */
export function SeedSymbol({ height = 40, tone = "full" }: { height?: number; tone?: "full" | "on-dark" }) {
  const { c, scheme } = useTheme();
  const u = height / 100;
  const top = c.lime;
  const bottom = tone === "on-dark" || scheme === "dark" ? "#ffffff" : c.green;
  const half = { position: "absolute" as const, width: 25 * u, height: 50 * u };
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 46 * u, height }}>
      <View style={[half, { left: 0, top: 0, backgroundColor: top, borderTopLeftRadius: 25 * u, borderBottomLeftRadius: 25 * u }]} />
      <View style={[half, { left: 21 * u, top: 50 * u, backgroundColor: bottom, borderTopRightRadius: 25 * u, borderBottomRightRadius: 25 * u }]} />
    </View>
  );
}

/** Is this the system's own build (lime brand), not a school's white-label app with its own colour and mark? */
export const isSglBuild = ["#9dd32a", "#9cd229"].includes(brand.colors.brand.toLowerCase());

/**
 * The app's mark at the top of the first screen and the splash: the Seed S
 * in the system's own build, the school's colour with a cap in a school's
 * own app.
 */
export function AppMark({ size = 72 }: { size?: number }) {
  const { c, radius } = useTheme();
  if (isSglBuild) return <SeedSymbol height={size} />;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", backgroundColor: c.brandFill, borderRadius: radius["2xl"] }}>
      <Ionicons name="school" size={size * 0.47} color={c.brandForeground} />
    </View>
  );
}
