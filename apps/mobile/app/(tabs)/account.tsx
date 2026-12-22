import Ionicons from "@expo/vector-icons/Ionicons";
import { formatPhone, type Me } from "@erp/contracts";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Box, Header, SectionLabel } from "../../src/components/kit";
import { SwitchSchool } from "../../src/components/switch-school";
import { Avatar, Button, Note, RolePill, Screen, Segmented } from "../../src/components/ui";
import { setLocale, useLocale, useT, type Locale } from "../../src/i18n";
import { errorMessage } from "../../src/lib/api";
import { brand } from "../../src/lib/brand";
import { useAppLock } from "../../src/lib/lock";
import { forgetPushDevice } from "../../src/lib/push";
import { useSession } from "../../src/lib/session";
import { clearUnread } from "../../src/lib/unread";
import { font, useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Who is signed in, the app's language, notifications, switching school and signing out. */
export default function Account() {
  const { me } = useSession();
  return me ? <AccountFor me={me} /> : null;
}

function AccountFor({ me }: { me: Me }) {
  const { c } = useTheme();
  const t = useT();
  const locale = useLocale();
  const { signOut, signOutEverywhere } = useSession();
  const lock = useAppLock();
  const [switching, setSwitching] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"out" | "everywhere" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contact = [me.user.phone ? `+91 ${formatPhone(me.user.phone)}` : null, me.user.email].filter((v): v is string => Boolean(v));

  async function run(kind: "out" | "everywhere") {
    setBusy(kind);
    setError(null);
    try {
      // this phone stops getting the person's pushes before the session ends
      await forgetPushDevice();
      await (kind === "out" ? signOut() : signOutEverywhere());
      clearUnread();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Header title={t("account.title")} />

      <Box>
        <View style={styles.profile}>
          <Avatar name={me.user.name} color={me.role.color} size={56} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.heading, { color: c.foreground, fontSize: 19 }]}>{me.user.name}</Text>
            {contact.map((line) => (
              <Text key={line} style={[font.small, { color: c.mutedForeground }]}>
                {line}
              </Text>
            ))}
          </View>
        </View>
        <View style={[styles.where, { borderTopColor: c.border }]}>
          <Ionicons name="school-outline" size={16} color={c.mutedForeground} />
          <Text numberOfLines={1} style={[font.small, { color: c.foreground, fontWeight: "600", flexShrink: 1 }]}>
            {me.school.name}
          </Text>
          <RolePill name={me.role.name} color={me.role.color} />
        </View>
      </Box>

      <View style={{ gap: 10 }}>
        <SectionLabel>{t("account.language")}</SectionLabel>
        <Segmented<Locale>
          value={locale}
          onChange={setLocale}
          options={[
            { value: "en", label: "English" },
            { value: "hi", label: "हिन्दी" },
          ]}
        />
      </View>

      <Box padded={false}>
        <Row
          icon="notifications-outline"
          title={t("account.notifications")}
          hint={t("account.notificationsHint")}
          onPress={() => router.push("/settings/notifications")}
        />
        <Row
          icon="lock-closed-outline"
          title={t("account.lock")}
          hint={t(
            lock.rec
              ? lock.rec.biometrics && lock.bio
                ? lock.bio === "face"
                  ? "account.lockOnFace"
                  : "account.lockOnFingerprint"
                : "account.lockOn"
              : "account.lockOff",
          )}
          onPress={() => router.push("/settings/lock")}
          divider
        />
        {me.role.audience === "parent" ? (
          <Row icon="shield-checkmark-outline" title={t("account.privacy")} hint={t("account.privacyHint")} onPress={() => router.push("/privacy")} divider />
        ) : null}
        {me.role.audience === "parent" ? (
          <Row icon="person-add-outline" title={t("account.linkChild")} hint={t("account.linkChildHint")} onPress={() => router.push("/link-child")} divider />
        ) : null}
        {me.otherMemberships > 0 ? (
          <Row icon="swap-horizontal" title={t("account.switch", { n: me.otherMemberships + 1 })} onPress={() => setSwitching(true)} divider />
        ) : null}
      </Box>

      {error ? <Note tone="danger">{error}</Note> : null}

      {confirming ? (
        <View style={{ gap: 10 }}>
          <Note tone="warning">{t("account.signOutAllConfirm")}</Note>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button label={t("common.cancel")} variant="secondary" onPress={() => setConfirming(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t("account.signOutAllButton")} variant="danger" busy={busy === "everywhere"} onPress={() => void run("everywhere")} />
            </View>
          </View>
        </View>
      ) : (
        <View style={{ gap: 4 }}>
          <Button label={t("common.signOut")} icon="log-out-outline" variant="secondary" busy={busy === "out"} onPress={() => void run("out")} />
          <Button label={t("account.signOutAll")} variant="ghost" onPress={() => setConfirming(true)} />
        </View>
      )}

      <Text style={[font.small, { color: c.mutedForeground, textAlign: "center" }]}>
        {t("account.app", { app: brand.appName, version: Constants.expoConfig?.version ?? "1.0.0" })}
      </Text>

      <SwitchSchool open={switching} onClose={() => setSwitching(false)} />
    </Screen>
  );
}

function Row({ icon, title, hint, onPress, divider }: { icon: IconName; title: string; hint?: string; onPress: () => void; divider?: boolean }) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.rowIcon, { backgroundColor: c.accent, borderRadius: radius.md }]}>
        <Ionicons name={icon} size={18} color={c.brand} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[font.body, { color: c.foreground, fontWeight: "600" }]}>{title}</Text>
        {hint ? <Text style={[font.small, { color: c.mutedForeground }]}>{hint}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: "row", alignItems: "center", gap: 14 },
  where: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 14, paddingTop: 12, flexWrap: "wrap" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 60 },
  rowIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
});
