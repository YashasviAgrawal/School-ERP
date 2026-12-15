import Ionicons from "@expo/vector-icons/Ionicons";
import type { MembershipOption } from "@erp/contracts";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { api, errorMessage } from "../lib/api";
import { useSession } from "../lib/session";
import { font, useTheme } from "../theme";
import { Avatar, Note, RolePill } from "./ui";

/** The person's other schools and roles, in a sheet. Switching starts a new session there. */
export function SwitchSchool({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable accessibilityLabel={t("common.close")} style={styles.scrim} onPress={onClose} />
      <SafeAreaView
        edges={["bottom"]}
        style={[styles.sheet, { backgroundColor: c.background, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"] }]}
      >
        <View style={[styles.grabber, { backgroundColor: c.border }]} />
        <Text accessibilityRole="header" style={[font.heading, { color: c.foreground, fontSize: 20 }]}>
          {t("home.switchSchool")}
        </Text>
        {open ? <Choices onDone={onClose} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

function Choices({ onDone }: { onDone: () => void }) {
  const { c, radius } = useTheme();
  const { switchTo } = useSession();
  const [list, setList] = useState<MembershipOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // the sheet mounts this list fresh each time it opens
  useEffect(() => {
    let stale = false;
    api.get<MembershipOption[]>("/auth/memberships", { query: { surface: "app" } }).then(
      (l) => !stale && setList(l),
      (e: unknown) => !stale && setError(errorMessage(e)),
    );
    return () => {
      stale = true;
    };
  }, []);

  async function pick(m: MembershipOption) {
    if (m.current) return onDone();
    setBusy(m.membershipId);
    setError(null);
    try {
      await switchTo(m.membershipId);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (error && !list) return <Note tone="danger">{error}</Note>;
  if (!list) return <ActivityIndicator color={c.brand} style={{ padding: 24 }} />;
  return (
    <View style={{ gap: 10 }}>
      {error ? <Note tone="danger">{error}</Note> : null}
      {list.map((m) => (
        <Pressable
          key={m.membershipId}
          disabled={busy !== null}
          onPress={() => void pick(m)}
          accessibilityRole="button"
          accessibilityState={{ selected: m.current }}
          accessibilityLabel={`${m.school.name}, ${m.role.name}`}
          style={({ pressed }) => [
            styles.choice,
            {
              backgroundColor: c.card,
              borderColor: m.current ? c.brand : c.border,
              borderWidth: m.current ? 2 : 1,
              borderRadius: radius.xl,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Avatar name={m.school.name} color={m.school.color ?? c.brand} size={40} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{m.school.name}</Text>
            <RolePill name={m.role.name} color={m.role.color} />
          </View>
          {busy === m.membershipId ? (
            <ActivityIndicator color={c.brand} />
          ) : m.current ? (
            <Ionicons name="checkmark-circle" size={22} color={c.brand} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
          )}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { padding: 20, gap: 16, maxWidth: 560, width: "100%", alignSelf: "center" },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
});
