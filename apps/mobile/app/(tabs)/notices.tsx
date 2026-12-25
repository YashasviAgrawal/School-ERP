import Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, MyNoticeItem, MyNoticePage, NoticeListItem, NoticePage } from "@erp/contracts";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../../src/components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Cell, Chip, Dot, Empty, Header, TAG_COLOR, TagChip } from "../../src/components/kit";
import { NoticeRow } from "../../src/components/notice-row";
import { HelpButton } from "../../src/components/tour";
import { BackButton, Button, Note, Segmented } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { useAgo, useWhen } from "../../src/i18n/time";
import { canWriteNotices, shownTabs } from "../../src/lib/home-features";
import { useSession } from "../../src/lib/session";
import { refreshUnread } from "../../src/lib/unread";
import { usePaged } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type View_ = "mine" | "sent";

/** Notices for this person (newest first, unread in bold) and, for those who write them, the ones they sent. */
export default function Notices() {
  const { me } = useSession();
  return me ? <NoticesFor me={me} /> : null;
}

function NoticesFor({ me }: { me: Me }) {
  const { c } = useTheme();
  const t = useT();
  const writer = canWriteNotices(me);
  const [view, setView] = useState<View_>("mine");
  const [unreadOnly, setUnreadOnly] = useState(false);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.head}>
        {/* under More for parents and teachers: a way back */}
        {shownTabs(me).has("notices") ? null : (
          <View style={{ flexDirection: "row" }}>
            <BackButton />
          </View>
        )}
        <OfflineBar />
        <Header
          title={t("notices.title")}
          subtitle={view === "mine" ? t("notices.subtitle") : undefined}
          right={
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <HelpButton topic="notices" />
              {writer ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("write.title")}
                  onPress={() => router.push("/notice/new")}
                  style={({ pressed }) => [styles.fab, { backgroundColor: c.brandFill, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Ionicons name="add" size={24} color={c.brandForeground} />
                </Pressable>
              ) : null}
            </View>
          }
        />
        {writer ? (
          <Segmented<View_>
            value={view}
            onChange={setView}
            options={[
              { value: "mine", label: t("notices.forMe") },
              { value: "sent", label: me.permissions["notices.send_school"] ? t("notices.sentAll") : t("notices.sent") },
            ]}
          />
        ) : null}
        {view === "mine" ? (
          <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="radiogroup">
            {([false, true] as const).map((u) => {
              const on = unreadOnly === u;
              return (
                <Pressable
                  key={String(u)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  aria-checked={on}
                  onPress={() => setUnreadOnly(u)}
                  style={[styles.filter, { backgroundColor: on ? c.brandFill : c.card, borderColor: on ? c.brandFill : c.card }]}
                >
                  <Text style={[font.small, { fontWeight: "600", color: on ? c.brandForeground : c.foreground }]}>
                    {u ? t("notices.unread") : t("notices.all")}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
      {view === "mine" ? <Mine unreadOnly={unreadOnly} /> : <Sent />}
    </SafeAreaView>
  );
}

function Mine({ unreadOnly }: { unreadOnly: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const list = usePaged<MyNoticeItem, MyNoticePage>("/my/notices", { limit: 30, unread: unreadOnly ? true : undefined });

  if (list.error && !list.items) return <Failed message={list.error} retry={list.reload} />;
  if (!list.items) return <ActivityIndicator color={c.brand} style={{ padding: 32 }} />;
  return (
    <FlatList
      data={list.items}
      keyExtractor={(n) => n.id}
      renderItem={({ item, index }) => (
        <Cell first={index === 0} last={index === list.items!.length - 1}>
          <NoticeRow n={item} first={index === 0} />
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
      ListEmptyComponent={
        unreadOnly ? (
          <Empty icon="checkmark-done-outline" title={t("notices.emptyUnread")} body={t("notices.emptyUnreadBody")} />
        ) : (
          <Empty icon="megaphone-outline" title={t("notices.empty")} body={t("notices.emptyBody")} />
        )
      }
      ListFooterComponent={list.loadingMore ? <ActivityIndicator color={c.brand} style={{ padding: 16 }} /> : undefined}
    />
  );
}

function Sent() {
  const { c } = useTheme();
  const t = useT();
  const list = usePaged<NoticeListItem, NoticePage>("/notices", { limit: 30 });

  if (list.error && !list.items) return <Failed message={list.error} retry={list.reload} />;
  if (!list.items) return <ActivityIndicator color={c.brand} style={{ padding: 32 }} />;
  return (
    <FlatList
      data={list.items}
      keyExtractor={(n) => n.id}
      renderItem={({ item, index }) => (
        <Cell first={index === 0} last={index === list.items!.length - 1}>
          <SentRow n={item} first={index === 0} />
        </Cell>
      )}
      contentContainerStyle={styles.list}
      style={{ flex: 1 }}
      onEndReached={() => void list.loadMore()}
      onEndReachedThreshold={0.4}
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={() => void list.refresh()} tintColor={c.brand} colors={[c.brand]} />}
      ListEmptyComponent={
        <Empty
          icon="paper-plane-outline"
          title={t("notices.emptySent")}
          body={t("notices.emptySentBody")}
          action={
            <View style={{ alignSelf: "stretch", marginTop: 8 }}>
              <Button label={t("write.title")} icon="create-outline" onPress={() => router.push("/notice/new")} />
            </View>
          }
        />
      }
      ListFooterComponent={list.loadingMore ? <ActivityIndicator color={c.brand} style={{ padding: 16 }} /> : undefined}
    />
  );
}

/** A notice this person sent: how many have read it, or when it goes out. */
function SentRow({ n, first }: { n: NoticeListItem; first: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const ago = useAgo();
  const when = useWhen();
  const read = n.counts.total ? Math.round((n.counts.read / n.counts.total) * 100) : 0;
  const status =
    n.status === "scheduled" && n.sendAt
      ? t("notices.scheduledFor", { when: when(n.sendAt) })
      : n.status === "draft"
        ? t("notices.draft")
        : n.status === "cancelled"
          ? t("notices.cancelled")
          : null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/sent/[id]", params: { id: n.id } })}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.bar, { backgroundColor: n.urgent ? c.danger : TAG_COLOR[n.tag] }]} />
      <View style={{ flex: 1, gap: 6 }}>
        <View style={styles.chips}>
          {n.urgent ? <Chip label={t("notices.urgent")} color={c.danger} icon="alert-circle" solid /> : null}
          <TagChip tag={n.tag} />
          {status ? (
            <Chip label={status} color={n.status === "scheduled" ? c.info : c.mutedForeground} icon={n.status === "scheduled" ? "time-outline" : undefined} />
          ) : null}
          {n.sentAt ? <Text style={[font.small, { color: c.mutedForeground, marginLeft: "auto" }]}>{ago(n.sentAt)}</Text> : null}
        </View>
        <Text numberOfLines={2} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {n.title}
        </Text>
        <Text numberOfLines={1} style={[font.small, { color: c.mutedForeground }]}>
          {n.audienceLabel}
        </Text>
        {n.status === "sent" ? (
          <View style={{ gap: 6 }}>
            <View style={[styles.track, { backgroundColor: c.muted }]}>
              <View style={[styles.fill, { width: `${read}%`, backgroundColor: read >= 80 ? c.success : c.brand }]} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>
                {t("notices.readOf", { read: n.counts.read, total: n.counts.total })}
              </Text>
              {n.needsAck ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Dot color={c.success} />
                  <Text style={[font.small, { color: c.mutedForeground }]}>{t("notices.ackOf", { n: n.counts.acknowledged })}</Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function Failed({ message, retry }: { message: string; retry: () => void }) {
  const t = useT();
  return (
    <View style={{ padding: 20, gap: 12 }}>
      <Note tone="danger">{message}</Note>
      <Button label={t("common.tryAgain")} variant="secondary" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12, gap: 14, maxWidth: 560, width: "100%", alignSelf: "center" },
  fab: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  filter: { paddingHorizontal: 14, minHeight: 36, justifyContent: "center", borderRadius: 999, borderWidth: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 28, maxWidth: 560, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  bar: { width: 4, borderRadius: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
});
