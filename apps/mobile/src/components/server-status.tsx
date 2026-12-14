import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { font, useTheme } from "../theme";

/** A quiet line at the bottom: is the school's server reachable? */
export function ServerStatus() {
  const { c } = useTheme();
  const [state, setState] = useState<"checking" | "ok" | "down">("checking");
  useEffect(() => {
    const ctl = new AbortController();
    api.health(ctl.signal).then(
      (h) => setState(h.status === "ok" ? "ok" : "down"),
      () => !ctl.signal.aborted && setState("down"),
    );
    return () => ctl.abort();
  }, []);
  const tone = state === "ok" ? c.success : state === "down" ? c.danger : c.mutedForeground;
  const label = state === "ok" ? "Connected to the school server" : state === "down" ? "Can't reach the server right now" : "Connecting…";
  return (
    <View style={styles.row} accessibilityRole="text" accessibilityLabel={label}>
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text style={[font.small, { color: c.mutedForeground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
