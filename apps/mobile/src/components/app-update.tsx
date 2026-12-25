import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { APP_VERSION } from "../lib/app-info";
import { showsBanner } from "../lib/app-update-core";
import { appUpdate, useAppUpdate } from "../lib/app-update";
import { brand } from "../lib/brand";
import { font, useTheme } from "../theme";
import { Button } from "./ui";

/** Open the store page, or on the web reload the page (the newest app comes with it). */
async function update(storeUrl: string | null) {
  if (Platform.OS === "web") {
    globalThis.location?.reload();
    return;
  }
  const url = storeUrl ?? (Platform.OS === "android" ? `market://details?id=${brand.androidPackage}` : null);
  if (url) await Linking.openURL(url).catch(() => undefined);
}

/**
 * In front of everything when this version no longer works with the school's
 * server: nothing underneath can be used until the app is updated.
 */
export function UpdateRequired() {
  const t = useT();
  const { c, radius } = useTheme();
  const { config } = useAppUpdate();
  const [checking, setChecking] = useState(false);
  const web = Platform.OS === "web";
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background, padding: 24 }]}>
      <View style={{ gap: 14, maxWidth: 380, width: "100%", alignItems: "center" }}>
        <View style={[styles.mark, { backgroundColor: c.accent, borderRadius: radius["2xl"] }]}>
          <Ionicons name="arrow-up-circle-outline" size={36} color={c.brand} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 24 }]}>
          {t("update.title")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t(web ? "update.bodyWeb" : "update.body", { app: brand.appName })}</Text>
        {config?.note ? (
          <View style={[styles.note, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.lg }]}>
            <Text style={[font.small, { color: c.foreground }]}>{config.note}</Text>
          </View>
        ) : null}
        <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>
          {t("update.versions", { have: APP_VERSION, need: config?.minSupportedVersion ?? config?.latestVersion ?? "" })}
        </Text>
        <View style={{ alignSelf: "stretch", gap: 8, marginTop: 8 }}>
          <Button
            label={t(web ? "update.reload" : "update.now")}
            icon={web ? "refresh" : "download-outline"}
            onPress={() => void update(config?.storeUrl ?? null)}
          />
          <Button
            label={t("update.checkAgain")}
            variant="ghost"
            busy={checking}
            onPress={() => {
              setChecking(true);
              void appUpdate.check().finally(() => setChecking(false));
            }}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

/** On Home: a newer version is out; the person may update now or close it until the next one. */
export function UpdateBanner() {
  const t = useT();
  const { c, radius } = useTheme();
  const state = useAppUpdate();
  if (!showsBanner(state)) return null;
  const web = Platform.OS === "web";
  return (
    <View accessibilityRole="summary" style={[styles.banner, { backgroundColor: c.accent, borderColor: c.border, borderRadius: radius.xl }]}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
        <Ionicons name="sparkles-outline" size={20} color={c.brand} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[font.small, { color: c.foreground, fontWeight: "700" }]}>{t("update.bannerTitle")}</Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{state.config?.note || t(web ? "update.bannerBodyWeb" : "update.bannerBody")}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("update.notNow")} hitSlop={12} onPress={() => void appUpdate.dismiss()}>
          <Ionicons name="close" size={20} color={c.mutedForeground} />
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            label={t(web ? "update.reload" : "update.now")}
            icon={web ? "refresh" : "download-outline"}
            onPress={() => void update(state.config?.storeUrl ?? null)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t("update.notNow")} variant="secondary" onPress={() => void appUpdate.dismiss()} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  mark: { width: 76, height: 76, alignItems: "center", justifyContent: "center" },
  note: { alignSelf: "stretch", borderWidth: 1, padding: 12 },
  banner: { borderWidth: 1, padding: 14, gap: 12 },
});
