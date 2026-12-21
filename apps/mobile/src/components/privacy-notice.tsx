import Ionicons from "@expo/vector-icons/Ionicons";
import { privacyNotice, type Me, type PrivacyContact, type PrivacyView } from "@erp/contracts";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { setLocale, useLocale, useT } from "../i18n";
import { api, errorMessage } from "../lib/api";
import { useSession } from "../lib/session";
import { useFetch } from "../lib/use-fetch";
import { font, useTheme } from "../theme";
import { Loading } from "./kit";
import { Button, Note } from "./ui";

/** The school's privacy notice, in the app's language. */
export function NoticeText({ schoolName, contact }: { schoolName: string; contact: PrivacyContact | null }) {
  const { c } = useTheme();
  const locale = useLocale();
  return (
    <View style={{ gap: 16 }}>
      {privacyNotice(schoolName, contact, locale).map((s) => (
        <View key={s.heading} style={{ gap: 4 }}>
          <Text style={[font.body, { color: c.foreground, fontWeight: "700" }]}>{s.heading}</Text>
          <Text style={[font.body, { color: c.mutedForeground, lineHeight: 22 }]}>{s.body}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Shown to a parent before anything else until they accept the current
 * notice: what the school keeps, why, who sees it and what they can ask for.
 * They can switch language, or sign out instead.
 */
export function PrivacyGate() {
  const { c, radius } = useTheme();
  const t = useT();
  const locale = useLocale();
  const { setMe, signOut } = useSession();
  const q = useFetch<PrivacyView>("/my/privacy");
  const [busy, setBusy] = useState<"accept" | "out" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const v = q.data;

  async function accept() {
    if (!v) return;
    setBusy("accept");
    setError(null);
    try {
      await api.post("/my/privacy/accept", { version: v.version });
      setMe(await api.get<Me>("/auth/me"));
    } catch (e) {
      setError(errorMessage(e));
      // the notice may have just changed: show the new one
      void q.reload();
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.top}>
          <View style={[styles.mark, { backgroundColor: c.accent, borderRadius: radius.xl }]}>
            <Ionicons name="shield-checkmark" size={26} color={c.brand} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.language")}
            onPress={() => setLocale(locale === "hi" ? "en" : "hi")}
            hitSlop={8}
            style={({ pressed }) => [styles.lang, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <Ionicons name="language" size={16} color={c.brand} />
            <Text style={[font.small, { color: c.foreground, fontWeight: "600" }]}>{locale === "hi" ? "English" : "हिन्दी"}</Text>
          </Pressable>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={[font.title, { color: c.foreground }]}>{t("privacy.gateTitle")}</Text>
          <Text style={[font.body, { color: c.mutedForeground }]}>{t("privacy.gateLead", { school: v?.schoolName ?? "" })}</Text>
        </View>

        {q.error && !v ? (
          <View style={{ gap: 10 }}>
            <Note tone="danger">{q.error}</Note>
            <Button label={t("common.tryAgain")} variant="secondary" onPress={() => void q.reload()} />
          </View>
        ) : !v ? (
          <Loading />
        ) : (
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, borderRadius: radius.xl }]}>
            <NoticeText schoolName={v.schoolName} contact={v.contact} />
          </View>
        )}
        {error ? <Note tone="danger">{error}</Note> : null}
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: c.border, backgroundColor: c.background }]}>
        <Button label={t("privacy.accept")} icon="checkmark" busy={busy === "accept"} disabled={!v || busy === "out"} onPress={() => void accept()} />
        <Button
          label={t("privacy.notNow")}
          variant="ghost"
          busy={busy === "out"}
          disabled={busy === "accept"}
          onPress={() => {
            setBusy("out");
            void signOut();
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingTop: 16, gap: 20, maxWidth: 560, width: "100%", alignSelf: "center" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  mark: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  lang: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 36, borderRadius: 999, borderWidth: 1 },
  card: { padding: 18, borderWidth: 1 },
  footer: { padding: 16, paddingBottom: 20, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, maxWidth: 560, width: "100%", alignSelf: "center" },
});
