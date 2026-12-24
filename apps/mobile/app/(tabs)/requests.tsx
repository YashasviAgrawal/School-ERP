import Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, MyRequests, RequestList } from "@erp/contracts";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { OfflineBar } from "../../src/components/offline-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Empty, SectionLabel } from "../../src/components/kit";
import { RequestRow } from "../../src/components/request-row";
import { HelpButton } from "../../src/components/tour";
import { Avatar, Button, Note, Segmented } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { pickChild, useChildren } from "../../src/lib/children";
import { firstName } from "../../src/lib/format";
import { homeKind } from "../../src/lib/home-features";
import { splitRequests } from "../../src/lib/requests";
import { useSession } from "../../src/lib/session";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

/**
 * Requests: a parent's leave applications, meetings, questions, certificates
 * and corrections for the child picked, with where each stands; a teacher's
 * (or the office's) requests to answer, oldest first.
 */
export default function RequestsTab() {
  const { me } = useSession();
  if (!me) return null;
  return homeKind(me) === "parent" ? <ParentRequests me={me} /> : <StaffRequests me={me} />;
}

function Page({
  title,
  hint,
  children,
  refreshing,
  onRefresh,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { c } = useTheme();
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.brand} colors={[c.brand]} />}
      >
        <OfflineBar />
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ gap: 4, flex: 1 }}>
            <Text accessibilityRole="header" style={[font.title, { color: c.foreground }]}>
              {title}
            </Text>
            <Text style={[font.body, { color: c.mutedForeground }]}>{hint}</Text>
          </View>
          <HelpButton topic="requests" />
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------ parent */

function ParentRequests({ me }: { me: Me }) {
  const t = useT();
  const { c } = useTheme();
  const kids = useChildren(me.membershipId);
  const child = kids.picked;
  // a child who has left: nothing to ask the school through the app
  const q = useFetch<MyRequests>(child && !child.left ? "/my/requests" : null, child ? { studentId: child.id } : undefined);
  const d = q.data && child && q.data.student.id === child.id ? q.data : null;
  const { open, closed } = splitRequests(d?.items ?? []);
  const name = child ? firstName(child.name) : "";
  const canAsk = !!d && d.kinds.length > 0 && !!d.student.section;

  return (
    <Page title={t("req.title")} hint={t("req.parentHint", { name })} refreshing={q.refreshing} onRefresh={() => void q.refresh()}>
      {kids.list && kids.list.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {kids.list.map((k) => {
            const on = k.id === child?.id;
            return (
              <Pressable
                key={k.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                onPress={() => pickChild(k.id)}
                style={[styles.kid, { borderColor: on ? c.brand : c.border, backgroundColor: on ? c.accent : c.card }]}
              >
                <Avatar name={k.name} color={on ? c.brand : c.mutedForeground} size={26} />
                <Text style={[font.small, { color: on ? c.brand : c.foreground, fontWeight: "600" }]}>{firstName(k.name)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {child?.left ? (
        <Note tone="info">{t("left.requests", { name })}</Note>
      ) : q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <>
          {canAsk ? (
            <Button label={t("req.new")} icon="add" onPress={() => router.push({ pathname: "/request-new", params: { studentId: d.student.id } })} />
          ) : !d.student.section ? (
            <Note tone="info">{t("req.form.noClass", { name })}</Note>
          ) : null}
          {d.items.length === 0 ? (
            <Box>
              <Empty icon="chatbox-ellipses-outline" title={t("req.none")} body={t("req.noneBody", { name })} />
            </Box>
          ) : null}
          <List label={t("req.open")} items={open} staff={false} />
          <List label={t("req.earlier")} items={closed} staff={false} />
        </>
      )}
    </Page>
  );
}

function List({ label, items, staff }: { label: string; items: MyRequests["items"]; staff: boolean }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{`${label} · ${items.length}`}</SectionLabel>
      <Box padded={false}>
        {items.map((r, i) => (
          <RequestRow key={r.id} r={r} staff={staff} first={i === 0} onPress={() => router.push({ pathname: "/request/[id]", params: { id: r.id } })} />
        ))}
      </Box>
    </View>
  );
}

/* ------------------------------------------------------------------- staff */

function StaffRequests({ me }: { me: Me }) {
  const t = useT();
  const { c } = useTheme();
  const [which, setWhich] = useState<"open" | "closed">("open");
  const q = useFetch<RequestList>("/requests", { status: which, limit: 50 });
  const everyone = me.permissions["requests.handle"] === "all";
  const d = q.data;

  return (
    <Page title={t("req.title")} hint={t(everyone ? "req.officeHint" : "req.staffHint")} refreshing={q.refreshing} onRefresh={() => void q.refresh()}>
      <Segmented
        value={which}
        onChange={setWhich}
        options={[
          { value: "open", label: d && which === "open" ? `${t("req.waiting")} · ${d.counts.open}` : t("req.waiting") },
          { value: "closed", label: t("req.closed") },
        ]}
      />
      {q.error && !d ? (
        <View style={{ gap: 12 }}>
          <Note tone="danger">{q.error}</Note>
          <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
        </View>
      ) : !d ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : d.items.length === 0 ? (
        <Box>
          <Empty
            icon={which === "open" ? "checkmark-done-outline" : "archive-outline"}
            title={t(which === "open" ? "req.allDone" : "req.noneClosed")}
            body={which === "open" ? t("req.allDoneBody") : undefined}
          />
        </Box>
      ) : (
        <Box padded={false}>
          {d.items.map((r, i) => (
            <RequestRow key={r.id} r={r} staff first={i === 0} onPress={() => router.push({ pathname: "/request/[id]", params: { id: r.id } })} />
          ))}
        </Box>
      )}
      {d && d.counts.overdue > 0 && which === "open" ? (
        <View style={styles.late}>
          <Ionicons name="alarm-outline" size={15} color={c.danger} />
          <Text style={[font.small, { color: c.danger }]}>{t("today.requestsOverdue", { n: d.counts.overdue })}</Text>
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 20, gap: 18, maxWidth: 560, width: "100%", alignSelf: "center", paddingBottom: 32 },
  kid: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4, paddingRight: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  late: { flexDirection: "row", alignItems: "center", gap: 6 },
});
