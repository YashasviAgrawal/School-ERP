import Ionicons from "@expo/vector-icons/Ionicons";
import type { ChildYear, MyChild } from "@erp/contracts";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { useLocale, useT } from "../i18n";
import { firstName, fullDate } from "../lib/format";
import { font, useTheme } from "../theme";
import { Note } from "./ui";

/**
 * The school years a child was here, newest first, as chips: this year, then
 * each past year with the class they were in. Past years are read-only.
 * Hidden when there is only one year to show.
 */
export function YearPicker({ years, value, onChange }: { years: ChildYear[]; value: string | null; onChange: (id: string | null) => void }) {
  const t = useT();
  const { c } = useTheme();
  if (years.length < 2) return null;
  // the year the app opens on: this year, or a leaver's last
  const first = years[0]!.id;
  const on = value ?? first;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
      accessibilityRole="tablist"
      accessibilityLabel={t("years.label")}
    >
      {years.map((y) => {
        const picked = y.id === on;
        const label = [y.current ? t("years.this") : y.name, y.classLabel].filter(Boolean).join(" · ");
        return (
          <Pressable
            key={y.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: picked }}
            accessibilityLabel={y.current ? `${t("years.this")}, ${y.name}${y.classLabel ? `, ${y.classLabel}` : ""}` : label}
            onPress={() => onChange(y.id === first ? null : y.id)}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: picked ? c.brandFill : c.card, borderColor: picked ? c.brandFill : c.card, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            {!y.current ? <Ionicons name="time-outline" size={14} color={picked ? c.brandForeground : c.mutedForeground} /> : null}
            <Text style={[font.small, { fontWeight: "600", color: picked ? c.brandForeground : c.foreground }]}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** "Meera left the school on 10 Dec 2026. You can see her past records here until 10 Mar 2027." */
export function LeftNote({ child }: { child: Pick<MyChild, "name" | "left"> | null }) {
  const t = useT();
  const locale = useLocale();
  if (!child?.left) return null;
  return (
    <Note tone="info">{t("left.note", { name: firstName(child.name), on: fullDate(child.left.on, locale), until: fullDate(child.left.until, locale) })}</Note>
  );
}

/** A note on a past year's screen: what it shows, and that nothing in it changes. */
export function PastYearNote({ name }: { name: string }) {
  const t = useT();
  return <Note tone="info">{t("years.past", { name })}</Note>;
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
});
