import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { brand } from "../lib/brand";
import { appLock, useAppLock } from "../lib/lock";
import { PIN_LENGTH, type Biometric } from "../lib/lock-core";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";
import { Button, Note } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * Four dots and a big keypad, the way a phone's own lock looks. The PIN is
 * handed over as soon as the fourth digit is in; a wrong one shakes the dots.
 * In a browser the number keys and Backspace work too.
 */
export function PinPad({
  title,
  subtitle,
  error,
  errorKey = 0,
  onPin,
  bio,
  onBio,
  isLockScreen = false,
  footer,
}: {
  title: string;
  subtitle?: string;
  error?: string | null;
  /** bumped on each wrong PIN, to shake the dots again */
  errorKey?: number;
  onPin: (pin: string) => Promise<void> | void;
  bio?: Biometric;
  onBio?: () => void;
  isLockScreen?: boolean;
  footer?: ReactNode;
}) {
  const { c } = useTheme();
  const t = useT();
  const lock = useAppLock();
  const [digits, setDigits] = useState("");
  const typed = useRef("");
  const working = useRef(false);
  const shake = useRef(new Animated.Value(0)).current;

  const put = (v: string) => {
    typed.current = v;
    setDigits(v);
  };

  async function press(d: string) {
    if (working.current || typed.current.length >= PIN_LENGTH) return;
    const next = typed.current + d;
    put(next);
    if (next.length < PIN_LENGTH) return;
    working.current = true;
    // let the fourth dot show before the answer
    await new Promise((r) => setTimeout(r, 120));
    try {
      await onPin(next);
    } finally {
      working.current = false;
      put("");
    }
  }
  const back = () => !working.current && put(typed.current.slice(0, -1));

  useEffect(() => {
    if (!errorKey) return;
    shake.setValue(0);
    Animated.sequence([10, -10, 7, -7, 3, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: Platform.OS !== "web" }))).start();
  }, [errorKey, shake]);

  // a keyboard in a browser; a pad left under the lock screen doesn't listen
  const listening = Platform.OS === "web" && (isLockScreen || !lock.locked);
  useEffect(() => {
    if (!listening || typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) void press(e.key);
      else if (e.key === "Backspace") back();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // press and back read refs only
  }, [listening]);

  const key = (label: string, content: ReactNode, onPress: () => void, plain = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.key,
        plain ? null : { backgroundColor: pressed ? c.muted : c.card, borderColor: c.border, borderWidth: 1 },
        plain && pressed ? { backgroundColor: c.muted } : null,
      ]}
    >
      {content}
    </Pressable>
  );

  return (
    <View style={styles.pad}>
      <View style={{ gap: 6, alignItems: "center" }}>
        <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20, textAlign: "center" }]}>
          {title}
        </Text>
        {subtitle ? <Text style={[font.body, { color: c.mutedForeground, textAlign: "center", maxWidth: 300 }]}>{subtitle}</Text> : null}
      </View>
      <Animated.View accessibilityLabel={t("lock.digits", { n: digits.length })} style={[styles.dots, { transform: [{ translateX: shake }] }]}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              { borderColor: i < digits.length ? c.brand : error && !digits ? c.danger : c.border },
              i < digits.length ? { backgroundColor: c.brandFill } : null,
            ]}
          />
        ))}
      </Animated.View>
      <View style={{ minHeight: 36, justifyContent: "center", alignSelf: "stretch" }}>
        {error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[font.small, { color: c.danger, textAlign: "center", fontWeight: "600" }]}>
            {error}
          </Text>
        ) : null}
      </View>
      <View style={styles.keys}>
        {KEYS.map((d) => key(d, <Text style={[styles.digit, { color: c.foreground }]}>{d}</Text>, () => void press(d)))}
        {bio && onBio ? (
          key(
            t(bio === "face" ? "lock.useFace" : "lock.useFingerprint"),
            <Ionicons name={bio === "face" ? "scan" : "finger-print"} size={30} color={c.brand} />,
            onBio,
            true,
          )
        ) : (
          <View style={styles.key} />
        )}
        {key("0", <Text style={[styles.digit, { color: c.foreground }]}>0</Text>, () => void press("0"))}
        {key(t("lock.delete"), <Ionicons name="backspace-outline" size={26} color={c.foreground} />, back, true)}
      </View>
      {footer}
    </View>
  );
}

/** In front of everything while the app is locked: the PIN, or the fingerprint when it's on. */
export function LockScreen() {
  const { c, radius } = useTheme();
  const t = useT();
  const st = useAppLock();
  const { me } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [forgot, setForgot] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const bio = st.rec?.biometrics ? st.bio : null;

  // the fingerprint prompt comes up by itself when it's on
  useEffect(() => {
    if (bio) void appLock.unlockWithBiometric();
    // once, as the lock appears
  }, []);

  async function onPin(pin: string) {
    const r = await appLock.unlock(pin);
    if (r.ok) return;
    setError(r.left === 1 ? t("lock.lastTry") : t("lock.wrong", { n: r.left }));
    setErrorKey((k) => k + 1);
  }

  const first = me?.user.name.split(" ")[0];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={styles.lockPage} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: "center", gap: 10 }}>
          <View style={[styles.mark, { backgroundColor: c.brandFill, borderRadius: radius["2xl"] }]}>
            <Ionicons name="lock-closed" size={28} color={c.brandForeground} />
          </View>
          <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600" }]}>{brand.appName}</Text>
        </View>
        {forgot ? (
          <View style={{ gap: 14, alignSelf: "stretch" }}>
            <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20, textAlign: "center" }]}>
              {t("lock.forgot")}
            </Text>
            <Note tone="info">{t("lock.forgotBody")}</Note>
            <Button
              label={t("lock.forgotButton")}
              busy={leaving}
              onPress={() => {
                setLeaving(true);
                void appLock.forgot();
              }}
            />
            <Button label={t("common.cancel")} variant="ghost" onPress={() => setForgot(false)} />
          </View>
        ) : (
          <PinPad
            isLockScreen
            title={first ? t("lock.hello", { name: first }) : t("lock.title")}
            subtitle={first ? t("lock.title") : undefined}
            error={error}
            errorKey={errorKey}
            onPin={onPin}
            bio={bio}
            onBio={() => void appLock.unlockWithBiometric()}
            footer={
              <Pressable accessibilityRole="button" onPress={() => setForgot(true)} hitSlop={8} style={{ paddingVertical: 10 }}>
                <Text style={[font.body, { color: c.brand, fontWeight: "600", textAlign: "center" }]}>{t("lock.forgot")}</Text>
              </Pressable>
            }
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Asked once after signing in: lock the app with a PIN? */
export function LockOffer() {
  const { c, radius } = useTheme();
  const t = useT();
  const st = useAppLock();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={styles.offer}>
        <View style={[styles.offerIcon, { backgroundColor: c.accent, borderRadius: radius["2xl"] }]}>
          <Ionicons name="lock-closed" size={34} color={c.brand} />
        </View>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 26 }]}>
            {t("lock.offerTitle")}
          </Text>
          <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("lock.offerBody")}</Text>
        </View>
        <View style={[styles.points, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
          {(
            [
              ["keypad-outline", t("lock.offerPin")],
              ...(st.bio
                ? ([[st.bio === "face" ? "scan-outline" : "finger-print-outline", t(st.bio === "face" ? "lock.offerFace" : "lock.offerFingerprint")]] as const)
                : []),
              ["time-outline", t("lock.offerWhen")],
              ["phone-portrait-outline", t("lock.offerHere")],
            ] as const
          ).map(([icon, text]) => (
            <View key={text} style={styles.point}>
              <Ionicons name={icon} size={20} color={c.brand} />
              <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{text}</Text>
            </View>
          ))}
        </View>
        <View style={{ gap: 8, marginTop: "auto" }}>
          <Button
            label={t("lock.offerSet")}
            icon="lock-closed"
            onPress={() => {
              router.push({ pathname: "/settings/lock", params: { step: "new" } });
              void appLock.offered();
            }}
          />
          <Button label={t("lock.offerLater")} variant="ghost" onPress={() => void appLock.offered()} />
          <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("lock.offerLaterHint")}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pad: { alignItems: "center", gap: 16, alignSelf: "stretch" },
  dots: { flexDirection: "row", gap: 18, paddingVertical: 4 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  keys: { flexDirection: "row", flexWrap: "wrap", width: 3 * 72 + 2 * 24, columnGap: 24, rowGap: 12, justifyContent: "center" },
  key: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  digit: { fontSize: 30, fontWeight: "500" },
  lockPage: { flexGrow: 1, padding: 24, paddingTop: 28, gap: 22, alignItems: "center", maxWidth: 480, width: "100%", alignSelf: "center" },
  mark: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  offer: { flexGrow: 1, padding: 24, paddingTop: 48, gap: 22, maxWidth: 480, width: "100%", alignSelf: "center" },
  offerIcon: { width: 76, height: 76, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  points: { borderWidth: 1, padding: 16, gap: 14 },
  point: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
});
