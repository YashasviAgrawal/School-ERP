import Ionicons from "@expo/vector-icons/Ionicons";
import type { NoticeTag } from "@erp/contracts";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Switch, Text, View, type ViewStyle } from "react-native";
import { useT } from "../i18n";
import { font, useTheme } from "../theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** A screen's title with an optional line under it and buttons on the right. */
export function Header({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={styles.header}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
          {title}
        </Text>
        {subtitle ? <Text style={[font.body, { color: c.mutedForeground }]}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** A white rounded box, the same everywhere. */
export function Box({ children, style, padded = true }: { children: ReactNode; style?: ViewStyle; padded?: boolean }) {
  const { c, radius } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: c.card, borderColor: c.border, borderWidth: 1, borderRadius: radius.xl, overflow: "hidden" },
        padded && { padding: 16 },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text style={[font.tiny, { color: c.mutedForeground }]}>{children}</Text>
      {right}
    </View>
  );
}

/** A small link-like button: "See all", "Mark all read". */
export function TextButton({ label, onPress, icon }: { label: string; onPress: () => void; icon?: IconName }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.textButton, { opacity: pressed ? 0.6 : 1 }]}>
      {icon ? <Ionicons name={icon} size={16} color={c.brand} /> : null}
      <Text style={[font.small, { color: c.brand, fontWeight: "600" }]}>{label}</Text>
    </Pressable>
  );
}

/** Nothing here yet, said kindly, with what will appear. */
export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  const { c, radius } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: c.accent, borderRadius: radius["2xl"] }]}>
        <Ionicons name={icon} size={26} color={c.brand} />
      </View>
      <Text style={[font.heading, { color: c.foreground, textAlign: "center" }]}>{title}</Text>
      {body ? <Text style={[font.body, { color: c.mutedForeground, textAlign: "center", maxWidth: 320 }]}>{body}</Text> : null}
      {action}
    </View>
  );
}

/** One row of a list drawn as a single rounded box: the first and last rows carry its top and bottom. */
export function Cell({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const { c, radius } = useTheme();
  const r = radius.xl;
  return (
    <View
      style={{
        backgroundColor: c.card,
        borderColor: c.border,
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderTopWidth: first ? 1 : 0,
        borderBottomWidth: last ? 1 : 0,
        borderTopLeftRadius: first ? r : 0,
        borderTopRightRadius: first ? r : 0,
        borderBottomLeftRadius: last ? r : 0,
        borderBottomRightRadius: last ? r : 0,
        overflow: "hidden",
      }}
    >
      {children}
    </View>
  );
}

export function Loading() {
  const { c } = useTheme();
  return <ActivityIndicator color={c.brand} style={{ padding: 32 }} />;
}

/** The same colours as the admin panel for each kind of notice. */
export const TAG_COLOR: Record<NoticeTag, string> = {
  general: "#64748b",
  event: "#7c3aed",
  holiday: "#059669",
  exam: "#0284c7",
  fees: "#d97706",
  meeting: "#e11d48",
};

export function Chip({ label, color, icon, solid }: { label: string; color: string; icon?: IconName; solid?: boolean }) {
  return (
    <View style={[styles.chip, { backgroundColor: solid ? color : color + "1f" }]}>
      {icon ? <Ionicons name={icon} size={12} color={solid ? "#fff" : color} /> : null}
      <Text style={{ color: solid ? "#fff" : color, fontSize: 11.5, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

export function TagChip({ tag }: { tag: NoticeTag }) {
  const t = useT();
  return <Chip label={t(`tag.${tag}`)} color={TAG_COLOR[tag]} />;
}

/** An on/off switch in the app's colours (the web build needs its thumb colour set apart). */
export function Toggle({ label, value, onChange, tint }: { label: string; value: boolean; onChange: (v: boolean) => void; tint?: string }) {
  const { c } = useTheme();
  const web = Platform.OS === "web" ? ({ activeThumbColor: "#fff", activeTrackColor: tint ?? c.brand } as object) : {};
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={onChange}
      trackColor={{ true: tint ?? c.brand, false: c.muted }}
      thumbColor="#fff"
      {...web}
    />
  );
}

/** The unread dot. */
export function Dot({ color }: { color: string }) {
  return <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color }} />;
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  textButton: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 40, paddingHorizontal: 16 },
  emptyIcon: { width: 60, height: 60, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
});
