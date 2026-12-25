import Ionicons from "@expo/vector-icons/Ionicons";
import { NOTIFY_CATEGORIES, type NotificationPage, type NotificationView } from "@erp/contracts";
import { router } from "expo-router";
import type { ComponentProps } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../../src/components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Cell, Dot, Empty, Header, TextButton } from "../../src/components/kit";
import { HelpButton } from "../../src/components/tour";
import { BackButton, Button, Note } from "../../src/components/ui";
import { useT, type Key } from "../../src/i18n";
import { useAgo } from "../../src/i18n/time";
import { api } from "../../src/lib/api";
import { linkFor } from "../../src/lib/calendar";
import { shownTabs } from "../../src/lib/home-features";
import { useSession } from "../../src/lib/session";
import { refreshUnread } from "../../src/lib/unread";
import { usePaged } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

const CATEGORY_ICON: Record<string, IconName> = {
  notice: "megaphone",
  homework: "book",
  attendance: "calendar",
  fees: "wallet",
  exams: "ribbon",
  requests: "chatbox-ellipses",
};

// every category the school sends, named in the app's language (a test checks each has its words)
const KNOWN = new Set(Object.keys(NOTIFY_CATEGORIES));

/** Everything the school has sent this person, newest first. Tapping one marks it read and opens what it's about. */
export default function Inbox() {
  const { c } = useTheme();
  const { me } = useSession();
  const t = useT();
  const list = usePaged<NotificationView, NotificationPage>("/notifications", { limit: 30 });
  const unread = list.data?.unread ?? 0;

  async function markAll() {
    const at = new Date().toISOString();
    list.update(
      (n) => (n.readAt ? n : { ...n, readAt: at }),
      (p) => ({ ...p, unread: 0 }),
    );
    await api.post("/notifications/read-all").catch(() => undefined);
    void refreshUnread();
  }

  function open(n: NotificationView) {
    if (!n.readAt) {
      const at = new Date().toISOString();
      list.update(
        (x) => (x.id === n.id ? { ...x, readAt: at } : x),
        (p) => ({ ...p, unread: Math.max(0, p.unread - 1) }),
      );
      void api
        .post(`/notifications/${n.id}/read`)
        .catch(() => undefined)
        .then(() => refreshUnread());
    }
    const to = linkFor(n.data);
    if (to) router.push(to);
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.head}>
        {/* behind the bell on Home and under More for most people: a way back */}
        {me && shownTabs(me).has("inbox") ? null : (
          <View style={{ flexDirection: "row" }}>
            <BackButton />
          </View>
        )}
        <OfflineBar />
        <Header
          title={t("inbox.title")}
          subtitle={t("inbox.subtitle")}
          right={
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <HelpButton topic="inbox" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("inbox.settings")}
                onPress={() => router.push("/settings/notifications")}
                style={({ pressed }) => [styles.gear, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
              >
                <Ionicons name="options-outline" size={20} color={c.foreground} />
              </Pressable>
            </View>
          }
        />
        {unread > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={[font.small, { color: c.mutedForeground, fontWeight: "600" }]}>{t("home.unreadCount", { n: unread })}</Text>
            <TextButton label={t("inbox.markAll")} icon="checkmark-done" onPress={() => void markAll()} />
          </View>
        ) : null}
      </View>

      {list.error && !list.items ? (
        <View style={{ padding: 20, gap: 12 }}>
          <Note tone="danger">{list.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={list.reload} />
        </View>
      ) : !list.items ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <FlatList
          data={list.items}
          keyExtractor={(n) => n.id}
          renderItem={({ item, index }) => (
            <Cell first={index === 0} last={index === list.items!.length - 1}>
              <Row n={item} first={index === 0} onPress={() => open(item)} />
            </Cell>
          )}
          contentContainerStyle={styles.list}
          style={{ flex: 1 }}
          onEndReached={() => void list.loadMore()}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={list.refreshing}
              onRefresh={() => {
                void list.refresh();
                void refreshUnread();
              }}
              tintColor={c.brand}
              colors={[c.brand]}
            />
          }
          ListEmptyComponent={<Empty icon="notifications-outline" title={t("inbox.empty")} body={t("inbox.emptyBody")} />}
          ListFooterComponent={list.loadingMore ? <ActivityIndicator color={c.brand} style={{ padding: 16 }} /> : undefined}
        />
      )}
    </SafeAreaView>
  );
}

function Row({ n, first, onPress }: { n: NotificationView; first: boolean; onPress: () => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  const ago = useAgo();
  const unread = !n.readAt;
  const tint = n.urgent ? c.danger : c.brand;
  const category = KNOWN.has(n.category) ? t(`category.${n.category}` as Key) : n.category;
  // the push title starts "Urgent: "; here the line above already says so
  const title = n.urgent ? n.title.replace(/^Urgent:\s*/, "") : n.title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${n.urgent ? t("notices.urgent") + ". " : ""}${n.title}. ${ago(n.createdAt)}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
        unread && { backgroundColor: c.accent + "66" },
        { opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: tint + "1f", borderRadius: radius.lg }]}>
        <Ionicons name={n.urgent ? "alert-circle" : (CATEGORY_ICON[n.category] ?? "notifications")} size={20} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={[font.small, { color: n.urgent ? c.danger : c.mutedForeground, fontWeight: "600", flex: 1 }]} numberOfLines={1}>
            {n.urgent ? `${t("notices.urgent")} · ${category}` : category}
          </Text>
          <Text style={[font.small, { color: c.mutedForeground }]}>{ago(n.createdAt)}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {unread ? <Dot color={c.brand} /> : null}
          <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: unread ? "700" : "500", flex: 1 }]}>
            {title}
          </Text>
        </View>
        {n.body ? (
          <Text numberOfLines={2} style={[font.small, { color: c.mutedForeground }]}>
            {n.body}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12, gap: 12, maxWidth: 560, width: "100%", alignSelf: "center" },
  gear: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: 20, paddingBottom: 28, maxWidth: 560, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  icon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
