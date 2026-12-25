import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useT } from "../i18n";
import { useConnection } from "../lib/connection";
import { dayTitle, timeLabel } from "../lib/format";
import { outbox, owner, sendNow, useOutbox } from "../lib/offline";
import { copyAge, type OutboxItem } from "../lib/offline-core";
import { font, useTheme } from "../theme";
import { Box, SectionLabel, TextButton } from "./kit";
import { Button, Note } from "./ui";

/** "No internet. This is the copy saved on this phone 2 h ago." */
export function CopyNote({ savedAt, blank }: { savedAt: string; blank?: boolean }) {
  const t = useT();
  const a = copyAge(savedAt, new Date());
  const age = t(`off.age.${a.unit}`, { n: a.n });
  return <Note tone="info">{t(blank ? "off.copyBlank" : "off.copy", { age })}</Note>;
}

/** A save for this screen still on the phone: waiting, or refused with the school's reason and what to do. */
export function SaveOnPhone({ item, onDiscarded }: { item: OutboxItem; onDiscarded: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState<"retry" | "drop" | null>(null);
  if (item.status === "waiting") return <Note tone="warning">{t("off.waiting", { time: timeLabel(item.savedAt, locale) })}</Note>;
  return (
    <View style={{ gap: 8 }}>
      <Note tone="danger">{t("off.refused", { reason: item.error ?? "" })}</Note>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            label={t("common.tryAgain")}
            icon="refresh"
            variant="secondary"
            busy={busy === "retry"}
            onPress={async () => {
              setBusy("retry");
              await outbox.retry(item.owner, item.path);
              await sendNow();
              setBusy(null);
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label={t("off.discard")}
            icon="trash-outline"
            variant="ghost"
            busy={busy === "drop"}
            onPress={async () => {
              setBusy("drop");
              await outbox.drop(item.owner, item.path);
              setBusy(null);
              onDiscarded();
            }}
          />
        </View>
      </View>
    </View>
  );
}

/** Where a waiting save opens: its register, period or mark sheet. */
function hrefOf(item: OutboxItem) {
  const reg = /^\/attendance\/sections\/([^/]+)\/(\d{4}-\d{2}-\d{2})$/.exec(item.path);
  if (reg) return `/register/${reg[1]}`;
  const roll = /^\/attendance\/sections\/([^/]+)\/(\d{4}-\d{2}-\d{2})\/periods\/(\d+)$/.exec(item.path);
  if (roll) return `/roll?sectionId=${roll[1]}&periodNo=${roll[3]}`;
  const sheet = /^\/marks\/sheets\/([^/]+)$/.exec(item.path);
  return sheet ? `/marks/${sheet[1]}` : null;
}

/** Home, for whoever has saves on the phone: each one, and Send now. */
export function OutboxCard() {
  const t = useT();
  const locale = useLocale();
  const { c } = useTheme();
  const { online } = useConnection();
  const { items, waiting, sending } = useOutbox();
  const [busy, setBusy] = useState(false);
  if (items.length === 0 || !owner()) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{t("off.cardTitle")}</SectionLabel>
      <Box padded={false}>
        {items.map((i, n) => {
          const href = hrefOf(i);
          const failed = i.status === "failed";
          return (
            <Pressable
              key={i.path}
              accessibilityRole="button"
              accessibilityLabel={`${t(`off.kind.${i.kind}`)}: ${i.title}. ${failed ? t("off.refused", { reason: i.error ?? "" }) : t("off.waiting", { time: timeLabel(i.savedAt, locale) })}`}
              disabled={!href}
              onPress={() => href && router.push(href as never)}
              style={({ pressed }) => [
                styles.row,
                n > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Ionicons name={failed ? "alert-circle" : "time-outline"} size={20} color={failed ? c.danger : c.warning} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]} numberOfLines={1}>
                  {t(`off.kind.${i.kind}`)} · {i.title}
                </Text>
                <Text style={[font.small, { color: failed ? c.danger : c.mutedForeground }]} numberOfLines={2}>
                  {failed
                    ? t("off.refused", { reason: i.error ?? "" })
                    : `${i.date ? `${dayTitle(i.date, locale)} · ` : ""}${t("off.savedPhone")} ${timeLabel(i.savedAt, locale)}`}
                </Text>
              </View>
              {href ? <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} /> : null}
            </Pressable>
          );
        })}
      </Box>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={[font.small, { color: c.mutedForeground, flex: 1 }]}>
          {waiting.length === 0 ? t("off.cardRefused") : online ? t("off.cardOnline") : t("off.cardOffline")}
        </Text>
        {waiting.length === 0 ? null : sending || busy ? (
          <ActivityIndicator size="small" color={c.brand} />
        ) : (
          <TextButton
            label={t("off.sendNow")}
            icon="cloud-upload-outline"
            onPress={async () => {
              setBusy(true);
              await sendNow().catch(() => undefined);
              setBusy(false);
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
});
