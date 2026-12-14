import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { brand } from "../lib/brand";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";
import { Button } from "./ui";

/** While the saved session is checked on launch. */
export function Splash() {
  const { c, radius } = useTheme();
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background }]} accessibilityLabel={`Opening ${brand.appName}`}>
      <View style={[styles.mark, { backgroundColor: c.brand, borderRadius: radius["2xl"] }]}>
        <Ionicons name="school" size={34} color={c.brandForeground} />
      </View>
      <ActivityIndicator color={c.brand} />
    </SafeAreaView>
  );
}

/** A saved session that couldn't be checked: say so plainly and offer to try again. */
export function Offline() {
  const { c, radius } = useTheme();
  const { retry, signOut } = useSession();
  return (
    <SafeAreaView style={[styles.center, { backgroundColor: c.background, padding: 24 }]}>
      <View style={{ gap: 14, maxWidth: 360, width: "100%", alignItems: "center" }}>
        <View style={[styles.mark, { backgroundColor: c.warningSoft, borderRadius: radius["2xl"] }]}>
          <Ionicons name="cloud-offline-outline" size={32} color={c.warning} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, textAlign: "center", fontSize: 24 }]}>
          Can&apos;t reach the school
        </Text>
        <Text style={[font.body, { color: c.mutedForeground, textAlign: "center" }]}>
          Check that the phone is online, then try again. You&apos;re still signed in.
        </Text>
        <View style={{ alignSelf: "stretch", gap: 8, marginTop: 8 }}>
          <Button label="Try again" icon="refresh" onPress={() => void retry()} />
          <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 24 },
  mark: { width: 72, height: 72, alignItems: "center", justifyContent: "center" },
});
