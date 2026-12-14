import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ROLES } from "../../src/lib/roles";
import { font, useTheme } from "../../src/theme";

/** Each role's sign-in. The forms arrive in Module 3; this says how each person will sign in. */
export default function SignIn() {
  const { role } = useLocalSearchParams<{ role: string }>();
  const { c, radius } = useTheme();
  const r = ROLES.find((x) => x.key === role) ?? ROLES[0];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.page}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          style={[styles.back, { backgroundColor: c.card, borderColor: c.border }]}
        >
          <Ionicons name="chevron-back" size={20} color={c.foreground} />
        </Pressable>

        <View style={{ gap: 12, marginTop: 28 }}>
          <View style={[styles.icon, { backgroundColor: c.brand, borderRadius: radius.xl }]}>
            <Ionicons name={r.icon} size={26} color={c.brandForeground} />
          </View>
          <Text style={[font.tiny, { color: c.brand }]}>Sign in as</Text>
          <Text style={[font.title, { color: c.foreground }]}>{r.title}</Text>
          <Text style={[font.body, { color: c.mutedForeground }]}>{r.method}</Text>
        </View>

        <View style={[styles.note, { backgroundColor: c.infoSoft, borderRadius: radius.lg }]}>
          <Ionicons name="time-outline" size={18} color={c.info} />
          <Text style={[font.small, { color: c.foreground, flex: 1 }]}>Sign-in is being built (Module 3). This screen will hold the form.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 20, gap: 24, maxWidth: 520, width: "100%", alignSelf: "center" },
  back: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  icon: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  note: { flexDirection: "row", gap: 10, padding: 14, alignItems: "center" },
});
