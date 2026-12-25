import Ionicons from "@expo/vector-icons/Ionicons";
import type { NotifyCategory, NotifyPrefsView } from "@erp/contracts";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { Box, Header, Toggle } from "../../src/components/kit";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useT, type Key } from "../../src/i18n";
import { api, errorMessage } from "../../src/lib/api";
import { font, useTheme } from "../../src/theme";

/**
 * What buzzes this person's phone. Everything still lands in Alerts; a muted
 * category just doesn't push. Urgent notices always come through. Each switch
 * saves at once.
 */
export default function NotificationSettings() {
  const { c } = useTheme();
  const t = useT();
  const [prefs, setPrefs] = useState<NotifyPrefsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [tries, setTries] = useState(0);
  // the last choice wins when switches are flipped quickly
  const seq = useRef(0);

  useEffect(() => {
    let stale = false;
    api.get<NotifyPrefsView>("/notifications/prefs").then(
      (p) => {
        if (stale) return;
        setPrefs(p);
        setError(null);
      },
      (e: unknown) => !stale && setError(errorMessage(e)),
    );
    return () => {
      stale = true;
    };
  }, [tries]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  async function toggle(key: NotifyCategory, on: boolean) {
    if (!prefs) return;
    const before = prefs;
    const muted = on ? prefs.muted.filter((m) => m !== key) : [...prefs.muted, key];
    setPrefs({ ...prefs, muted });
    setSaveError(null);
    const mine = ++seq.current;
    try {
      const p = await api.put<NotifyPrefsView>("/notifications/prefs", { muted });
      if (mine !== seq.current) return;
      setPrefs(p);
      setSaved(true);
    } catch (e) {
      if (mine !== seq.current) return;
      setPrefs(before);
      setSaveError(errorMessage(e));
    }
  }

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <BackButton />
        {saved ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={16} color={c.success} />
            <Text style={[font.small, { color: c.success, fontWeight: "600" }]}>{t("prefs.saved")}</Text>
          </View>
        ) : null}
      </View>
      <Header title={t("prefs.title")} subtitle={t("prefs.subtitle")} />

      {error && !prefs ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => setTries((x) => x + 1)} />
        </View>
      ) : !prefs ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          {saveError ? <Note tone="danger">{saveError}</Note> : null}
          <Box padded={false}>
            {prefs.categories.map((cat, i) => {
              const on = !prefs.muted.includes(cat.key);
              const label = t(`category.${cat.key}` as Key);
              return (
                <View key={cat.key} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{label}</Text>
                    <Text style={[font.small, { color: c.mutedForeground }]}>{t(`category.${cat.key}.hint` as Key)}</Text>
                  </View>
                  <Toggle label={label} value={on} onChange={(v) => void toggle(cat.key, v)} />
                </View>
              );
            })}
          </Box>

          <View style={[styles.urgent, { backgroundColor: c.dangerSoft, borderRadius: 16 }]}>
            <Ionicons name="alert-circle" size={20} color={c.danger} />
            <Text style={[font.small, { color: c.foreground, flex: 1 }]}>{t("prefs.urgent")}</Text>
          </View>

          <Note tone={prefs.devices === 0 ? "warning" : "info"}>
            {Platform.OS === "web"
              ? t("prefs.web")
              : prefs.devices === 0
                ? t("prefs.noDevices")
                : prefs.devices === 1
                  ? t("prefs.deviceOne")
                  : t("prefs.devices", { n: prefs.devices })}
          </Note>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 64 },
  urgent: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14 },
});
