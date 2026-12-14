import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ServerStatus } from "../src/components/server-status";
import { Offline, Splash } from "../src/components/session-states";
import { Note } from "../src/components/ui";
import { brand } from "../src/lib/brand";
import { ROLES } from "../src/lib/roles";
import { useSession } from "../src/lib/session";
import { font, useTheme } from "../src/theme";

/** First screen: who are you? One big, clear choice per role. Signed-in people go straight home. */
export default function Welcome() {
  const { c, radius } = useTheme();
  const { state } = useSession();
  if (state.status === "loading") return <Splash />;
  if (state.status === "offline") return <Offline />;
  if (state.status === "signed_in") return <Redirect href="/home" />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.hero}>
          <View style={[styles.mark, { backgroundColor: c.brand, borderRadius: radius["2xl"] }]}>
            <Ionicons name="school" size={34} color={c.brandForeground} />
          </View>
          <Text style={[font.title, { color: c.foreground, textAlign: "center" }]}>{brand.appName}</Text>
          <Text style={[font.body, { color: c.mutedForeground, textAlign: "center", maxWidth: 300 }]}>School, in your pocket. Choose how you use the app.</Text>
        </View>

        {state.reason === "expired" ? <Note tone="info">You were signed out. Please sign in again.</Note> : null}

        <View style={{ gap: 12 }}>
          {ROLES.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => router.push({ pathname: "/sign-in/[role]", params: { role: r.key } })}
              accessibilityRole="button"
              accessibilityLabel={`${r.title}: ${r.blurb}`}
              style={({ pressed }) => [
                styles.card,
                { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, transform: [{ scale: pressed ? 0.98 : 1 }] },
              ]}
            >
              <View style={[styles.icon, { backgroundColor: c.accent, borderRadius: radius.lg }]}>
                <Ionicons name={r.icon} size={22} color={c.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.heading, { color: c.foreground }]}>{r.title}</Text>
                <Text style={[font.small, { color: c.mutedForeground }]}>{r.blurb}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
            </Pressable>
          ))}
        </View>

        <View style={{ marginTop: "auto", paddingTop: 28 }}>
          <ServerStatus />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, paddingTop: 36, gap: 28, maxWidth: 520, width: "100%", alignSelf: "center" },
  hero: { alignItems: "center", gap: 10 },
  mark: { width: 72, height: 72, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  card: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderWidth: 1, minHeight: 76 },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
