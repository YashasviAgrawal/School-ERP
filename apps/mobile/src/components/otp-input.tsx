import { useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useT } from "../i18n";
import { useTheme } from "../theme";

/**
 * Six boxes for the SMS code. One hidden text box takes the typing, so the
 * phone can fill the code from the SMS (iOS and Android autofill) and paste
 * works; the boxes only show what is in it.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  error,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  error?: boolean;
  autoFocus?: boolean;
}) {
  const { c, radius } = useTheme();
  const t = useT();
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, 5);
  return (
    <Pressable accessible={false} onPress={() => ref.current?.focus()} style={styles.row}>
      {Array.from({ length: 6 }, (_, i) => {
        const on = focused && i === active;
        return (
          <View
            key={i}
            style={[
              styles.box,
              { borderRadius: radius.lg, backgroundColor: c.card, borderColor: error ? c.danger : on ? c.brand : c.input, borderWidth: on ? 2 : 1 },
            ]}
          >
            <Text style={[styles.digit, { color: c.foreground }]}>{value[i] ?? ""}</Text>
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => {
          const digits = t.replace(/\D/g, "").slice(0, 6);
          onChange(digits);
          if (digits.length === 6) onComplete?.(digits);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === "android" ? "sms-otp" : "one-time-code"}
        maxLength={6}
        accessibilityLabel={t("signin.codeLabel")}
        caretHidden
        style={[StyleSheet.absoluteFill, styles.hidden, Platform.OS === "web" ? ({ outlineStyle: "none", cursor: "text" } as object) : null]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, justifyContent: "space-between" },
  box: { flex: 1, aspectRatio: 0.86, maxWidth: 56, alignItems: "center", justifyContent: "center" },
  digit: { fontSize: 24, fontWeight: "700" },
  hidden: { opacity: 0, color: "transparent", fontSize: 1 },
});
