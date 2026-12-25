import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { useConnection } from "../lib/connection";
import { useOutbox } from "../lib/offline";
import { isFamily, worksOffline } from "../lib/offline-core";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";

/**
 * A slim bar at the top of a screen: no internet (and, for teachers, that
 * their saves are kept; for families, that they see what was saved), or saves
 * still waiting to go. Nothing when online
 * with nothing waiting.
 */
export function OfflineBar() {
  const t = useT();
  const { c, radius } = useTheme();
  const { me, state } = useSession();
  const { online } = useConnection();
  const { waiting, sending } = useOutbox();
  const off = !online || (state.status === "signed_in" && state.offline === true);
  if (!off && waiting.length === 0) return null;
  const count = waiting.length === 1 ? t("off.waitingOne") : t("off.waitingMany", { n: waiting.length });
  return (
    <View
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      style={[styles.bar, { backgroundColor: off ? c.warning + "1f" : c.accent, borderColor: off ? c.warning + "55" : c.border, borderRadius: radius.lg }]}
    >
      {sending ? (
        <ActivityIndicator size="small" color={c.brand} />
      ) : (
        <Ionicons name={off ? "cloud-offline" : "cloud-upload-outline"} size={18} color={off ? c.warning : c.brand} />
      )}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[font.small, { color: c.foreground, fontWeight: "700" }]}>
          {off ? t("off.title") : sending ? t("off.sending") : count}
          {off && waiting.length > 0 ? ` · ${count}` : ""}
        </Text>
        {off ? (
          <Text style={[font.small, { color: c.mutedForeground, fontSize: 12 }]}>
            {me && worksOffline(me) ? t("off.barStaff") : me && isFamily(me) ? t("off.barFamily") : t("off.barOther")}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1 },
});
