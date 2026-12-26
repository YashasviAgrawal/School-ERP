import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { forwardRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { readableOn } from "@erp/ui/tokens";
import { useT } from "../i18n";
import { font, useTheme, W } from "../theme";
import { OfflineBar } from "./offline-bar";

type IconName = ComponentProps<typeof Ionicons>["name"];
/** What a ref to a text box holds (focus, blur). */
export type TextInputHandle = ComponentRef<typeof TextInput>;

/** A page that scrolls, keeps clear of the keyboard and the notch, and stays readable on a tablet. */
export function Screen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <OfflineBar />
          {children}
        </ScrollView>
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function BackButton({ onPress }: { onPress?: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      hitSlop={8}
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
      style={({ pressed }) => [styles.back, { backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}
    >
      <Ionicons name="chevron-back" size={20} color={c.foreground} />
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label: string; hint?: string; error?: string | null; prefix?: string; trailing?: ReactNode };

/** A labelled text box with room for a hint or an error under it. */
export const Field = forwardRef<TextInputHandle, FieldProps>(function Field({ label, hint, error, prefix, trailing, style, ...input }, ref) {
  const { c, radius } = useTheme();
  const [focused, setFocused] = useState(false);
  // the design system's focus is ink, not colour
  const border = error ? c.danger : focused ? c.foreground : c.input;
  return (
    <View style={{ gap: 6 }}>
      <Text style={[font.small, { color: c.foreground, ...W[600] }]}>{label}</Text>
      <View
        style={[
          styles.box,
          { borderColor: border, borderRadius: radius.lg, backgroundColor: c.card, borderWidth: focused ? 2 : 1, paddingHorizontal: focused ? 13 : 14 },
        ]}
      >
        {prefix ? <Text style={[font.body, { color: c.mutedForeground, marginRight: 8 }]}>{prefix}</Text> : null}
        <TextInput
          ref={ref}
          placeholderTextColor={c.mutedForeground}
          accessibilityLabel={label}
          aria-invalid={Boolean(error)}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, { color: c.foreground }, Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null, style]}
        />
        {trailing}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[font.small, { color: c.danger }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[font.small, { color: c.mutedForeground }]}>{hint}</Text>
      ) : null}
    </View>
  );
});

/** A password box with a show/hide eye. */
export const PasswordField = forwardRef<TextInputHandle, Omit<FieldProps, "secureTextEntry" | "trailing">>(function PasswordField(props, ref) {
  const { c } = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <Field
      ref={ref}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="current-password"
      textContentType="password"
      {...props}
      secureTextEntry={!shown}
      trailing={
        <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={10} onPress={() => setShown((s) => !s)}>
          <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={20} color={c.mutedForeground} />
        </Pressable>
      }
    />
  );
});

type ButtonProps = {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: IconName;
};

export function Button({ label, onPress, busy, disabled, variant = "primary", icon }: ButtonProps) {
  const { c, radius } = useTheme();
  const off = disabled || busy;
  const bg = variant === "primary" ? c.brandFill : variant === "secondary" ? c.card : variant === "danger" ? c.dangerSoft : "transparent";
  const fg = variant === "primary" ? c.brandForeground : variant === "danger" ? c.danger : variant === "ghost" ? c.brand : c.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderRadius: radius.full, opacity: off && !busy ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
        variant === "secondary" ? { borderWidth: 1, borderColor: c.input } : null,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
      <Text style={[font.heading, { color: fg, fontSize: 16, ...W[600] }]}>{label}</Text>
    </Pressable>
  );
}

const TONES = {
  danger: { icon: "alert-circle", fg: "danger", bg: "dangerSoft" },
  info: { icon: "information-circle", fg: "info", bg: "infoSoft" },
  success: { icon: "checkmark-circle", fg: "success", bg: "successSoft" },
  warning: { icon: "warning", fg: "warning", bg: "warningSoft" },
} as const;

/** A short coloured message: an error, a hint, a success. */
export function Note({ tone = "info", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  const { c, radius } = useTheme();
  const t = TONES[tone];
  return (
    <View
      accessibilityRole={tone === "danger" ? "alert" : "text"}
      accessibilityLiveRegion="polite"
      style={[styles.note, { backgroundColor: c[t.bg], borderRadius: radius.lg }]}
    >
      <Ionicons name={t.icon} size={18} color={c[t.fg]} />
      <Text style={[font.small, { color: c.foreground, flex: 1 }]}>{children}</Text>
    </View>
  );
}

/** Two or three choices side by side, like "SMS code" and "Password". */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const { c, radius } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: c.muted, borderRadius: radius.full }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            onPress={() => onChange(o.value)}
            style={[styles.segment, { borderRadius: radius.full, backgroundColor: on ? c.brandFill : "transparent" }]}
          >
            <Text numberOfLines={1} style={[font.small, { ...W[600], color: on ? c.brandForeground : c.mutedForeground }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const TITLES = /^(dr|mr|mrs|ms|shri|smt|prof)\.?$/i;

/** Initials in a coloured circle ("Dr. Rajesh Mehta" → RM). */
export function Avatar({ name, color, size = 44, src }: { name: string; color: string; size?: number; src?: string | null }) {
  if (src)
    return (
      <Image source={{ uri: src }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    );
  const initials = name
    .split(/\s+/)
    .filter((w) => w && !TITLES.test(w))
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: color.startsWith("#") ? readableOn(color) : "#fff", ...W[700], fontSize: size * 0.36 }}>{initials}</Text>
    </View>
  );
}

/**
 * A role's name as a quiet pill: the design system keeps colour for status,
 * so every role wears the same lime-soft pill (the word says which).
 */
export function RolePill({ name }: { name: string; color?: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: c.brandSoft }]}>
      <View style={[styles.pillDot, { backgroundColor: c.brand }]} />
      <Text style={[font.tiny, { color: c.onLimeSoft }]}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 16, paddingTop: 12, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center", paddingBottom: 32 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  box: { flexDirection: "row", alignItems: "center", minHeight: 52 },
  input: { flex: 1, fontSize: 16, paddingVertical: 12 },
  button: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 18 },
  note: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: 12, alignItems: "flex-start" },
  segmented: { flexDirection: "row", padding: 4, gap: 4 },
  segment: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
});
