import Ionicons from "@expo/vector-icons/Ionicons";
import type { MyNoticeItem } from "@erp/contracts";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { useAgo } from "../i18n/time";
import { font, useTheme } from "../theme";
import { Chip, Dot, TAG_COLOR, TagChip } from "./kit";

/** One notice in a list: bold until read, with who it's about and whether it waits for an acknowledgement. */
export function NoticeRow({ n, first }: { n: MyNoticeItem; first?: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const ago = useAgo();
  const unread = !n.readAt;
  const waiting = n.needsAck && !n.acknowledgedAt;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${n.urgent ? t("notices.urgent") + ". " : ""}${n.title}. ${ago(n.sentAt)}`}
      onPress={() => router.push({ pathname: "/notice/[id]", params: { id: n.id } })}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.bar, { backgroundColor: n.urgent ? c.danger : TAG_COLOR[n.tag] }]} />
      <View style={{ flex: 1, gap: 6 }}>
        <View style={styles.chips}>
          {n.urgent ? <Chip label={t("notices.urgent")} color={c.danger} icon="alert-circle" solid /> : null}
          <TagChip tag={n.tag} />
          {waiting ? <Chip label={t("notices.pleaseAck")} color={c.warning} icon="hand-left-outline" /> : null}
          {n.needsAck && n.acknowledgedAt ? <Chip label={t("notices.acknowledged")} color={c.success} icon="checkmark-done" /> : null}
          <Text style={[font.small, { color: c.mutedForeground, marginLeft: "auto" }]}>{ago(n.sentAt)}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {unread ? <Dot color={c.brand} /> : null}
          <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: unread ? "700" : "500", flex: 1 }]}>
            {n.title}
          </Text>
        </View>
        <Text numberOfLines={2} style={[font.small, { color: c.mutedForeground }]}>
          {n.excerpt}
        </Text>
        <View style={styles.meta}>
          {n.about ? <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("notices.for", { who: n.about })}</Text> : null}
          {n.from ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("notices.from", { who: n.from })}</Text> : null}
          {n.attachments > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Ionicons name="attach" size={14} color={c.mutedForeground} />
              <Text style={[font.small, { color: c.mutedForeground }]}>{t("notices.attachments", { n: n.attachments })}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  bar: { width: 4, borderRadius: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 2 },
});
