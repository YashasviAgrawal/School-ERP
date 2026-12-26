import Ionicons from "@expo/vector-icons/Ionicons";
import { ApiError } from "@erp/api-client";
import type { MyNoticeDetail } from "@erp/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { FileRow } from "../../src/components/file-row";
import { Box, Chip, Empty, SectionLabel, TAG_COLOR, TagChip } from "../../src/components/kit";
import { BackButton, Button, Note, Screen } from "../../src/components/ui";
import { useT } from "../../src/i18n";
import { useWhen } from "../../src/i18n/time";
import { api, errorMessage } from "../../src/lib/api";
import { brand } from "../../src/lib/brand";
import { useSession } from "../../src/lib/session";
import { refreshUnread } from "../../src/lib/unread";
import { font, useTheme, W } from "../../src/theme";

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
  // the common app carries every school's notices: each says which school it is from
  const { me } = useSession();
  const school = brand.schoolCode ? null : (me?.school.name ?? null);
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
            {[school, n.from ? t("notices.from", { who: n.from }) : null, when(n.sentAt)].filter(Boolean).join(" · ")}
          </Text>
          {n.about ? <Text style={[font.small, { color: c.foreground, ...W[600] }]}>{t("notices.for", { who: n.about })}</Text> : null}
        </View>
      </View>

      <View style={[styles.body, { backgroundColor: c.card, borderColor: "transparent", borderRadius: radius.xl, borderLeftColor: accent }]}>
        <Text selectable style={[font.body, { color: c.foreground, fontSize: 16, lineHeight: 25 }]}>
          {n.body}
        </Text>
      </View>

      {n.files.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>{t("notice.attachments")}</SectionLabel>
          <Box padded={false}>
            {n.files.map((f, i) => (
              <FileRow key={f.id} name={f.name} contentType={f.contentType} size={f.size} url={f.url} first={i === 0} />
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

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  body: { padding: 18, borderWidth: 1, borderLeftWidth: 4 },
  ack: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  askAck: { padding: 16, gap: 14 },
});
