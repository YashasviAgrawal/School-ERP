import Ionicons from "@expo/vector-icons/Ionicons";
import { formatPhone, type Me, type StaffDetail } from "@erp/contracts";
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
import { useChildren } from "../../src/lib/children";
import { firstName } from "../../src/lib/format";
import { homeKind, type MoreLink, moreLinks } from "../../src/lib/home-features";
import { useAppLock } from "../../src/lib/lock";
import { useOutbox } from "../../src/lib/offline";
import { forgetPushDevice } from "../../src/lib/push";
import { useSession } from "../../src/lib/session";
import { tour } from "../../src/lib/tour";
import { clearUnread, useUnread } from "../../src/lib/unread";
import { useFetch } from "../../src/lib/use-fetch";
import { font, useTheme } from "../../src/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * The design's More tab: the pages that are not on the person's bar (notices,
 * alerts and the rest, with their unread counts), then who is signed in, the
 * app's language, notifications, switching school or role, and signing out.
 */
export default function Account() {
  const { me } = useSession();
  return me ? <AccountFor me={me} /> : null;
}

function AccountFor({ me }: { me: Me }) {
  const { c } = useTheme();
  const t = useT();
  const locale = useLocale();
  const { signOut, signOutEverywhere } = useSession();
  // saves made with no signal that haven't reached the school: they stay on the phone for this person's next sign-in
  const { items: onPhone } = useOutbox();
  const lock = useAppLock();
  const [switching, setSwitching] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"out" | "everywhere" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unread = useUnread(false);
  const kids = useChildren(me.role.audience === "parent" ? me.membershipId : null);
  // staff: their profile (photo, classes, address) opens from the card at the top
  const staff = me.role.audience === "staff";
  const profile = useFetch<StaffDetail>(staff ? "/my/profile" : null);
  const child = kids.picked;
  const links = moreLinks(me);
  // with more than one child, the child's pages say whose they are
  const named = Boolean(child && kids.list && kids.list.length > 1);
  const groups = (
    named
      ? [
          { label: t("more.pages"), links: links.filter((l) => !l.family) },
          { label: t("more.forChild", { name: firstName(child!.name) }), links: links.filter((l) => l.family) },
        ]
      : [{ label: t("more.pages"), links }]
  ).filter((g) => g.links.length > 0);
  const open = (l: MoreLink) =>
    router.push(l.family && child && me.role.audience === "parent" ? { pathname: l.path as "/fees", params: { studentId: child.id } } : (l.path as "/fees"));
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
      <Header title={t("more.title")} />

      <Box>
        <Pressable
          disabled={!staff}
          accessibilityRole={staff ? "button" : undefined}
          accessibilityLabel={staff ? `${me.user.name}. ${t("profile.open")}` : undefined}
          onPress={() => router.push("/profile")}
          style={({ pressed }) => [styles.profile, pressed && { opacity: 0.7 }]}
        >
          <Avatar name={me.user.name} color={me.role.color} size={56} src={profile.data?.photoUrl} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[font.heading, { color: c.foreground, fontSize: 19 }]}>{me.user.name}</Text>
            {contact.map((line) => (
              <Text key={line} style={[font.small, { color: c.mutedForeground }]}>
                {line}
              </Text>
            ))}
          </View>
          {staff ? <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} /> : null}
        </Pressable>
        <View style={[styles.where, { borderTopColor: c.border }]}>
          <Ionicons name="school-outline" size={16} color={c.mutedForeground} />
          <Text numberOfLines={1} style={[font.small, { color: c.foreground, fontWeight: "600", flexShrink: 1 }]}>
            {me.school.name}
          </Text>
          <RolePill name={me.role.name} color={me.role.color} />
        </View>
      </Box>

      {groups.map((g) => (
        <View key={g.label} style={{ gap: 10 }}>
          <SectionLabel>{g.label}</SectionLabel>
          <Box padded={false}>
            {g.links.map((l, i) => (
              <Row key={l.key} icon={l.icon} title={t(l.title)} count={l.badge ? unread[l.badge] : 0} onPress={() => open(l)} divider={i > 0} />
            ))}
          </Box>
        </View>
      ))}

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

      <SectionLabel>{t("more.settings")}</SectionLabel>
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
        <Row icon="sparkles-outline" title={t("tour.again")} hint={t("tour.againHint")} onPress={() => void tour.again(homeKind(me))} divider />
        {me.otherMemberships > 0 ? (
          <Row icon="swap-horizontal" title={t("account.switch", { n: me.otherMemberships + 1 })} onPress={() => setSwitching(true)} divider />
        ) : null}
      </Box>

      {error ? <Note tone="danger">{error}</Note> : null}
      {onPhone.length > 0 ? <Note tone="warning">{onPhone.length === 1 ? t("off.signOutOne") : t("off.signOutMany", { n: onPhone.length })}</Note> : null}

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

function Row({
  icon,
  title,
  hint,
  count = 0,
  onPress,
  divider,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  count?: number;
  onPress: () => void;
  divider?: boolean;
}) {
  const { c, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[count > 0 ? `${title}, ${count}` : title, hint].filter(Boolean).join(". ")}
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
      {count > 0 ? (
        <View style={[styles.count, { backgroundColor: c.danger }]}>
          <Text style={styles.countText}>{count > 99 ? "99+" : count}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: "row", alignItems: "center", gap: 14 },
  where: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 14, paddingTop: 12, flexWrap: "wrap" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 60 },
  rowIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  countText: { color: "#fff", fontSize: 12, fontWeight: "700" },
});
