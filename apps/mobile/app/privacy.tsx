import Ionicons from "@expo/vector-icons/Ionicons";
import { type DataRequestKind, type DataRequestStatus, type DataRequestView, type FileLink, type PrivacyView } from "@erp/contracts";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Box, Chip, Loading, SectionLabel, TextButton } from "../src/components/kit";
import { NoticeText } from "../src/components/privacy-notice";
import { BackButton, Button, Field, Note, Segmented } from "../src/components/ui";
import { useLocale, useT } from "../src/i18n";
import { api, errorMessage } from "../src/lib/api";
import { useChildren } from "../src/lib/children";
import { firstName, indiaDate, shortDay } from "../src/lib/format";
import { openFetched } from "../src/lib/open-file";
import { useSession } from "../src/lib/session";
import { useFetch } from "../src/lib/use-fetch";
import { font, useTheme } from "../src/theme";

const KINDS: DataRequestKind[] = ["copy", "correct", "erase"];
const KIND_ICON = { copy: "download-outline", correct: "create-outline", erase: "trash-outline" } as const;

/**
 * A parent's privacy: the notice they accepted, asking the school for a copy
 * of their child's data, a correction or deletion, and the answers (with the
 * copy to download).
 */
export default function PrivacyScreen() {
  const { c } = useTheme();
  const t = useT();
  const locale = useLocale();
  const { me } = useSession();
  const view = useFetch<PrivacyView>("/my/privacy");
  const mine = useFetch<DataRequestView[]>("/my/data-requests");
  const kids = useChildren(me?.membershipId ?? null);
  const [childId, setChildId] = useState<string | null>(null);
  const child = kids.list?.find((k) => k.id === (childId ?? kids.picked?.id)) ?? null;
  const [reading, setReading] = useState(false);
  const [kind, setKind] = useState<DataRequestKind | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const day = (iso: string) => shortDay(indiaDate(new Date(iso)), locale);
  const v = view.data;
  const name = child ? firstName(child.name) : "";

  async function send() {
    if (!child || !kind) return;
    if (kind === "correct" && details.trim().length < 5) return setError(t("privacy.needDetails"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/my/data-requests", { studentId: child.id, kind, details: details.trim() || undefined });
      setKind(null);
      setDetails("");
      setSent(true);
      void mine.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={mine.refreshing}
            onRefresh={() => {
              void view.refresh();
              void mine.refresh();
            }}
            tintColor={c.brand}
            colors={[c.brand]}
          />
        }
      >
        <View style={{ flexDirection: "row" }}>
          <BackButton />
        </View>
        <View style={{ gap: 4 }}>
          <Text style={[font.title, { color: c.foreground }]}>{t("privacy.title")}</Text>
          <Text style={[font.body, { color: c.mutedForeground }]}>{t("privacy.subtitle", { school: me?.school.name ?? "" })}</Text>
        </View>

        {view.error && !v ? <Note tone="danger">{view.error}</Note> : null}
        {!v ? (
          view.error ? null : (
            <Loading />
          )
        ) : (
          <Box>
            <View style={styles.noticeHead}>
              <View style={[styles.icon, { backgroundColor: c.accent }]}>
                <Ionicons name="shield-checkmark" size={20} color={c.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.heading, { color: c.foreground }]}>{t("privacy.notice")}</Text>
                {v.acceptedAt ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("privacy.acceptedOn", { date: day(v.acceptedAt) })}</Text> : null}
              </View>
            </View>
            {reading ? (
              <View style={{ marginTop: 16 }}>
                <NoticeText schoolName={v.schoolName} contact={v.contact} />
              </View>
            ) : null}
            <View style={{ marginTop: 8, alignItems: "flex-start" }}>
              <TextButton
                label={t(reading ? "privacy.hide" : "privacy.read")}
                icon={reading ? "chevron-up" : "chevron-down"}
                onPress={() => setReading((r) => !r)}
              />
            </View>
          </Box>
        )}

        <View style={{ gap: 12 }}>
          <SectionLabel>{t("privacy.ask")}</SectionLabel>
          {kids.list && kids.list.length > 1 ? (
            <Segmented
              value={child?.id ?? ""}
              onChange={(id) => {
                setChildId(id);
                setSent(false);
              }}
              options={kids.list.map((k) => ({ value: k.id, label: firstName(k.name) }))}
            />
          ) : null}
          {child ? <Text style={[font.small, { color: c.mutedForeground }]}>{t("privacy.askHint", { name })}</Text> : <Loading />}
          {child ? (
            <View style={{ gap: 8 }}>
              {KINDS.map((k) => (
                <KindOption
                  key={k}
                  kind={k}
                  name={name}
                  on={kind === k}
                  onPress={() => {
                    setKind(k);
                    setError(null);
                    setSent(false);
                  }}
                />
              ))}
            </View>
          ) : null}
          {kind ? (
            <View style={{ gap: 12 }}>
              <Field
                label={t(kind === "correct" ? "privacy.detailsCorrect" : "privacy.details")}
                hint={kind === "correct" ? undefined : t("privacy.optional")}
                value={details}
                onChangeText={setDetails}
                multiline
                maxLength={1000}
                style={{ minHeight: 84, textAlignVertical: "top", paddingTop: 12 }}
              />
              {kind === "erase" ? <Note tone="warning">{t("privacy.eraseWarn", { name })}</Note> : null}
              {error ? <Note tone="danger">{error}</Note> : null}
              <Button label={t("privacy.send")} icon="send" busy={busy} onPress={() => void send()} />
            </View>
          ) : null}
          {sent ? <Note tone="success">{t("privacy.sent")}</Note> : null}
        </View>

        <View style={{ gap: 12 }}>
          <SectionLabel>{t("privacy.requests")}</SectionLabel>
          {mine.error && !mine.data ? <Note tone="danger">{mine.error}</Note> : null}
          {!mine.data ? (
            mine.error ? null : (
              <Loading />
            )
          ) : mine.data.length === 0 ? (
            <Text style={[font.body, { color: c.mutedForeground }]}>{t("privacy.noRequests")}</Text>
          ) : (
            mine.data.map((r) => <RequestCard key={r.id} r={r} day={day} />)
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function KindOption({ kind, name, on, onPress }: { kind: DataRequestKind; name: string; on: boolean; onPress: () => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={t(`privacy.kind.${kind}`)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: on ? c.accent : c.card,
          borderColor: on ? c.brand : c.border,
          borderRadius: radius.lg,
          borderWidth: on ? 2 : 1,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Ionicons name={KIND_ICON[kind]} size={20} color={kind === "erase" ? c.danger : c.brand} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{t(`privacy.kind.${kind}`)}</Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{t(`privacy.kind.${kind}Hint`, { name })}</Text>
      </View>
      <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? c.brand : c.mutedForeground} />
    </Pressable>
  );
}

function RequestCard({ r, day }: { r: DataRequestView; day: (iso: string) => string }) {
  const { c } = useTheme();
  const t = useT();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tone: Record<DataRequestStatus, string> = { open: c.warning, working: c.info, done: c.success, declined: c.mutedForeground };

  async function download() {
    setOpening(true);
    setError(null);
    try {
      await openFetched(async () => (await api.get<FileLink>(`/my/data-requests/${r.id}/file`)).url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setOpening(false);
    }
  }

  return (
    <Box>
      <View style={{ gap: 6 }}>
        <View style={styles.cardHead}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "700", flex: 1 }]}>{t(`privacy.kind.${r.kind}`)}</Text>
          <Chip label={t(`privacy.status.${r.status}`)} color={tone[r.status]} />
        </View>
        <Text style={[font.small, { color: c.mutedForeground }]}>
          {r.student.name} · {t("privacy.askedOn", { date: day(r.createdAt) })}
        </Text>
        {r.details ? <Text style={[font.small, { color: c.foreground, fontStyle: "italic" }]}>&ldquo;{r.details}&rdquo;</Text> : null}
        {r.reply ? <Text style={[font.body, { color: c.foreground }]}>{t("privacy.schoolSays", { reply: r.reply })}</Text> : null}
        {r.kind === "copy" && r.status === "done" ? (
          r.copyReady && r.expiresAt ? (
            <View style={{ gap: 6, marginTop: 6 }}>
              <Button label={t("privacy.download")} icon="download-outline" variant="secondary" busy={opening} onPress={() => void download()} />
              <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>{t("privacy.downloadUntil", { date: day(r.expiresAt) })}</Text>
            </View>
          ) : (
            <Text style={[font.small, { color: c.mutedForeground }]}>{t("privacy.copyGone")}</Text>
          )
        ) : null}
        {error ? <Note tone="danger">{error}</Note> : null}
      </View>
    </Box>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingTop: 12, gap: 22, maxWidth: 640, width: "100%", alignSelf: "center" },
  noticeHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 64 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
});
