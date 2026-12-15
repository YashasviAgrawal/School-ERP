import Ionicons from "@expo/vector-icons/Ionicons";
import { ApiError } from "@erp/api-client";
import type { FileRef, MyNoticeDetail } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Chip, Empty, SectionLabel, TAG_COLOR, TagChip } from "../../src/components/kit";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { useWhen } from "../../src/i18n/time";
import { api, errorMessage } from "../../src/lib/api";
import { refreshUnread } from "../../src/lib/unread";
import { font, useTheme } from "../../src/theme";

/**
 * One notice, opened: reading it marks it read (the sender sees that), and a
 * notice that asks for it has a button to acknowledge it.
 */
export default function NoticeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const t = useT();
  const [n, setN] = useState<MyNoticeDetail | null>(null);
  const [error, setError] = useState<{ missing: boolean; message: string } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let stale = false;
    api.get<MyNoticeDetail>(`/my/notices/${id}`).then(
      (d) => {
        if (stale) return;
        setN(d);
        setError(null);
        // opening it read it: the badges go down
        void refreshUnread();
      },
      (e: unknown) => !stale && setError({ missing: e instanceof ApiError && e.status === 404, message: errorMessage(e) }),
    );
    return () => {
      stale = true;
    };
  }, [id, tries]);

  return (
    <Screen>
      <View style={{ flexDirection: "row" }}>
        <BackButton />
      </View>
      {error && !n ? (
        error.missing ? (
          <Empty icon="document-outline" title={t("notice.notFound")} body={t("notice.notFoundBody")} />
        ) : (
          <View style={{ gap: 12 }}>
            <Note tone="danger">{error.message}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => setTries((x) => x + 1)} />
          </View>
        )
      ) : !n ? (
        <ActivityIndicator color={c.brand} style={{ padding: 32 }} />
      ) : (
        <Body n={n} onChange={setN} />
      )}
    </Screen>
  );
}

function Body({ n, onChange }: { n: MyNoticeDetail; onChange: (n: MyNoticeDetail) => void }) {
  const { c, radius } = useTheme();
  const t = useT();
  const when = useWhen();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanked, setThanked] = useState(false);
  const accent = n.urgent ? c.danger : TAG_COLOR[n.tag];

  async function acknowledge() {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.post<MyNoticeDetail>(`/my/notices/${n.id}/acknowledge`));
      setThanked(true);
      void refreshUnread();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View style={{ gap: 12 }}>
        <View style={styles.chips}>
          {n.urgent ? <Chip label={t("notices.urgent")} color={c.danger} icon="alert-circle" solid /> : null}
          <TagChip tag={n.tag} />
        </View>
        <Text accessibilityRole="header" style={[font.title, { color: c.foreground, fontSize: 26 }]}>
          {n.title}
        </Text>
        <View style={{ gap: 4 }}>
          <Text style={[font.small, { color: c.mutedForeground }]}>
            {[n.from ? t("notices.from", { who: n.from }) : null, when(n.sentAt)].filter(Boolean).join(" · ")}
          </Text>
          {n.about ? <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{t("notices.for", { who: n.about })}</Text> : null}
        </View>
      </View>

      <View style={[styles.body, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl, borderLeftColor: accent }]}>
        <Text selectable style={[font.body, { color: c.foreground, fontSize: 16, lineHeight: 25 }]}>
          {n.body}
        </Text>
      </View>

      {n.files.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("notice.attachments")}</SectionLabel>
          <Box padded={false}>
            {n.files.map((f, i) => (
              <Attachment key={f.id} f={f} first={i === 0} />
            ))}
          </Box>
        </View>
      ) : null}

      {n.needsAck ? (
        n.acknowledgedAt ? (
          <View style={[styles.ack, { backgroundColor: c.successSoft, borderRadius: radius.xl }]}>
            <Ionicons name="checkmark-done-circle" size={26} color={c.success} />
            <Text style={[font.body, { color: c.foreground, flex: 1 }]}>
              {thanked ? t("notice.ackThanks") : t("notice.ackDone", { when: when(n.acknowledgedAt) })}
            </Text>
          </View>
        ) : (
          <View style={[styles.askAck, { backgroundColor: c.warningSoft, borderRadius: radius.xl }]}>
            <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
              <Ionicons name="hand-left" size={20} color={c.warning} />
              <Text style={[font.body, { color: c.foreground, flex: 1 }]}>{t("notice.ackTitle")}</Text>
            </View>
            {error ? <Note tone="danger">{error}</Note> : null}
            <Button label={t("notice.ackButton")} icon="checkmark" busy={busy} onPress={() => void acknowledge()} />
          </View>
        )
      ) : null}
    </>
  );
}

const KB = 1024;
const size = (b: number) => (b < KB * KB ? `${Math.max(1, Math.round(b / KB))} KB` : `${(b / KB / KB).toFixed(1)} MB`);

function Attachment({ f, first }: { f: FileRef; first: boolean }) {
  const { c, radius } = useTheme();
  const t = useT();
  const image = f.contentType.startsWith("image/");
  const pdf = f.contentType === "application/pdf";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${t("notice.open")} ${f.name ?? ""}`}
      disabled={!f.url}
      onPress={() => f.url && void Linking.openURL(f.url)}
      style={({ pressed }) => [styles.file, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.fileIcon, { backgroundColor: pdf ? c.dangerSoft : c.accent, borderRadius: radius.md }]}>
        <Ionicons name={image ? "image-outline" : pdf ? "document-text-outline" : "document-outline"} size={20} color={pdf ? c.danger : c.brand} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={[font.body, { color: c.foreground, fontWeight: "600" }]}>
          {f.name ?? t("notice.attachments")}
        </Text>
        <Text style={[font.small, { color: c.mutedForeground }]}>{size(f.size)}</Text>
      </View>
      <Ionicons name="open-outline" size={18} color={c.brand} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  body: { padding: 18, borderWidth: 1, borderLeftWidth: 4 },
  ack: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  askAck: { padding: 16, gap: 14 },
  file: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  fileIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
