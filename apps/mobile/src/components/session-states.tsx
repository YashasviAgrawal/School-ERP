import Ionicons from "@expo/vector-icons/Ionicons";
import * as React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { brand } from "../lib/brand";
import { reportError } from "../lib/error-reports";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";
import { Button } from "./ui";

/** While the saved session is checked on launch. */
export function Splash() {
  const { c, radius } = useTheme();
  const t = useT();
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background }]} accessibilityLabel={t("state.opening", { app: brand.appName })}>
      <View style={[styles.mark, { backgroundColor: c.brandFill, borderRadius: radius["2xl"] }]}>
        <Ionicons name="school" size={34} color={c.brandForeground} />
      </View>
      <ActivityIndicator color={c.brand} />
    </SafeAreaView>
  );
}

/** A saved session that couldn't be checked: say so plainly and offer to try again. */
export function Offline() {
  const { c, radius } = useTheme();
  const t = useT();
  const { retry, signOut } = useSession();
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background, padding: 24 }]}>
      <View style={{ gap: 14, maxWidth: 360, width: "100%", alignItems: "center" }}>
        <View style={[styles.mark, { backgroundColor: c.warningSoft, borderRadius: radius["2xl"] }]}>
          <Ionicons name="cloud-offline-outline" size={32} color={c.warning} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 24 }]}>
          {t("state.offlineTitle")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("state.offlineBody")}</Text>
        <View style={{ alignSelf: "stretch", gap: 8, marginTop: 8 }}>
          <Button label={t("common.tryAgain")} icon="refresh" onPress={() => void retry()} />
          <Button label={t("common.signOut")} variant="ghost" onPress={() => void signOut()} />
        </View>
      </View>
    </SafeAreaView>
  );
}

/** A screen that broke while drawing: calm words, a way to try again, and a report. */
export function ScreenCrashed({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const { c, radius } = useTheme();
  const t = useT();
  React.useEffect(() => {
    reportError(error, "screen");
  }, [error]);
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background, padding: 24 }]}>
      <View style={{ gap: 14, maxWidth: 360, width: "100%", alignItems: "center" }}>
        <View style={[styles.mark, { backgroundColor: c.warningSoft, borderRadius: radius["2xl"] }]}>
          <Ionicons name="warning-outline" size={32} color={c.warning} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 24 }]}>
          {t("state.crashTitle")}
        </Text>
        <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>{t("state.crashBody")}</Text>
        <View style={{ alignSelf: "stretch", marginTop: 8 }}>
          <Button label={t("common.tryAgain")} icon="refresh" onPress={() => void retry()} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 24 },
  mark: { width: 72, height: 72, alignItems: "center", justifyContent: "center" },
});
