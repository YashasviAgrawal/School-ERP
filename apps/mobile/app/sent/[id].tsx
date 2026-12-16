import Ionicons from "@expo/vector-icons/Ionicons";
import type { NoticeDetail, NoticeGroupStats } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, SectionLabel, TAG_COLOR, TagChip } from "../../src/components/kit";
import { BackButton, Button, Note } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { useAgo, useWhen } from "../../src/i18n/time";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

const pct = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

/** A notice this person sent: how many it reached, who has read it, class by class. */
export default function SentNotice() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { c } = useTheme();
  const t = useT();
  const n = useFetch<NoticeDetail>(`/notices/${id}`);

  // just sent: reads come in over the next minutes, so look again now and then
  const { reload } = n;
  useEffect(() => {
    if (fresh !== "1") return;
    const timer = setInterval(() => void reload(), 10_000);
    const stop = setTimeout(() => clearInterval(timer), 3 * 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
    // set up once for the screen: reload keeps loading the same notice
  }, [fresh]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={n.refreshing} onRefresh={() => void n.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      >
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        {n.error && !n.data ? (
          <View style={{ gap: 12 }}>
            <Note tone="danger">{n.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void n.reload()} />
          </View>
        ) : !n.data ? (
          <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
        ) : (
          <Detail n={n.data} fresh={fresh === "1"} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Detail({ n, fresh }: { n: NoticeDetail; fresh: boolean }) {
  const { c, radius } = useTheme();
  const t = useT();
  const ago = useAgo();
  const when = useWhen();
  const sent = n.status === "sent";
  const readPct = pct(n.counts.read, n.counts.total);

  return (
    <>
      {fresh && sent ? <Note tone="success">{t("write.sent", { n: n.counts.total })}</Note> : null}

      <View style={{ gap: 10 }}>
        <View style={styles.chips}>
          {n.urgent ? <Chip label={t("notices.urgent")} color={c.danger} icon="alert-circle" solid /> : null}
          <TagChip tag={n.tag} />
          {n.status === "scheduled" && n.sendAt ? (
            <Chip label={t("notices.scheduledFor", { when: when(n.sendAt) })} color={c.info} icon="time-outline" />
          ) : null}
          {n.status === "draft" ? <Chip label={t("notices.draft")} color={c.mutedForeground} /> : null}
          {n.status === "cancelled" ? <Chip label={t("notices.cancelled")} color={c.mutedForeground} /> : null}
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, fontSize: 24 }]}>
          {n.title}
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{[n.audienceLabel, n.sentAt ? ago(n.sentAt) : null].filter(Boolean).join(" · ")}</Text>
      </View>

      {sent ? (
        <>
          <View style={styles.stats}>
            <Stat label={t("sent.reached")} value={String(n.counts.total)} icon="people" color={c.brand} />
            <Stat label={t("sent.read")} value={`${readPct}%`} sub={`${n.counts.read}`} icon="eye" color={readPct >= 80 ? c.success : c.info} />
            {n.needsAck ? (
              <Stat
                label={t("sent.acknowledged")}
                value={String(n.counts.acknowledged)}
                sub={`${pct(n.counts.acknowledged, n.counts.total)}%`}
                icon="checkmark-done"
                color={c.success}
              />
            ) : null}
          </View>

          {n.byGroup.length > 0 ? (
            <View style={{ gap: 10 }}>
              <SectionLabel>{t("sent.byGroup")}</SectionLabel>
              <Box style={{ gap: 16 }}>
                {[...n.byGroup, ...[...n.bySection].sort((a, b) => pct(a.read, a.total) - pct(b.read, b.total))].map((g, i) => (
                  <GroupBar key={`${g.key}-${i}`} g={g} ack={n.needsAck} />
                ))}
              </Box>
            </View>
          ) : null}
        </>
      ) : (
        <Note tone="info">{t("sent.notYet")}</Note>
      )}

      <View
        style={[
          styles.body,
          { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, borderLeftColor: n.urgent ? c.danger : TAG_COLOR[n.tag] },
        ]}
      >
        <Text selectable style={[font.body, { color: c.foreground }]}>
          {n.body}
        </Text>
        {n.files.length > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name="attach" size={15} color={c.mutedForeground} />
            <Text style={[font.small, { color: c.mutedForeground }]}>{t("notices.attachments", { n: n.files.length })}</Text>
          </View>
        ) : null}
      </View>
    </>
  );
}

function Stat({ label, value, sub, icon, color }: { label: string; value: string; sub?: string; icon: "people" | "eye" | "checkmark-done"; color: string }) {
  const { c, radius } = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={{ fontSize: 24, fontWeight: "700", color: c.foreground, letterSpacing: -0.5 }}>{value}</Text>
      <Text style={[font.small, { color: c.mutedForeground }]}>{sub ? `${label} · ${sub}` : label}</Text>
    </View>
  );
}

function GroupBar({ g, ack }: { g: NoticeGroupStats; ack: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const read = pct(g.read, g.total);
  return (
    <View style={{ gap: 6 }} accessible accessibilityLabel={`${g.label}: ${t("notices.readOf", { read: g.read, total: g.total })}`}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600", flexShrink: 1 }]} numberOfLines={1}>
          {g.label}
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>
          {t("notices.readOf", { read: g.read, total: g.total })}
          {ack ? ` · ${t("notices.ackOf", { n: g.acknowledged })}` : ""}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: c.muted }]}>
        <View style={[styles.fill, { width: `${read}%`, backgroundColor: read >= 80 ? c.success : c.brand }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, gap: 20, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  stats: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, padding: 14, gap: 4, borderWidth: 1 },
  body: { padding: 16, gap: 10, borderWidth: 1, borderLeftWidth: 4 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
});
